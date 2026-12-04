# frozen_string_literal: true

require 'rails_helper'

# momodo: 웹앱 settings page — PWA install help and push notifications for every
# account logged in on the browser (account ring).
RSpec.describe 'Settings web app' do
  let!(:alice) { Fabricate(:user, email: 'alice@example.com', password: 'password-alice', confirmed_at: Time.now.utc) }
  let!(:bob) { Fabricate(:user, email: 'bob@example.com', password: 'password-bob', confirmed_at: Time.now.utc) }

  let(:endpoint) { 'https://push.example.com/browser-1' }
  let(:keys) do
    curve = OpenSSL::PKey::EC.generate('prime256v1')
    { p256dh: Base64.urlsafe_encode64(curve.public_key.to_bn.to_s(2)), auth: Base64.urlsafe_encode64(Random.new.bytes(16)) }
  end
  let(:subscription_params) { { endpoint: endpoint, keys: keys } }

  def sign_in_with(user, password)
    post user_session_path, params: { user: { email: user.email, password: password } }
  end

  def sign_in_both
    sign_in_with(alice, 'password-alice')
    sign_in_with(bob, 'password-bob')
  end

  def subscriptions_for(user)
    Web::PushSubscription.where(user: user, endpoint: endpoint)
  end

  def put_push(account_ids:, alerts: { 'mention' => true, 'room_message' => true })
    put '/settings/web_app', params: { subscription: subscription_params, account_ids: account_ids, alerts: alerts }, as: :json
  end

  it 'shows the page with every account of the browser' do
    sign_in_both

    get '/settings/web_app'

    expect(response).to have_http_status(200)
    expect(response.body).to include('momodo-web-app', alice.account.username, bob.account.username)
  end

  it 'requires a login' do
    get '/settings/web_app'

    expect(response).to redirect_to(new_user_session_path)
  end

  it 'turns pushes on for every ticked account of the browser, on one endpoint' do
    sign_in_both

    put_push(account_ids: [alice.account.id, bob.account.id])

    expect(response).to have_http_status(200)
    expect(response.parsed_body[:accounts].pluck(:subscribed)).to eq [true, true]
    [alice, bob].each do |user|
      subscription = subscriptions_for(user).sole
      expect(subscription.data['alerts']).to include('mention' => true, 'room_message' => true, 'favourite' => false)
      expect(subscription.session_activation).to be_present
      expect(subscription.access_token).to eq subscription.session_activation.access_token
    end
  end

  it 'keeps an unticked account attached but silent, so the web UI does not re-enable it' do
    sign_in_both
    put_push(account_ids: [alice.account.id, bob.account.id])

    put_push(account_ids: [bob.account.id])

    expect(subscriptions_for(alice).sole.data['policy']).to eq 'none'
    expect(subscriptions_for(bob).sole.data['policy']).to eq 'all'
    expect(response.parsed_body[:accounts].to_h { |a| [a[:acct], a[:subscribed]] })
      .to eq(alice.account.username => false, bob.account.username => true)
  end

  it 'reports the state for this endpoint only' do
    sign_in_both
    put_push(account_ids: [alice.account.id])

    post '/settings/web_app/state', params: { endpoint: endpoint }, as: :json
    expect(response.parsed_body[:alerts]).to include('mention' => true)

    post '/settings/web_app/state', params: { endpoint: 'https://push.example.com/other' }, as: :json
    expect(response.parsed_body[:alerts]).to be_nil
    expect(response.parsed_body[:accounts].pluck(:subscribed)).to eq [false, false]
  end

  it 'removes the subscriptions of every account when turned off on the device' do
    sign_in_both
    put_push(account_ids: [alice.account.id, bob.account.id])

    delete '/settings/web_app', params: { endpoint: endpoint }, as: :json

    expect(Web::PushSubscription.where(endpoint: endpoint)).to be_empty
    expect(SessionActivation.where(user: [alice, bob]).pluck(:web_push_subscription_id)).to all(be_nil)
  end

  it 'never touches accounts that are not logged in on this browser' do
    other = Fabricate(:web_push_subscription, endpoint: endpoint)
    sign_in_with(alice, 'password-alice')

    put_push(account_ids: [alice.account.id, other.user.account.id])
    delete '/settings/web_app', params: { endpoint: endpoint }, as: :json

    expect(other.reload.data).to eq(other.data)
    expect(subscriptions_for(alice)).to be_empty
  end

  it 'sends a test push to the accounts that receive them' do
    Setting.site_contact_email = 'admin@example.com'
    sent = []
    allow(Webpush::Encryption).to receive(:encrypt) { |payload, *| payload }
    stub_request(:post, endpoint).to_return do |request|
      sent << JSON.parse(request.body)
      { status: 201, body: '' }
    end

    sign_in_both
    put_push(account_ids: [bob.account.id])
    post '/settings/web_app/test', params: { endpoint: endpoint }, as: :json

    expect(response.parsed_body).to eq('sent' => 1, 'total' => 1)
    expect(sent.sole).to include('notification_type' => 'test', 'recipient' => include('acct' => bob.account.username, 'shared' => true))
  end

  it 'says so when the push service rejects the subscription' do
    stub_request(:post, endpoint).to_return(status: 410, body: '')
    sign_in_with(alice, 'password-alice')
    put_push(account_ids: [alice.account.id])

    post '/settings/web_app/test', params: { endpoint: endpoint }, as: :json

    expect(response.parsed_body).to eq('sent' => 0, 'total' => 1)
    expect(subscriptions_for(alice)).to be_empty
  end
end
