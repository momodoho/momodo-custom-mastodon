# frozen_string_literal: true

require 'rails_helper'

# momodo: regressions for "my other accounts keep getting signed out".
RSpec.describe 'Multi-account ring persistence' do
  let!(:alice) { Fabricate(:user, email: 'alice@example.com', password: 'password-alice', confirmed_at: Time.now.utc) }
  let!(:bob) { Fabricate(:user, email: 'bob@example.com', password: 'password-bob', confirmed_at: Time.now.utc) }

  def sign_in_with(email, password)
    post user_session_path, params: { user: { email: email, password: password } }
  end

  def sign_in_both
    sign_in_with(alice.email, 'password-alice')
    sign_in_with(bob.email, 'password-bob')
  end

  def switch_to(user)
    post "/auth/accounts/switch?id=#{user.account.id}"
  end

  def current
    get root_path
    controller.try(:current_user)
  end

  def ring_users
    get root_path
    json = response.parsed_body.at_css('#initial-state').text
    (JSON.parse(json).dig('meta', 'account_ring') || JSON.parse(json)['account_ring'] || []).pluck('username')
  end

  def cookie_snapshot
    %w(_mastodon_session _session_id _session_ids).index_with { |name| cookies[name] }
  end

  def restore_cookies(snapshot, *names)
    names.each { |name| cookies[name] = snapshot[name] }
  end

  describe 'a late response from before an account switch' do
    it 'does not sign anyone out when it puts the old Rails session back' do
      sign_in_both
      before_switch = cookie_snapshot
      switch_to(alice)

      # The browser now holds bob's Rails session next to alice's `_session_id`.
      restore_cookies(before_switch, '_mastodon_session')

      expect(current).to eq alice
      expect(SessionActivation.where(user: [alice, bob]).count).to eq 2
      expect(ring_users).to contain_exactly(alice.account.username, bob.account.username)
    end

    it 'does not write the ring or session cookies on ordinary requests' do
      sign_in_both
      get root_path
      get root_path

      expect(Array(response.headers['Set-Cookie']).join("\n")).to_not match(/_session_ids?=/)
    end
  end

  it 'keeps the current account signed in when adding an account with a wrong password' do
    sign_in_with(alice.email, 'password-alice')
    sign_in_with(bob.email, 'wrong-password')

    expect(response).to_not be_redirect
    expect(response.body).to include('user[password]')
    expect(current).to eq alice

    sign_in_with(bob.email, 'password-bob')
    expect(current).to eq bob
    expect(ring_users).to contain_exactly(alice.account.username, bob.account.username)
  end

  it 'creates exactly one session per login' do
    sign_in_both

    expect(SessionActivation.where(user: alice).count).to eq 1
    expect(SessionActivation.where(user: bob).count).to eq 1
  end

  it 'replaces a session whose token was revoked' do
    sign_in_with(alice.email, 'password-alice')
    alice.session_activations.first.access_token.revoke
    sign_in_with(alice.email, 'password-alice')

    expect(current).to eq alice
    expect(controller.send(:current_session).access_token).to be_accessible
  end

  it 'extends the login cookies once a day' do
    sign_in_both

    travel_to(25.hours.from_now) do
      get root_path
      expect(Array(response.headers['Set-Cookie']).join("\n")).to include('_session_id=').and include('_session_ids=')
      get root_path
      expect(Array(response.headers['Set-Cookie']).join("\n")).to_not match(/_session_ids?=/)
    end
  end

  describe 'after the browser was restarted' do
    before do
      sign_in_with(alice.email, 'password-alice')
      cookies.delete('_mastodon_session')
    end

    it 'adds the new account to the remembered one' do
      sign_in_with(bob.email, 'password-bob')

      expect(current).to eq bob
      expect(ring_users).to contain_exactly(alice.account.username, bob.account.username)
      expect(SessionActivation.where(user: [alice, bob]).count).to eq 2
    end

    it 'keeps the remembered account after a wrong password' do
      sign_in_with(bob.email, 'wrong-password')

      expect(current).to eq alice
    end
  end

  it 'does not push other accounts out by signing in to the same account repeatedly' do
    sign_in_with(bob.email, 'password-bob')
    12.times { sign_in_with(alice.email, 'password-alice') }

    expect(SessionActivation.where(user: alice).count).to eq 1
    expect(ring_users).to contain_exactly(alice.account.username, bob.account.username)
  end

  it 'falls back to a live account when the newest ring entry is dead' do
    carol = Fabricate(:user, email: 'carol@example.com', password: 'password-carol', confirmed_at: Time.now.utc)
    sign_in_with(alice.email, 'password-alice')
    sign_in_with(bob.email, 'password-bob')
    sign_in_with(carol.email, 'password-carol')
    switch_to(bob)
    SessionActivation.where(user: carol).destroy_all

    delete "/auth/accounts/#{bob.account.id}"

    expect(current).to eq alice
  end

  it 'reports when the account to switch to is no longer signed in' do
    sign_in_both
    SessionActivation.where(user: alice).destroy_all

    switch_to(alice)

    expect(response).to have_http_status(404)
    expect(current).to eq bob
  end

  it 'keeps accounts in the ring when one of them signs out' do
    sign_in_both
    delete destroy_user_session_path
    expect(current).to be_nil

    sign_in_with(bob.email, 'password-bob')
    expect(ring_users).to contain_exactly(alice.account.username, bob.account.username)
  end

  it 'still signs out when the active session was revoked elsewhere' do
    sign_in_both
    SessionActivation.where(user: bob).destroy_all

    expect(current).to be_nil
    expect(SessionActivation.where(user: alice).count).to eq 1
  end

  describe 'the per-user session limit' do
    it 'drops the least recently used session, not the oldest one' do
      limit = Rails.configuration.x.max_session_activations
      in_use = Fabricate(:session_activation, user: alice, updated_at: Time.now.utc)
      idle = Array.new(limit) { Fabricate(:session_activation, user: alice, updated_at: 10.days.ago) }

      alice.activate_session(ActionDispatch::TestRequest.create)

      expect(SessionActivation.exists?(in_use.id)).to be true
      expect(SessionActivation.where(id: idle.map(&:id)).count).to be < limit
    end
  end

  describe 'ten accounts in one browser' do
    let(:users) do
      Array.new(10) { |i| Fabricate(:user, email: "ring#{i}@example.com", password: "password-ring#{i}", confirmed_at: Time.now.utc) }
    end

    it 'keeps all ten signed in and switchable, oldest included' do
      users.each_with_index { |user, i| sign_in_with(user.email, "password-ring#{i}") }

      expect(current).to eq users.last
      expect(ring_users).to match_array(users.map { |user| user.account.username })

      switch_to(users.first)

      expect(response).to have_http_status(204)
      expect(current).to eq users.first
      expect(ring_users.size).to eq 10
    end
  end
end
