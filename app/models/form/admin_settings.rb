# frozen_string_literal: true

class Form::AdminSettings
  include ActiveModel::Model

  include AuthorizedFetchHelper

  # momodo: admin brand image uploads, per theme (마스토돈 = default / 트위터 =
  # birdui) × color scheme (light/dark) — e.g. logo_birdui_dark (12 total).
  BRAND_UPLOAD_KEYS = %w(logo login_bg app_bg).product(%w(default birdui), %w(light dark)).map do |asset, theme, scheme|
    :"#{asset}_#{theme}_#{scheme}"
  end.freeze

  # momodo: admin-configurable brand colors, same axes as the uploads above.
  # `brand` = primary button/accent background, `brand_text` = the text drawn on
  # it, `link` = mentions / hashtags / links, `compose_button(_text)` = the
  # "새 게시물" button, `panel` = the timeline column (its see-through level is
  # kept), `border` = every divider line. Blank keeps the theme's own color.
  BRAND_COLOR_SLOTS = %w(brand brand_text link compose_button compose_button_text panel border).freeze
  BRAND_COLOR_KEYS = BRAND_COLOR_SLOTS.product(%w(default birdui), %w(light dark)).map do |slot, theme, scheme|
    :"color_#{slot}_#{theme}_#{scheme}"
  end.freeze

  # Only used to seed the color picker widget when a slot is blank.
  BRAND_COLOR_DEFAULTS = {
    'default' => { 'brand' => '#6364ff', 'brand_text' => '#ffffff', 'link' => '#6364ff',
                   'compose_button' => '#6364ff', 'compose_button_text' => '#ffffff', 'panel' => '#ffffff',
                   'border' => '#d9d7e4' },
    'birdui' => { 'brand' => '#1d9bf0', 'brand_text' => '#ffffff', 'link' => '#1d9bf0',
                  'compose_button' => '#e8e8ff', 'compose_button_text' => '#1d9bf0', 'panel' => '#ffffff',
                  'border' => '#e6e1ed' },
  }.freeze

  KEYS = (%i(
    site_contact_username
    site_contact_email
    site_title
    site_short_description
    site_extended_description
    site_terms
    registrations_mode
    closed_registrations_message
    bootstrap_timeline_accounts
    theme
    activity_api_enabled
    peers_api_enabled
    preview_sensitive_media
    custom_css
    profile_directory
    thumbnail
    thumbnail_description
    mascot
    trends
    trendable_by_default
    show_domain_blocks
    show_domain_blocks_rationale
    allow_referrer_origin
    noindex
    require_invite_text
    media_cache_retention_period
    content_cache_retention_period
    backups_retention_period
    status_page_url
    captcha_enabled
    authorized_fetch
    app_icon
    favicon
    min_age
    local_live_feed_access
    remote_live_feed_access
    local_topic_feed_access
    remote_topic_feed_access
    landing_page
    wrapstodon
    email_footer_text
    opt_in_server_directory
    opt_in_server_recommendation
    postpone_confirmation_emails
    theme_color
    custom_robots
    override_robots
  ) + BRAND_UPLOAD_KEYS + BRAND_COLOR_KEYS + MomodoDefaultProfileImages::UPLOAD_KEYS + MomodoStatusLength::SETTING_KEYS).freeze

  INTEGER_KEYS = (%i(
    media_cache_retention_period
    content_cache_retention_period
    backups_retention_period
    min_age
  ) + MomodoStatusLength::SETTING_KEYS).freeze

  BOOLEAN_KEYS = %i(
    allow_referrer_origin
    timeline_preview
    activity_api_enabled
    peers_api_enabled
    preview_sensitive_media
    profile_directory
    trends
    trendable_by_default
    noindex
    require_invite_text
    captcha_enabled
    opt_in_server_directory
    opt_in_server_recommendation
    wrapstodon
    postpone_confirmation_emails
    override_robots
  ).freeze

  UPLOAD_KEYS = (%i(
    thumbnail
    mascot
    app_icon
    favicon
  ) + BRAND_UPLOAD_KEYS + MomodoDefaultProfileImages::UPLOAD_KEYS).freeze

  DIGEST_KEYS = %i(
    custom_css
  ).freeze

  UPLOAD_MIME_TYPES = %w(image/jpeg image/png image/gif image/webp).freeze

  DESCRIPTION_LIMIT = 200
  DOMAIN_BLOCK_AUDIENCES = %w(disabled users all).freeze
  REGISTRATION_MODES = %w(open approved none).freeze
  FEED_ACCESS_MODES = %w(public authenticated disabled).freeze
  ALTERNATE_FEED_ACCESS_MODES = %w(public authenticated).freeze
  LANDING_PAGE = %w(trends overview local_feed about).freeze
  AUTHORIZED_FETCH_MODES = %w(none actors all).freeze

  attr_accessor(*KEYS)

  validates :registrations_mode, inclusion: { in: REGISTRATION_MODES }, if: -> { defined?(@registrations_mode) }
  validates :site_contact_email, :site_contact_username, presence: true, if: -> { defined?(@site_contact_username) || defined?(@site_contact_email) }
  validates :site_contact_username, existing_username: true, if: -> { defined?(@site_contact_username) }
  validates :bootstrap_timeline_accounts, existing_username: { multiple: true }, if: -> { defined?(@bootstrap_timeline_accounts) }
  validates :show_domain_blocks, inclusion: { in: DOMAIN_BLOCK_AUDIENCES }, if: -> { defined?(@show_domain_blocks) }
  validates :show_domain_blocks_rationale, inclusion: { in: DOMAIN_BLOCK_AUDIENCES }, if: -> { defined?(@show_domain_blocks_rationale) }
  validates :local_live_feed_access, inclusion: { in: FEED_ACCESS_MODES }, if: -> { defined?(@local_live_feed_access) }
  validates :remote_live_feed_access, inclusion: { in: FEED_ACCESS_MODES }, if: -> { defined?(@remote_live_feed_access) }
  validates :local_topic_feed_access, inclusion: { in: ALTERNATE_FEED_ACCESS_MODES }, if: -> { defined?(@local_topic_feed_access) }
  validates :remote_topic_feed_access, inclusion: { in: FEED_ACCESS_MODES }, if: -> { defined?(@remote_topic_feed_access) }
  validates :media_cache_retention_period, :content_cache_retention_period, :backups_retention_period, numericality: { only_integer: true }, allow_blank: true, if: -> { defined?(@media_cache_retention_period) || defined?(@content_cache_retention_period) || defined?(@backups_retention_period) }
  validates :min_age, numericality: { only_integer: true }, allow_blank: true, if: -> { defined?(@min_age) }
  validates :status_max_characters, numericality: { only_integer: true, greater_than_or_equal_to: MomodoStatusLength::MIN, less_than_or_equal_to: MomodoStatusLength::MAX }, allow_blank: true, if: -> { defined?(@status_max_characters) } # momodo
  validates :site_short_description, length: { maximum: DESCRIPTION_LIMIT }, if: -> { defined?(@site_short_description) }
  validates :thumbnail_description, length: { maximum: DESCRIPTION_LIMIT }, if: -> { defined?(@thumbnail_description) }
  validates :status_page_url, url: true, allow_blank: true
  validates(*BRAND_COLOR_KEYS, format: { with: /\A#[0-9a-fA-F]{6}\z/ }, allow_blank: true)
  validate :validate_site_uploads
  validates :landing_page, inclusion: { in: LANDING_PAGE }, if: -> { defined?(@landing_page) }

  KEYS.each do |key|
    define_method(key) do
      return instance_variable_get(:"@#{key}") if instance_variable_defined?(:"@#{key}")

      stored_value = if UPLOAD_KEYS.include?(key)
                       SiteUpload.where(var: key).first_or_initialize(var: key)
                     else
                       Setting.public_send(key)
                     end

      instance_variable_set(:"@#{key}", stored_value)
    end
  end

  UPLOAD_KEYS.each do |key|
    define_method(:"#{key}=") do |file|
      value = public_send(key)
      value.file = file
    rescue Mastodon::DimensionsValidationError => e
      errors.add(key.to_sym, e.message)
    end
  end

  def authorized_fetch
    authorized_fetch_mode
  end

  def save
    # NOTE: Annoyingly, files are processed and can error out before
    # validations are called, and `valid?` clears errors…
    # So for now, return early if errors aren't empty.
    return false unless errors.empty? && valid?

    KEYS.each do |key|
      next unless instance_variable_defined?(:"@#{key}")

      cache_digest_value(key) if DIGEST_KEYS.include?(key)

      if UPLOAD_KEYS.include?(key)
        public_send(key).save
      else
        setting = Setting.where(var: key).first_or_initialize(var: key)
        setting.update(value: typecast_value(key, instance_variable_get(:"@#{key}")))
        MomodoStatusLength.setting_saved(key) # momodo: refresh instance API max_characters
      end
    end
  end

  def persisted?
    true
  end

  private

  def cache_digest_value(key)
    Rails.cache.delete(:"setting_digest_#{key}")

    key_value = instance_variable_get(:"@#{key}")
    if key_value.present?
      Rails.cache.write(
        :"setting_digest_#{key}",
        Digest::SHA256.hexdigest(key_value)
      )
    end
  end

  def typecast_value(key, value)
    if BOOLEAN_KEYS.include?(key)
      value == '1'
    elsif INTEGER_KEYS.include?(key)
      value.blank? ? value : Integer(value)
    else
      value
    end
  end

  def validate_site_uploads
    UPLOAD_KEYS.each do |key|
      next unless instance_variable_defined?(:"@#{key}")

      upload = instance_variable_get(:"@#{key}")
      next if upload.valid?

      upload.errors.each do |error|
        errors.import(error, attribute: key)
      end
    end
  end
end
