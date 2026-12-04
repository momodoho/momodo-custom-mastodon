# frozen_string_literal: true

require 'rails_helper'

# momodo: the web UI's own push subscription endpoint, with group messages and
# several accounts on one browser.
RSpec.describe 'API Web Push Subscriptions (momodo)' do
  let!(:alice) { Fabricate(:user, email: 'alice@example.com', password: 'password-alice', confirmed_at: Time.now.utc) }
  let!(:bob) { Fabricate(:user, email: 'bob@example.com', password: 'password-bob', confirmed_at: Time.now.utc) }

  let(:endpoint) { 'https://push.example.com/browser-1' }
  let(:create_payload) do
    curve = OpenSSL::PKey::EC.generate('prime256v1')
    {
      subscription: {
        endpoint: endpoint,
        keys: { p256dh: Base64.urlsafe_encode64(curve.public_key.to_bn.to_s(2)), auth: Base64.urlsafe_encode64(Random.new.bytes(16)) },
        standard: '1',
      },
    }
  end

  def sign_in_with(user, password)
    post user_session_path, params: { user: { email: user.email, password: password } }
  end

  it 'knows the group message alert' do
    sign_in_with(alice, 'password-alice')

    post api_web_push_subscriptions_path, params: create_payload.merge(data: { alerts: { room_message: true, mention: false } }), as: :json

    expect(response.parsed_body[:alerts]).to include(room_message: true, mention: false)
  end

  it 'keeps alerts a client does not send when updating' do
    sign_in_with(alice, 'password-alice')
    post api_web_push_subscriptions_path, params: create_payload.merge(data: { alerts: { room_message: true } }), as: :json
    id = response.parsed_body[:id]

    # the web UI's notification column only knows Mastodon's own types
    put api_web_push_subscription_path(id), params: { data: { alerts: { mention: true } } }, as: :json

    expect(Web::PushSubscription.find(id).data['alerts']).to include('room_message' => true, 'mention' => true)
  end

  it "starts another account of the browser from the first account's choices" do
    sign_in_with(alice, 'password-alice')
    post api_web_push_subscriptions_path, params: create_payload.merge(data: { policy: 'all', alerts: { room_message: true, favourite: false } }), as: :json

    sign_in_with(bob, 'password-bob')
    post api_web_push_subscriptions_path, params: create_payload, as: :json

    expect(Web::PushSubscription.where(endpoint: endpoint).pluck(:user_id)).to contain_exactly(alice.id, bob.id)
    expect(Web::PushSubscription.find_by(user: bob).data['alerts']).to include('room_message' => true, 'favourite' => false)
  end
end
