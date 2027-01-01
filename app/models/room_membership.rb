# frozen_string_literal: true

# == Schema Information
#
# Table name: room_memberships
#
#  id                  :bigint(8)        not null, primary key
#  push_muted          :boolean          default(FALSE), not null
#  created_at          :datetime         not null
#  updated_at          :datetime         not null
#  account_id          :bigint(8)        not null
#  last_read_status_id :bigint(8)
#  room_id             :bigint(8)        not null
#

class RoomMembership < ApplicationRecord
  belongs_to :room, inverse_of: :memberships
  belongs_to :account

  validates :account_id, uniqueness: { scope: :room_id }

  # momodo: unread badge for group messages.
  #
  # Tokens of the rooms where someone other than `account` posted after the
  # member's read marker. One query, one EXISTS per membership, each served by
  # index_statuses_on_room_id_and_id — cheap enough to poll every few minutes.
  def self.unread_room_tokens_for(account)
    joins(:room)
      .where(account: account)
      .where(<<~SQL.squish, account_id: account.id)
        EXISTS (
          SELECT 1 FROM statuses s
          WHERE s.room_id = room_memberships.room_id
            AND s.id > COALESCE(room_memberships.last_read_status_id, 0)
            AND s.account_id <> :account_id
            AND s.deleted_at IS NULL
        )
      SQL
      .pluck('rooms.token')
  end

  # momodo: same rooms as unread_room_tokens_for, plus the newest unread
  # message id of each, so the one-minute poller can tell that something new
  # came in since its last look (and the room title for its notice). The
  # subquery is a top-1 walk per membership that stops at the read marker, so
  # a room full of my own messages costs nothing (without the bound it scanned
  # the whole room every minute: 20k messages = 3.4ms vs 0.09ms).
  def self.unread_latest_for(account)
    latest_sql = <<~SQL.squish
      (SELECT s.id FROM statuses s
        WHERE s.room_id = room_memberships.room_id
          AND s.id > COALESCE(room_memberships.last_read_status_id, 0)
          AND s.account_id <> #{connection.quote(account.id.to_i)}
          AND s.deleted_at IS NULL
        ORDER BY s.id DESC LIMIT 1)
    SQL

    joins(:room)
      .where(account: account)
      .pluck(Arel.sql('rooms.token'), Arel.sql('rooms.title'), Arel.sql('room_memberships.last_read_status_id'), Arel.sql(latest_sql))
      .filter_map do |token, title, last_read_id, latest_id|
        next if latest_id.nil? || latest_id <= last_read_id.to_i

        { id: token, title: title, latest_id: latest_id.to_s }
      end
  end

  # Move the read marker up to the room's newest status. Only ever forward —
  # two tabs racing can't drag it back.
  def mark_read!
    newest_id = Status.where(room_id: room_id).maximum(:id)
    return if newest_id.nil?

    self.class.where(id: id)
      .where('last_read_status_id IS NULL OR last_read_status_id < ?', newest_id)
      .update_all(last_read_status_id: newest_id)
  end
end
