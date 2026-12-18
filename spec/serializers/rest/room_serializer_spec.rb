# frozen_string_literal: true

require 'rails_helper'

# momodo: the room list preview is plain text, so the text-effect markers
# (**bold**, ||spoiler||, {빨강:color}) must not show up in it.
RSpec.describe REST::RoomSerializer do
  subject { serialized_record_json(room, described_class, options: { scope: alice.user, scope_name: :current_user }) }

  let(:alice) { Fabricate(:user).account }
  let(:room) { Room.create!(title: 'Test room', account: alice, join_policy: :invite) }

  before { RoomMembership.create!(room: room, account: alice) }

  def preview_for(text)
    Fabricate(:status, account: alice, room: room, visibility: :limited, text: text)
    serialized_record_json(room, described_class, options: { scope: alice.user, scope_name: :current_user })['last_message']['text']
  end

  it 'drops color markers' do
    expect(preview_for('{빨강:중요} 공지')).to eq '중요 공지'
  end

  it 'drops color markers mixed with other effects' do
    expect(preview_for('방에서 ||{보라:강조할}|| **{red:말}**')).to eq '방에서 강조할 말'
  end

  it 'keeps braces that are not a color' do
    expect(preview_for('{없는색:그대로} {}')).to eq '{없는색:그대로} {}'
  end

  it 'has no preview without messages' do
    expect(subject['last_message']).to be_nil
  end
end
