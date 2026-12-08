# frozen_string_literal: true

# momodo: real-time delivery of a new group message (room post).
#
# Published right away from the request instead of through Sidekiq, so a busy
# queue never delays a chat message:
#
# - `timeline:room:<token>` gets the usual `update` event, for members who
#   have the room open.
# - every member's own stream (`timeline:<account_id>`, which the web UI keeps
#   open on every page) gets a small `room.message` event, so the room list
#   (latest message, order) and the unread markers change without a reload,
#   even for rooms that are not open. Members who block or mute the author
#   don't get it, as with web push.
#
# Only streams that someone is listening to are published to.
class BroadcastRoomMessageService < BaseService
  include Redisable

  def call(status)
    @status = status
    @room   = status.room
    return if @room.nil?

    @payload = StatusCacheHydrator.new(@status).hydrate(@status.account_id)

    publish_to_room!
    publish_to_members!
  end

  private

  def publish_to_room!
    channel = "timeline:room:#{@room.token}"
    return unless redis.exists?("subscribed:#{channel}")

    redis.publish(channel, JSON.generate({ event: :update, payload: @payload }.as_json))
  end

  def publish_to_members!
    message = JSON.generate({ event: :'room.message', payload: { room: @room.token, status: @payload } }.as_json)

    recipient_ids.each do |account_id|
      channel = "timeline:#{account_id}"
      redis.publish(channel, message) if redis.exists?("subscribed:#{channel}")
    end
  end

  def recipient_ids
    member_ids = RoomMembership.where(room_id: @room.id).pluck(:account_id)
    others     = member_ids - [@status.account_id]

    silenced = Block.where(account_id: others, target_account_id: @status.account_id).pluck(:account_id) +
               Mute.where(account_id: others, target_account_id: @status.account_id).pluck(:account_id)

    member_ids - silenced
  end
end
