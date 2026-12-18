# frozen_string_literal: true

require 'rails_helper'

# momodo: Discord-style text effects
RSpec.describe MomodoMarkdown do
  def render_md(text)
    TextFormatter.new(text, markdown: true).to_s
  end

  it 'renders bold' do
    expect(render_md('**bold**')).to include '<strong>bold</strong>'
  end

  it 'renders italic with either delimiter' do
    expect(render_md('*a* _b_')).to include('<em>a</em>').and include('<em>b</em>')
  end

  it 'renders bold italic' do
    expect(render_md('***x***')).to include '<strong><em>x</em></strong>'
  end

  it 'renders underline, strikethrough and spoiler' do
    html = render_md('__u__ ~~s~~ ||sp||')

    expect(html).to include('<u>u</u>')
      .and include('<del>s</del>')
      .and include('<span class="md-spoiler">sp</span>')
  end

  it 'renders nested effects' do
    expect(render_md('**bold *it* bold**')).to include '<strong>bold <em>it</em> bold</strong>'
  end

  it 'protects inline code from further formatting' do
    expect(render_md('`a **b**`')).to include '<code>a **b**</code>'
  end

  it 'renders fenced blocks with a language tag and inner newlines' do
    expect(render_md("```ruby\nputs 1\nputs 2\n```")).to include '<code class="md-codeblock">puts 1<br/>puts 2</code>'
  end

  it 'honours backslash escapes' do
    expect(render_md('\\*not italic\\*')).to include '*not italic*'
  end

  it 'leaves unmatched delimiters alone' do
    expect(render_md('2 ** 3 and a * b')).to include '2 ** 3 and a * b'
  end

  it 'does not italicize snake_case words' do
    expect(render_md('snake_case_word')).to include 'snake_case_word'
  end

  it 'does not span paragraphs' do
    expect(render_md("**a\n\nb**")).to_not include '<strong>'
  end

  it 'does not touch delimiters inside tag attributes' do
    html = render_md('**bold** https://example.com/a_b_c after')

    expect(html).to include('<strong>bold</strong>')
      .and include('href="https://example.com/a_b_c"')
  end

  it 'is inert without the markdown option' do
    expect(TextFormatter.new('**bold**').to_s).to_not include '<strong>'
  end

  it 'escapes HTML in the source text as usual' do
    expect(render_md('**<script>**')).to include '<strong>&lt;script&gt;</strong>'
  end

  describe 'text colors' do
    it 'colors text with a Korean or English color name' do
      expect(render_md('{빨강:경고} {blue:info}')).to include('<span class="md-color md-color-red">경고</span>')
        .and include('<span class="md-color md-color-blue">info</span>')
    end

    it 'combines with other effects both ways' do
      expect(render_md('{보라:**굵게** 보통}')).to include '<span class="md-color md-color-purple"><strong>굵게</strong> 보통</span>'
      expect(render_md('**{초록:초록 굵게}**')).to include '<strong><span class="md-color md-color-green">초록 굵게</span></strong>'
    end

    it 'can color a mention' do
      Fabricate(:account, username: 'alice')
      html = TextFormatter.new('{분홍:@alice 안녕}', markdown: true, preloaded_accounts: [Account.find_local('alice')]).to_s

      expect(html).to match(%r{<span class="md-color md-color-pink"><span class="h-card".*@<span>alice</span></a></span> 안녕</span>})
    end

    it 'leaves unknown colors, empty colors, braces in text and escapes alone' do
      html = render_md('{초록색:x} {빨강:} {a:b} 집합 {1, 2} \\{빨강:그대로}')

      expect(html).to_not include('md-color')
      expect(html).to include('{초록색:x}').and include('{빨강:}').and include('{1, 2}').and include('{빨강:그대로}')
    end

    it 'does not span lines' do
      expect(render_md("{빨강:첫 줄\n둘째 줄}")).to_not include 'md-color'
    end

    it 'keeps the color class through the sanitizer' do
      html = Sanitize.fragment(render_md('{노랑:노랑}'), Sanitize::Config::MASTODON_STRICT)

      expect(html).to include '<span class="md-color md-color-yellow">노랑</span>'
    end
  end
end
