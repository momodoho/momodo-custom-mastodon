# frozen_string_literal: true

# momodo: web push works out of the box.
#
# Web push needs a VAPID key pair. The official setup wizard
# (`rails mastodon:setup`) writes one to `.env.production`, but an instance
# configured by hand usually has none, and push then silently does nothing.
#
# When VAPID_PRIVATE_KEY / VAPID_PUBLIC_KEY are not set, the first process that
# needs the keys generates a pair once and stores it in the `settings` table, so
# every web and sidekiq process (and every restart) shares the same pair.
# Keys from the environment always win; this only fills in what is missing.
#
# The keys are filled in lazily, on first use, so booting never touches the
# database (`assets:precompile`, `db:create` and the setup wizard run without
# one).
module MomodoVapid
  SETTING = 'momodo_vapid_key'

  # Arbitrary constant for pg_advisory_xact_lock ("momo" in ASCII).
  LOCK_ID = 0x6d6f6d6f

  # If the database can't be reached, don't retry on every request.
  RETRY_AFTER = 60

  @mutex = Mutex.new
  @failed_at = nil

  module_function

  # Make `options.public_key` / `options.private_key` fill themselves in.
  def install!(options)
    options.define_singleton_method(:public_key) do
      MomodoVapid.fill!(self)
      self[:public_key]
    end

    options.define_singleton_method(:private_key) do
      MomodoVapid.fill!(self)
      self[:private_key]
    end
  end

  def fill!(options)
    return if complete?(options)

    @mutex.synchronize do
      return if complete?(options)
      return if @failed_at && @failed_at > RETRY_AFTER.seconds.ago

      keys = stored_keys
      options[:private_key] = keys['private_key']
      options[:public_key] = keys['public_key']
      @failed_at = nil
    rescue ActiveRecord::ActiveRecordError, PG::Error => e
      @failed_at = Time.now.utc
      Rails.logger.warn("VAPID keys are not configured and could not be loaded from the database: #{e.class}")
    end
  end

  def complete?(options)
    options[:private_key].present? && options[:public_key].present?
  end

  def stored_keys
    existing = Setting.find_by(var: SETTING)&.value
    return existing if valid?(existing)

    Setting.transaction do
      Setting.connection.execute("SELECT pg_advisory_xact_lock(#{LOCK_ID})")

      existing = Setting.find_by(var: SETTING)&.value
      next existing if valid?(existing)

      key = Webpush.generate_key
      keys = { 'private_key' => key.private_key, 'public_key' => key.public_key }
      Setting[SETTING] = keys

      Rails.logger.info('VAPID keys were not configured: generated a pair and stored it in the database')
      keys
    end
  end

  def valid?(keys)
    keys.is_a?(Hash) && keys['private_key'].present? && keys['public_key'].present?
  end
end
