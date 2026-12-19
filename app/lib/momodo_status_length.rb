# frozen_string_literal: true

# momodo: admin-adjustable maximum post length.
#
# Admin > Settings > About has a `status_max_characters` field (100..9999).
# Blank (the default) keeps upstream's StatusLengthValidator::MAX_CHARS
# (500), so upstream specs that stub that constant still hold. The limit is
# never applied retroactively:
#
# - Length is only checked when a post is created or its text/content warning
#   changes. Other saves of an existing post (moderation, pins, ...) skip it.
# - Editing a post allows the larger of the current limit and the post's own
#   length before the edit, so a long post written under a higher limit can
#   still be fixed without being cut down.
# - Scheduled posts were checked when they were scheduled and cannot be
#   changed afterwards, so publishing them skips the check
#   (PublishScheduledStatusWorker wraps the call in `without_limit`).
#
# Hooks in upstream files are marked `momodo` — see UPGRADING.md §P.
module MomodoStatusLength
  SETTING_KEYS = %i(status_max_characters).freeze

  MIN = 100
  MAX = 9999

  # Response caches of /api/v1/instance and /api/v2/instance
  # (CacheConcern#render_with_cache key: "<controller>/<action>").
  INSTANCE_CACHE_KEYS = %w(api/v1/instances/show api/v2/instances/show).freeze

  SKIP_KEY = :momodo_skip_status_length

  class << self
    def max_chars
      value = Setting.status_max_characters.to_i
      value.between?(MIN, MAX) ? value : default
    rescue => e
      Rails.logger.warn("momodo status length lookup failed: #{e.class}: #{e.message}")
      default
    end

    def default
      StatusLengthValidator::MAX_CHARS
    end

    # Whether StatusLengthValidator should look at this status at all.
    def check?(status)
      return false if ActiveSupport::IsolatedExecutionState[SKIP_KEY]

      status.new_record? || status.will_save_change_to_text? || status.will_save_change_to_spoiler_text?
    end

    # The limit for this save. For an edit, the yielded block counts the text
    # as it was before the edit (text, spoiler_text) the same way the
    # validator counts the new one.
    def max_chars_for(status)
      limit = max_chars
      return limit if status.new_record?

      [limit, yield(status.text_in_database.to_s, status.spoiler_text_in_database.to_s)].max
    end

    def without_limit
      previous = ActiveSupport::IsolatedExecutionState[SKIP_KEY]
      ActiveSupport::IsolatedExecutionState[SKIP_KEY] = true
      yield
    ensure
      ActiveSupport::IsolatedExecutionState[SKIP_KEY] = previous
    end

    # Called by Form::AdminSettings#save for every saved setting.
    def setting_saved(key)
      return unless SETTING_KEYS.include?(key.to_sym)

      INSTANCE_CACHE_KEYS.each { |cache_key| Rails.cache.delete(cache_key) }
    end
  end
end
