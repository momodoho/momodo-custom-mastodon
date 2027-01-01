# frozen_string_literal: true

# momodo: web push for a new group message (room post).
#
# Room posts create no Mastodon notification (see PostStatusService
# #room_postprocess_status!), so they never reach NotifyService. Instead
# `enqueue` fans a new room post out to the web push subscriptions of the other
# members that have the "room_message" alert on, one job per subscription.
#
# Sending, encryption and cleanup of dead subscriptions are inherited from
# Web::PushNotificationWorker; only the payload differs. The payload carries the
# whole message (no follow-up API call from the service worker).
class Web::RoomMessagePushWorker < Web::PushNotificationWorker
  include ActionView::Helpers::TextHelper
  include ActionView::Helpers::SanitizeHelper

  BODY_LENGTH = 140
  SPOILER = /\|\|((?:(?!\n).)+?)\|\|/

  def self.enqueue(status)
    return if status.room_id.nil?

    member_ids = RoomMembership.where(room_id: status.room_id, push_muted: false).where.not(account_id: status.account_id).select(:account_id)
    subscriptions = ::Web::PushSubscription.joins(:user).where(users: { account_id: member_ids })

    ids = subscriptions.select(&:pushable_room_message?).map(&:id)
    push_bulk(ids) { |id| [id, status.id] }
  end

  def perform(subscription_id, status_id)
    @subscription = ::Web::PushSubscription.find(subscription_id)
    @status       = Status.find(status_id)
    @recipient    = @subscription.user.account

    return if @status.created_at < TTL.ago

    unless @subscription.valid?
      @subscription.destroy!
      return
    end

    return unless deliverable?

    if web_push_request.legacy
      perform_legacy_request
    else
      perform_standard_request
    end
  rescue ActiveRecord::RecordNotFound
    true
  end

  private

  def deliverable?
    room = @status.room

    room.present? &&
      @subscription.pushable_room_message? &&
      @status.account_id != @recipient.id &&
      room.member?(@recipient) &&
      !room.memberships.exists?(account: @recipient, push_muted: true) && # momodo: turned off for this room
      !@recipient.blocking?(@status.account) &&
      !@recipient.muting?(@status.account)
  end

  def push_notification_json
    I18n.with_locale(@subscription.locale.presence || I18n.default_locale) do
      payload.to_json
    end
  end

  def payload
    room   = @status.room
    author = @status.account

    {
      notification_id: "room-#{@status.id}",
      notification_type: 'room_message',
      preferred_locale: (@subscription.locale.presence || I18n.default_locale).to_s,
      title: room.title,
      body: truncate("#{author.display_name.presence || author.username}: #{message_text}", length: BODY_LENGTH, escape: false),
      icon: ::Web::MomodoPushUrls.new.avatar(author),
      url: "/rooms/#{room.token}",
      room: room.token,
      recipient: recipient_payload,
    }
  end

  # Plain text of the message. ||spoilers|| and content warnings stay hidden, as
  # in the room itself; a picture-only message says so.
  def message_text
    return @status.spoiler_text if @status.spoiler_text.present?

    text = HTMLEntities.new.decode(strip_tags(@status.text.to_s)).gsub(MomodoMarkdown::COLOR_RE, '\\2').gsub(SPOILER, '▒▒▒').squish
    return text if text.present?

    I18n.t('web_app.push.room_message_media', count: @status.ordered_media_attachments.size)
  end

  # Which account this is for: lets the service worker open the message as
  # the right account, and label it when the browser holds several.
  def recipient_payload
    {
      id: @recipient.id.to_s,
      acct: @recipient.username,
      shared: @subscription.shared_endpoint?,
    }
  end
end
