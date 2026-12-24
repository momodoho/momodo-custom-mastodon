# frozen_string_literal: true

# momodo: "화면 이벤트" — when the chosen account posts something containing the
# keyword, everyone watching the web timeline sees the stored image for a moment.
class CreateScreenEvents < ActiveRecord::Migration[8.1]
  def change
    create_table :screen_events do |t|
      t.references :account, null: false, foreign_key: { on_delete: :cascade }
      t.string :keyword, null: false, default: ''
      t.boolean :enabled, null: false, default: true
      t.attachment :image
      t.timestamps
    end
  end
end
