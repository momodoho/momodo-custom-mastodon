# frozen_string_literal: true

require 'rails_helper'

# momodo: VAPID keys missing from the environment are generated once and stored.
RSpec.describe MomodoVapid do
  def blank_options
    ActiveSupport::OrderedOptions.new.tap do |options|
      options.private_key = nil
      options.public_key = nil
      described_class.install!(options)
    end
  end

  before { described_class.instance_variable_set(:@failed_at, nil) }

  it 'generates a key pair once and every process reads the same one' do
    first = blank_options
    second = blank_options

    expect(first.public_key).to be_present
    expect(first.private_key).to be_present
    expect(second.public_key).to eq first.public_key
    expect(second.private_key).to eq first.private_key
    expect(Setting.where(var: described_class::SETTING).count).to eq 1
    expect { Webpush::VapidKey.from_keys(first.public_key, first.private_key) }.to_not raise_error
  end

  it 'keeps keys from the environment' do
    options = ActiveSupport::OrderedOptions.new
    options.private_key = 'env-private'
    options.public_key = 'env-public'
    described_class.install!(options)

    expect(options.public_key).to eq 'env-public'
    expect(options.private_key).to eq 'env-private'
    expect(Setting.where(var: described_class::SETTING)).to be_empty
  end

  it 'stays blank without failing when the database is unavailable' do
    allow(Setting).to receive(:find_by).and_raise(ActiveRecord::ConnectionNotEstablished)
    options = blank_options

    expect(options.public_key).to be_nil
    expect(Setting).to have_received(:find_by).once

    options.public_key # no retry right away
    expect(Setting).to have_received(:find_by).once
  end
end
