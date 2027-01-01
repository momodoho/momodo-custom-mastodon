# frozen_string_literal: true

require 'rails_helper'

# momodo: per-room web push switch (POST /api/v1/rooms/:id/mute_push, unmute_push).
RSpec.describe 'Room push mute' do
  let(:alice) { Fabricate(:user).account }
  let(:bob) { Fabricate(:user).account }
  let(:room) { Room.create!(title: 'Test room', account: alice, join_policy: :invite) }
  let(:bob_token) { Fabricate(:accessible_access_token, resource_owner_id: bob.user.id, scopes: 'read write') }
  let(:headers) { { 'Authorization' => "Bearer #{bob_token.token}" } }

  before do
    RoomMembership.create!(room: room, account: alice)
  end

  it 'turns push off and on for me only' do
    RoomMembership.create!(room: room, account: bob)

    post "/api/v1/rooms/#{room.token}/mute_push", headers: headers
    expect(response).to have_http_status(200)
    expect(response.parsed_body[:push_muted]).to be true
    expect(room.memberships.find_by(account: bob).push_muted).to be true
    expect(room.memberships.find_by(account: alice).push_muted).to be false

    get "/api/v1/rooms/#{room.token}", headers: headers
    expect(response.parsed_body[:push_muted]).to be true

    post "/api/v1/rooms/#{room.token}/unmute_push", headers: headers
    expect(response.parsed_body[:push_muted]).to be false
    expect(room.memberships.find_by(account: bob).push_muted).to be false
  end

  it 'refuses someone who is not in the room' do
    post "/api/v1/rooms/#{room.token}/mute_push", headers: headers
    expect(response).to have_http_status(403)
  end
end
