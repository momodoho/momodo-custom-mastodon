# frozen_string_literal: true

# momodo: admin-uploadable default profile picture and default header.
#
# Admin > Settings > Branding lets an admin upload a `default_avatar` and a
# `default_header` (stored as SiteUploads). Every account without its own
# avatar/header — local or remote — then shows these instead of Mastodon's
# bundled `missing.png`.
#
# Hooked in through Paperclip's global `default_url` option
# (config/initializers/momodo_default_profile_images.rb), so the Account
# model files stay untouched. Every "no file" URL in Mastodon goes through
# that option: `avatar.url`, `avatar_original_url`, `avatar_static_url`,
# `avatar.default_url` (suspended accounts), and the same for header.
# Attachments other than Account avatar/header keep Paperclip's default.
module MomodoDefaultProfileImages
  UPLOAD_KEYS = %i(default_avatar default_header).freeze

  # No GIF for these two (Form::AdminSettings::UPLOAD_MIME_TYPES minus gif).
  MIME_TYPES = %w(image/jpeg image/png image/webp).freeze

  # Account attachment name => SiteUpload var
  ATTACHMENT_VARS = { avatar: 'default_avatar', header: 'default_header' }.freeze

  # Paperclip's own default, kept for every other attachment and as fallback.
  PAPERCLIP_DEFAULT_URL = '/:attachment/:style/missing.png'

  STYLE = :'@1x'

  # Merged into SiteUpload::STYLES. Avatar: 400x400 square crop, static png
  # (same size as account avatars). Header: fit within 1500x500 worth of
  # pixels, same as account headers.
  SITE_UPLOAD_STYLES = {
    default_avatar: {
      STYLE => { format: 'png', geometry: '400x400#', file_geometry_parser: FastGeometryParser }.freeze,
    }.freeze,
    default_header: {
      STYLE => { pixels: 1500 * 500, file_geometry_parser: FastGeometryParser }.freeze,
    }.freeze,
  }.freeze

  class << self
    def upload_var?(var)
      UPLOAD_KEYS.include?(var&.to_sym)
    end

    # Paperclip calls this with the attachment whenever it has no file.
    # The returned string is still interpolated, so the fallback pattern works.
    def default_url(attachment)
      var = attachment.instance.is_a?(Account) && ATTACHMENT_VARS[attachment.name]

      (var && upload_url(var)) || PAPERCLIP_DEFAULT_URL
    end

    private

    # Same cache key as InstancePresenter uses for site uploads; SiteUpload
    # clears it after every save/destroy. Within a web request Rails' local
    # cache keeps this to one Redis read.
    def upload_url(var)
      upload = Rails.cache.fetch("site_uploads/#{var}") { SiteUpload.find_by(var: var) }
      upload&.file&.url(STYLE)
    rescue => e
      Rails.logger.warn("momodo default profile image lookup failed: #{e.class}: #{e.message}")
      nil
    end
  end
end
