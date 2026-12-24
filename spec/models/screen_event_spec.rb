# frozen_string_literal: true

require 'rails_helper'

RSpec.describe ScreenEvent do
  let(:account) { Fabricate(:account) }
  let!(:event) { described_class.create!(acct: account.acct, keyword: 'Fireworks', image: attachment_fixture('emojo.png')) }

  describe 'acct' do
    it 'finds a local account with or without @' do
      expect(described_class.new(acct: "@#{account.username}").account).to eq account
    end

    it 'rejects an unknown account' do
      record = described_class.new(acct: 'nobody_here', keyword: 'x', image: attachment_fixture('emojo.png'))
      expect(record).to_not be_valid
      expect(record.errors[:acct]).to be_present
    end
  end

  describe '.trigger?' do
    it 'is true for a public post by the chosen account' do
      expect(described_class.trigger?(Fabricate(:status, account: account))).to be true
    end

    it 'skips direct posts and other accounts' do
      expect(described_class.trigger?(Fabricate(:status, account: account, visibility: :direct))).to be false
      expect(described_class.trigger?(Fabricate(:status))).to be false
    end

    it 'skips disabled events' do
      event.update!(enabled: false)
      expect(described_class.trigger?(Fabricate(:status, account: account))).to be false
    end
  end

  describe '.match' do
    it 'matches the keyword case-insensitively in text or content warning' do
      expect(described_class.match(Fabricate(:status, account: account, text: 'big FIREWORKS tonight'))).to eq event
      expect(described_class.match(Fabricate(:status, account: account, text: 'hi', spoiler_text: 'fireworks'))).to eq event
    end

    it 'does not match without the keyword' do
      expect(described_class.match(Fabricate(:status, account: account, text: 'nothing here'))).to be_nil
    end
  end
end
