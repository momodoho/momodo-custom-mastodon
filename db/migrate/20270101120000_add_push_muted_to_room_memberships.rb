# frozen_string_literal: true

# momodo: per-room "no push for this room" switch for each member.
class AddPushMutedToRoomMemberships < ActiveRecord::Migration[8.1]
  def change
    add_column :room_memberships, :push_muted, :boolean, default: false, null: false
  end
end
