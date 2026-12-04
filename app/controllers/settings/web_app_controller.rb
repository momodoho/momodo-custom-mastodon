# frozen_string_literal: true

# momodo: "웹앱" settings page — install the site as an app (PWA) and manage its
# push notifications.
#
# One browser = one push endpoint, but it can be logged into several accounts
# (AccountRing). Each account's session gets its own Web::PushSubscription on
# that endpoint, exactly like Api::Web::PushSubscriptionsController would create
# for the session it is called from, so the existing delivery, unsubscribe and
# session-revocation cleanup keep working unchanged. This page only lets one
# action cover every account of the browser.
class Settings::WebAppController < Settings::BaseController
  before_action :set_endpoint, except: :show

  def show
    @server_key = Rails.configuration.x.vapid.public_key
    @alert_types = alert_types
    @qr_code = RQRCode::QRCode.new(root_url).as_svg(padding: 0, module_size: 4, use_path: true, viewbox: true)
    @ring_accounts = ring_sessions.map { |session| session.user.account }
  end

  # Which of this browser's accounts get pushes on `endpoint`, and for what.
  def state
    render json: push_state
  end

  # Turn pushes on (or change them) for the chosen accounts, off for the others.
  #
  # An account switched off keeps its subscription with the "none" policy rather
  # than losing it: the web UI subscribes any session that has none as soon as
  # it is opened with notifications allowed, which would switch it back on.
  def update
    wanted = Array(params[:account_ids]).map(&:to_s)
    alerts = alerts_param

    ApplicationRecord.transaction do
      ring_sessions.each do |session|
        policy = wanted.include?(session.user.account_id.to_s) ? 'all' : 'none'
        subscribe!(session, { 'policy' => policy, 'alerts' => alerts })
      end
    end

    render json: push_state
  end

  def destroy
    ApplicationRecord.transaction { ring_sessions.each { |session| unsubscribe!(session) } }

    render json: push_state
  end

  # Send a test push to every account of this browser that has pushes on.
  def test
    subscriptions = ring_sessions.filter_map { |session| session.web_push_subscription if receiving?(session) }
    return render json: { sent: 0 } if subscriptions.empty?

    sent = subscriptions.count do |subscription|
      ::Web::TestPushWorker.new.perform(subscription.id)
      ::Web::PushSubscription.exists?(subscription.id) # 4xx from the push service = gone
    rescue Mastodon::UnexpectedResponseError, HTTP::Error, OpenSSL::SSL::SSLError
      false
    end

    render json: { sent: sent, total: subscriptions.size }
  end

  private

  def set_endpoint
    @endpoint = params.dig(:subscription, :endpoint).presence || params[:endpoint].presence
    render json: { error: 'endpoint missing' }, status: 422 if @endpoint.blank?
  end

  # Sessions of this browser (the ring) whose login is still valid, current first.
  def ring_sessions
    @ring_sessions ||= begin
      ids = (AccountRing.read(cookies) + [current_session&.session_id]).compact.uniq

      SessionActivation.where(session_id: ids)
        .includes(:access_token, :web_push_subscription, user: :account)
        .select { |session| session.access_token&.accessible? && session.user&.functional? }
        .sort_by { |session| session.id == current_session&.id ? 0 : 1 }
        .uniq(&:user_id)
    end
  end

  def same_endpoint?(session)
    session.web_push_subscription&.endpoint == @endpoint
  end

  def receiving?(session)
    same_endpoint?(session) && session.web_push_subscription.data&.dig('policy') != 'none'
  end

  def subscribe!(session, data)
    subscription = session.web_push_subscription

    if subscription && subscription.endpoint == @endpoint
      subscription.update!(data: data)
      return
    end

    subscription&.destroy!

    session.update!(
      web_push_subscription: ::Web::PushSubscription.create!(
        access_token_id: session.access_token_id,
        user_id: session.user_id,
        endpoint: @endpoint,
        key_p256dh: subscription_keys[:p256dh],
        key_auth: subscription_keys[:auth],
        standard: true,
        data: data
      )
    )
  end

  def unsubscribe!(session)
    return unless same_endpoint?(session)

    session.web_push_subscription.destroy!
    session.update!(web_push_subscription: nil)
  end

  def subscription_keys
    @subscription_keys ||= params.expect(subscription: [:endpoint, keys: [:p256dh, :auth]])[:keys]
  end

  def alerts_param
    given = params.fetch(:alerts, {}).permit(*::Web::PushSubscription::ALERT_TYPES.map(&:to_sym)).to_h

    ::Web::PushSubscription::ALERT_TYPES.index_with { |type| ActiveModel::Type::Boolean.new.cast(given[type]) || false }
  end

  def push_state
    alerts = nil

    accounts = ring_sessions.map do |session|
      on = receiving?(session)
      alerts ||= session.web_push_subscription.data&.dig('alerts') if same_endpoint?(session)

      {
        id: session.user.account_id.to_s,
        acct: session.user.account.username,
        display_name: session.user.account.display_name.presence || session.user.account.username,
        avatar: session.user.account.avatar_static_url,
        current: session.id == current_session&.id,
        subscribed: on,
      }
    end

    { accounts: accounts, alerts: alerts }
  end

  def alert_types
    types = %w(room_message mention quote reblog favourite follow follow_request poll status update)
    types << 'admin.sign_up' if current_user.can?(:manage_users)
    types << 'admin.report' if current_user.can?(:manage_reports)
    types & ::Web::PushSubscription::ALERT_TYPES
  end
end
