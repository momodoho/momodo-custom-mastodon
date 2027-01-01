# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Unreplied mentions' do
  include_context 'with API authentication', oauth_scopes: 'read:statuses'

  let(:other) { Fabricate(:account) }

  def mention_me(count)
    Array.new(count) do
      status = Fabricate(:status, account: other, text: "@#{user.account.username} hi")
      Fabricate(:mention, account: user.account, status: status)
      status
    end
  end

  describe 'GET /api/v1/unreplied_mentions' do
    it 'leaves out mentions I replied to, favourited or boosted' do
      replied, favourited, boosted, open = mention_me(4)
      Fabricate(:status, account: user.account, thread: replied)
      Fabricate(:favourite, account: user.account, status: favourited)
      Fabricate(:status, account: user.account, reblog: boosted)

      get '/api/v1/unreplied_mentions', headers: headers

      expect(response).to have_http_status(200)
      expect(response.parsed_body.pluck(:id)).to eq [open.id.to_s]
    end

    it 'looks through as many recent mentions as the limit asks' do
      stub_const('Api::V1::UnrepliedMentionsController::ALLOWED_LIMITS', [2, 3].freeze)
      statuses = mention_me(3)

      get '/api/v1/unreplied_mentions', params: { limit: 2 }, headers: headers
      expect(response.parsed_body.pluck(:id)).to eq(statuses.last(2).reverse.map { |s| s.id.to_s })

      get '/api/v1/unreplied_mentions', params: { limit: 3 }, headers: headers
      expect(response.parsed_body.size).to eq 3
    end

    it 'falls back to the default window for a limit that is not offered' do
      get '/api/v1/unreplied_mentions', params: { limit: 5000 }, headers: headers

      expect(response).to have_http_status(200)
      expect(controller.send(:recent_limit)).to eq 100
    end
  end
end
