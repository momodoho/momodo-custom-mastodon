# frozen_string_literal: true

require 'rails_helper'

RSpec.describe MomodoDefaultProfileImages do
  let(:account) { Fabricate(:account) }
  let(:remote_account) { Fabricate(:account, domain: 'example.com') }

  context 'without uploaded defaults' do
    it 'keeps the bundled missing.png' do
      expect(account.avatar_original_url).to eq '/avatars/original/missing.png'
      expect(account.avatar_static_url).to eq '/avatars/original/missing.png'
      expect(account.header_static_url).to eq '/headers/original/missing.png'
    end
  end

  describe 'GIF uploads' do
    it 'rejects a GIF for the default avatar and header from the branding form' do
      form = Form::AdminSettings.new(default_avatar: Rack::Test::UploadedFile.new(file_fixture('avatar.gif'), 'image/gif'))

      expect(form.save).to be false
      expect(form.errors[:default_avatar]).to include I18n.t('activerecord.errors.messages.momodo_no_gif')
      expect(form.errors[:default_avatar].size).to eq 1
      expect(SiteUpload.find_by(var: 'default_avatar')).to be_nil
      expect(Fabricate.build(:site_upload, var: 'default_header', file: file_fixture('avatar.gif').open)).to_not be_valid
    end

    it 'still accepts a GIF for other branding uploads' do
      expect(Fabricate.build(:site_upload, var: 'favicon', file: file_fixture('avatar.gif').open)).to be_valid
    end
  end

  context 'with uploaded defaults' do
    let!(:default_avatar) { Fabricate(:site_upload, var: 'default_avatar', file: file_fixture('600x400.png').open) }
    let!(:default_header) { Fabricate(:site_upload, var: 'default_header', file: file_fixture('attachment.jpg').open) }

    it 'uses them for local and remote accounts without their own images' do
      expect(account.avatar_original_url).to eq default_avatar.file.url(:'@1x')
      expect(account.avatar_static_url).to eq default_avatar.file.url(:'@1x')
      expect(account.avatar.default_url).to eq default_avatar.file.url(:'@1x')
      expect(account.header_static_url).to eq default_header.file.url(:'@1x')
      expect(remote_account.avatar_original_url).to eq default_avatar.file.url(:'@1x')
    end

    it 'crops the default avatar to a 400x400 png' do
      expect(default_avatar.file.url(:'@1x')).to end_with '.png'
      expect(SiteUpload::STYLES[:default_avatar][:'@1x']).to include(format: 'png', geometry: '400x400#')
    end

    it 'leaves accounts with their own avatar alone' do
      account.update!(avatar: file_fixture('avatar.gif').open)

      expect(account.avatar_original_url).to_not eq default_avatar.file.url(:'@1x')
    end

    it 'leaves other attachments alone' do
      expect(MediaAttachment.new.file.url).to eq '/files/original/missing.png'
    end

    it 'goes back to missing.png once the upload is deleted' do
      default_avatar.destroy!

      expect(account.avatar_original_url).to eq '/avatars/original/missing.png'
    end
  end
end
