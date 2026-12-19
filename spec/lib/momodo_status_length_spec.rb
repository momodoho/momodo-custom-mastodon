# frozen_string_literal: true

require 'rails_helper'

RSpec.describe MomodoStatusLength do
  let(:account) { Fabricate(:account) }

  def build_status(text)
    Fabricate.build(:status, account: account, text: text)
  end

  describe '.max_chars' do
    it 'uses the upstream default when blank' do
      Setting.status_max_characters = ''

      expect(described_class.max_chars).to eq StatusLengthValidator::MAX_CHARS
    end

    it 'uses the admin setting' do
      Setting.status_max_characters = 1000

      expect(described_class.max_chars).to eq 1000
    end

    it 'ignores out-of-range values' do
      Setting.status_max_characters = 50

      expect(described_class.max_chars).to eq StatusLengthValidator::MAX_CHARS
    end
  end

  describe 'validation' do
    before { Setting.status_max_characters = 1000 }

    it 'checks new posts against the admin limit' do
      expect(build_status('a' * 1000)).to be_valid
      expect(build_status('a' * 1001)).to_not be_valid
      expect(build_status('a' * 1001).tap(&:valid?).errors[:text]).to include I18n.t('statuses.over_character_limit', max: 1000)
    end

    context 'when the limit is lowered after posting' do
      let!(:status) { Fabricate(:status, account: account, text: 'a' * 900) }

      before { Setting.status_max_characters = 100 }

      it 'leaves the existing post alone on unrelated saves' do
        status.sensitive = true

        expect(status).to be_valid
        expect { status.save! }.to_not raise_error
      end

      it 'allows edits up to the original length' do
        status.text = "#{'b' * 899}."

        expect(status).to be_valid
      end

      it 'rejects edits that grow past the original length' do
        status.text = 'a' * 901

        expect(status).to_not be_valid
        expect(status.errors[:text]).to include I18n.t('statuses.over_character_limit', max: 900)
      end

      it 'uses the new limit for new posts' do
        expect(build_status('a' * 101)).to_not be_valid
      end
    end

    it 'skips the check inside without_limit' do
      described_class.without_limit do
        expect(build_status('a' * 5000)).to be_valid
      end

      expect(build_status('a' * 5000)).to_not be_valid
    end
  end

  describe 'scheduled posts' do
    let(:scheduled_status) { Fabricate(:scheduled_status, account: account, params: { text: 'a' * 900 }) }

    it 'still publishes a post scheduled under a higher limit' do
      Setting.status_max_characters = 1000
      scheduled_status
      Setting.status_max_characters = 100

      expect { PublishScheduledStatusWorker.new.perform(scheduled_status.id) }.to change(account.statuses, :count).by(1)
      expect(account.statuses.last.text.length).to eq 900
    end
  end

  describe 'admin form' do
    it 'accepts 100 to 9999 and blank' do
      expect(Form::AdminSettings.new(status_max_characters: '100')).to be_valid
      expect(Form::AdminSettings.new(status_max_characters: '9999')).to be_valid
      expect(Form::AdminSettings.new(status_max_characters: '')).to be_valid
    end

    it 'rejects values outside 100 to 9999' do
      expect(Form::AdminSettings.new(status_max_characters: '99')).to_not be_valid
      expect(Form::AdminSettings.new(status_max_characters: '10000')).to_not be_valid
      expect(Form::AdminSettings.new(status_max_characters: '12.5')).to_not be_valid
    end

    it 'saves the value and refreshes the instance API' do
      Rails.cache.write('api/v2/instances/show', 'stale', raw: true)

      expect(Form::AdminSettings.new(status_max_characters: '3000').save).to be_truthy
      expect(Setting.status_max_characters).to eq 3000
      expect(Rails.cache.read('api/v2/instances/show', raw: true)).to be_nil
      expect(REST::InstanceSerializer.new(InstancePresenter.new).as_json[:configuration][:statuses][:max_characters]).to eq 3000
    end
  end
end
