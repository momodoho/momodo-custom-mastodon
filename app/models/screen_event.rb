# frozen_string_literal: true

# == Schema Information
#
# Table name: screen_events
#
#  id                 :bigint(8)        not null, primary key
#  enabled            :boolean          default(TRUE), not null
#  image_content_type :string
#  image_file_name    :string
#  image_file_size    :bigint(8)
#  image_updated_at   :datetime
#  keyword            :string           default(""), not null
#  created_at         :datetime         not null
#  updated_at         :datetime         not null
#  account_id         :bigint(8)        not null
#

# momodo: "화면 이벤트". See ScreenEventWorker.
class ScreenEvent < ApplicationRecord
  include Attachmentable

  IMAGE_MIME_TYPES = %w(image/png image/jpeg image/gif image/webp).freeze
  LIMIT = 8.megabytes
  KEYWORD_LIMIT = 100

  belongs_to :account, optional: true # presence is checked by account_must_exist

  has_attached_file :image, validate_media_type: false
  validates_attachment :image, content_type: { content_type: IMAGE_MIME_TYPES }, presence: true, size: { less_than: LIMIT }
  validates :keyword, presence: true, length: { maximum: KEYWORD_LIMIT }
  validate :account_must_exist

  scope :enabled, -> { where(enabled: true) }

  before_validation { self.keyword = keyword.to_s.strip }

  def acct
    @acct || account&.acct
  end

  def acct=(value)
    @acct = value.to_s.strip.delete_prefix('@')
    username, domain = @acct.split('@', 2)
    domain = nil if domain.blank? || TagManager.instance.local_domain?(domain)
    self.account = username.present? ? Account.find_remote(username, domain) : nil
  end

  def self.trigger?(status)
    return false if status.reblog? || status.direct_visibility? || status.room_id.present?

    enabled.exists?(account_id: status.account_id)
  end

  def self.match(status)
    text = [status.spoiler_text, PlainTextFormatter.new(status.text, status.local?).to_s].join("\n").downcase
    enabled.where(account_id: status.account_id).order(:id).find { |event| text.include?(event.keyword.downcase) }
  end

  private

  def account_must_exist
    errors.add(:acct, I18n.t('admin.screen_events.account_not_found')) if account.nil?
  end
end
