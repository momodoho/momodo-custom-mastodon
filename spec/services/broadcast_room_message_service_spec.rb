# frozen_string_literal: true

require 'rails_helper'

# momodo: real-time delivery of group messages, straight from the request.
RSpec.describe BroadcastRoomMessageService do
  subject { described_class.new }

  let(:alice) { Fabricate(:account) }
  let(:bob) { Fabricate(:account) }
  let(:carol) { Fabricate(:account) }
  let(:outsider) { Fabricate(:account) }
  let(:room) { Room.create!(title: '주말 모임', account: alice, join_policy: :invite) }
  let(:status) { Fabricate(:status, account: alice, room: room, visibility: :limited, text: '안녕하세요') }

  let(:published) { [] }

  before do
    [alice, bob, carol].each { |account| RoomMembership.create!(room: room, account: account) }

    allow(redis).to receive(:publish) { |channel, message| published << [channel, JSON.parse(message)] }
  end

  def listening(*channels)
    channels.each { |channel| redis.set("subscribed:#{channel}", '1') }
  end

  def sent_to(channel)
    published.select { |c, _| c == channel }.map(&:last)
  end

  it 'sends the message to the open room' do
    listening("timeline:room:#{room.token}")

    subject.call(status)

    expect(sent_to("timeline:room:#{room.token}")).to contain_exactly(
      a_hash_including('event' => 'update', 'payload' => a_hash_including('id' => status.id.to_s))
    )
  end

  it "tells every member's own stream, author included, so the room list updates" do
    listening("timeline:#{alice.id}", "timeline:#{bob.id}", "timeline:#{carol.id}", "timeline:#{outsider.id}")

    subject.call(status)

    [alice, bob, carol].each do |account|
      expect(sent_to("timeline:#{account.id}")).to contain_exactly(
        a_hash_including('event' => 'room.message', 'payload' => a_hash_including('room' => room.token, 'status' => a_hash_including('id' => status.id.to_s)))
      )
    end
    expect(sent_to("timeline:#{outsider.id}")).to be_empty
  end

  it 'publishes nothing to streams nobody is listening to' do
    subject.call(status)

    expect(published).to be_empty
  end

  it 'skips members who block or mute the author' do
    listening("timeline:#{bob.id}", "timeline:#{carol.id}")
    bob.block!(alice)
    carol.mute!(alice)

    subject.call(status)

    expect(sent_to("timeline:#{bob.id}")).to be_empty
    expect(sent_to("timeline:#{carol.id}")).to be_empty
  end

  it 'is used when a message is posted in a room, without going through Sidekiq' do
    listening("timeline:room:#{room.token}", "timeline:#{bob.id}")

    PostStatusService.new.call(alice, text: '지금 출발합니다', room: room)

    expect(sent_to("timeline:room:#{room.token}").size).to eq 1
    expect(sent_to("timeline:#{bob.id}").size).to eq 1
    expect(PushUpdateWorker.jobs).to be_empty
  end

  it 'still posts the message when real-time delivery fails' do
    allow(redis).to receive(:publish).and_raise(Redis::CannotConnectError)
    listening("timeline:room:#{room.token}")

    expect { PostStatusService.new.call(alice, text: '전송 확인', room: room) }.to change(room.statuses, :count).by(1)
  end
end
