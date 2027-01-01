# frozen_string_literal: true

require 'rails_helper'

# momodo: web push for new group messages.
RSpec.describe Web::RoomMessagePushWorker do
  let(:alice) { Fabricate(:user).account }
  let(:bob) { Fabricate(:user, locale: 'ko').account }
  let(:carol) { Fabricate(:user).account }
  let(:room) { Room.create!(title: '주말 모임', account: alice, join_policy: :invite) }

  let(:bob_endpoint) { 'https://push.example.com/bob' }
  let!(:bob_subscription) { subscribe(bob, bob_endpoint) }

  def subscribe(account, endpoint, alerts: { 'room_message' => true }, policy: 'all')
    Fabricate(:web_push_subscription, user: account.user, endpoint: endpoint, standard: true,
                                      data: { 'policy' => policy, 'alerts' => alerts })
  end

  def post_in_room(account, text = '안녕하세요', **)
    Fabricate(:status, account: account, room: room, visibility: :limited, text: text, **)
  end

  before do
    [alice, bob, carol].each { |account| RoomMembership.create!(room: room, account: account) }
  end

  describe '.enqueue' do
    it 'queues one push per member subscription with the alert on, never for the author' do
      subscribe(alice, 'https://push.example.com/alice')
      subscribe(carol, 'https://push.example.com/carol', alerts: { 'room_message' => false })
      subscribe(carol, 'https://push.example.com/carol2', policy: 'none')
      status = post_in_room(alice)

      described_class.enqueue(status)

      expect(described_class.jobs.pluck('args')).to eq [[bob_subscription.id, status.id]]
    end

    it 'is called when a message is posted in a room' do
      PostStatusService.new.call(alice, text: 'hi', room: room)

      expect(described_class.jobs.size).to eq 1
    end

    it 'leaves out members who turned push off for this room' do
      bob_subscription
      room.memberships.find_by(account: bob).update!(push_muted: true)

      described_class.enqueue(post_in_room(alice))
      expect(described_class.jobs).to be_empty
    end

    it 'does nothing for posts outside rooms' do
      described_class.enqueue(Fabricate(:status, account: alice))

      expect(described_class.jobs).to be_empty
    end
  end

  describe '#perform' do
    let(:sent) { [] }

    before do
      Setting.site_contact_email = 'admin@example.com'
      allow(Webpush::Encryption).to receive(:encrypt) { |payload, *| payload }
      stub_request(:post, %r{\Ahttps://push\.example\.com/}).to_return do |request|
        sent << JSON.parse(request.body)
        { status: 201, body: '' }
      end
    end

    it 'sends the room, the sender and the message' do
      status = post_in_room(alice, '오늘 **8시**에 만나요')

      described_class.new.perform(bob_subscription.id, status.id)

      expect(sent.size).to eq 1
      expect(sent.first).to include(
        'notification_type' => 'room_message',
        'title' => '주말 모임',
        'url' => "/rooms/#{room.token}",
        'room' => room.token,
        'recipient' => { 'id' => bob.id.to_s, 'acct' => bob.username, 'shared' => false }
      )
      expect(sent.first['body']).to start_with("#{alice.display_name.presence || alice.username}: 오늘")
      expect(sent.first).to_not have_key('access_token')
    end

    it 'keeps spoilers and content warnings hidden' do
      described_class.new.perform(bob_subscription.id, post_in_room(alice, '장소는 ||비밀||').id)
      described_class.new.perform(bob_subscription.id, post_in_room(alice, '스포일러 본문', spoiler_text: '드라마 결말').id)

      expect(sent[0]['body']).to end_with('장소는 ▒▒▒')
      expect(sent[1]['body']).to end_with('드라마 결말')
      expect(sent.pluck('body').join).to_not include('비밀', '스포일러 본문')
    end

    it 'shows colored text without the color markers' do
      described_class.new.perform(bob_subscription.id, post_in_room(alice, '{빨강:중요} 공지').id)

      expect(sent.first['body']).to end_with('중요 공지')
    end

    it 'marks the recipient when the browser also gets pushes for another account' do
      subscribe(carol, bob_endpoint)

      described_class.new.perform(bob_subscription.id, post_in_room(alice).id)

      expect(sent.first['recipient']).to include('shared' => true)
    end

    it 'skips members who left, muted or blocked the sender, and turned the alert off' do
      status = post_in_room(alice)

      bob.mute!(alice)
      described_class.new.perform(bob_subscription.id, status.id)
      bob.unmute!(alice)

      bob.block!(alice)
      described_class.new.perform(bob_subscription.id, status.id)
      bob.unblock!(alice)

      bob_subscription.update!(data: { 'alerts' => { 'room_message' => false } })
      described_class.new.perform(bob_subscription.id, status.id)
      bob_subscription.update!(data: { 'alerts' => { 'room_message' => true } })

      RoomMembership.where(room: room, account: bob).destroy_all
      described_class.new.perform(bob_subscription.id, status.id)

      expect(sent).to be_empty
    end

    it 'skips a queued push when the member turned this room off meanwhile' do
      status = post_in_room(alice)
      room.memberships.find_by(account: bob).update!(push_muted: true)

      described_class.new.perform(bob_subscription.id, status.id)
      expect(sent).to be_empty
    end

    it 'does nothing once the message or the subscription is gone' do
      status = post_in_room(alice)
      status.destroy!

      expect { described_class.new.perform(bob_subscription.id, status.id) }.to_not raise_error
      expect { described_class.new.perform(0, post_in_room(alice).id) }.to_not raise_error
      expect(sent).to be_empty
    end
  end
end
