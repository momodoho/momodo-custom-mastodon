# frozen_string_literal: true

# momodo: "테스트 알림 보내기" on the 웹앱 settings page. Run inline from the
# controller so the page can say whether it worked; sending and cleanup of dead
# subscriptions are inherited from Web::PushNotificationWorker.
class Web::TestPushWorker < Web::PushNotificationWorker
  sidekiq_options queue: 'push', retry: 0

  def perform(subscription_id)
    @subscription = ::Web::PushSubscription.find(subscription_id)

    unless @subscription.valid?
      @subscription.destroy!
      return
    end

    if web_push_request.legacy
      perform_legacy_request
    else
      perform_standard_request
    end
  end

  private

  def push_notification_json
    account = @subscription.user.account
    locale  = @subscription.locale.presence || I18n.default_locale

    I18n.with_locale(locale) do
      {
        notification_id: "test-#{Time.now.utc.to_i}",
        notification_type: 'test',
        preferred_locale: locale.to_s,
        title: I18n.t('web_app.push.test_title'),
        body: I18n.t('web_app.push.test_body', acct: "@#{account.username}"),
        icon: ::Web::MomodoPushUrls.new.avatar(account),
        url: '/settings/web_app',
        recipient: { id: account.id.to_s, acct: account.username, shared: @subscription.shared_endpoint? },
      }.to_json
    end
  end
end
