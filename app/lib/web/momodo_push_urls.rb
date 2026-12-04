# frozen_string_literal: true

# momodo: URLs for the payloads of Web::RoomMessagePushWorker and
# Web::TestPushWorker. Kept out of the workers themselves: their parent class
# defines a private `send`, which breaks Rails' URL helpers called from inside.
class Web::MomodoPushUrls
  include RoutingHelper

  def avatar(account)
    full_asset_url(account.avatar_static_url)
  end
end
