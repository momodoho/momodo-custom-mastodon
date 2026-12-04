# frozen_string_literal: true

# momodo: VAPID keys missing from the environment are generated once and kept in
# the database (see app/lib/momodo_vapid.rb). Nothing happens here at boot.
Rails.application.config.to_prepare do
  MomodoVapid.install!(Rails.configuration.x.vapid) unless Rails.env.test?
end
