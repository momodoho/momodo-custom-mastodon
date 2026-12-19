# frozen_string_literal: true

# momodo: admin-uploadable default avatar/header. See
# app/lib/momodo_default_profile_images.rb. The lambda resolves the constant
# lazily so nothing is autoloaded at boot.
Paperclip::Attachment.default_options[:default_url] = ->(attachment) { MomodoDefaultProfileImages.default_url(attachment) }
