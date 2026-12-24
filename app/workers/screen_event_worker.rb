# frozen_string_literal: true

# momodo: show a "화면 이벤트" image to everyone who has the web timeline open,
# the same way announcements reach live clients.
class ScreenEventWorker
  include Sidekiq::Worker
  include Redisable
  include RoutingHelper

  sidekiq_options retry: 0

  def perform(status_id)
    status = Status.find_by(id: status_id)
    return if status.nil?

    event = ScreenEvent.match(status)
    return if event.nil?

    payload = { event: 'screen_event', payload: { id: event.id.to_s, url: full_asset_url(event.image.url(:original)) }.to_json }.to_json

    FeedManager.instance.with_active_accounts do |account|
      redis.publish("timeline:#{account.id}", payload) if redis.exists?("subscribed:timeline:#{account.id}")
    end
  end
end
