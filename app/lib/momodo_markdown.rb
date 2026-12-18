# frozen_string_literal: true

# momodo: Discord-style text effects for local statuses.
#
# Runs on the HTML produced by TextFormatter#rewrite — plain text is already
# HTML-escaped and mentions/hashtags/URLs are already wrapped in tags — and
# BEFORE simple_format, so raw newlines are still present.
#
# Supported (the same commands as Discord):
#   **bold**   *italic*   _italic_   ***bold italic***   __underline__
#   ~~strikethrough~~   ||spoiler||   `inline code`   ```fenced code block```
#   \* … backslash escapes for literal delimiter characters
#   {빨강:colored text} … momodo text color from a fixed palette (Korean or
#   English names, see COLORS); the compose box's selection toolbar writes it
#
# Design constraints:
# - Delimiters are matched only in text, never inside HTML tags/attributes
#   (a "virtual text" is built from the text segments between tags; matches
#   may span tags — e.g. **bold @mention bold** — but the delimiters
#   themselves are always contiguous original text).
# - Code contents are masked so no other formatting applies inside.
# - Newlines inside fenced blocks are converted to <br/> here, so the later
#   simple_format call cannot split a code block across <p> paragraphs.
# - Effects do not span newlines (keeps simple_format's paragraphs valid).
class MomodoMarkdown
  MASK = "\u0000"

  FENCED_CODE_RE = /```(.+?)```/m
  FENCE_LANG_RE  = /\A[a-zA-Z0-9+#-]{1,20}\n/
  INLINE_CODE_RE = /`([^`\n]+)`/
  ESCAPE_RE      = /\\([*_~|`\\{}])/

  # momodo: the text colors the selection toolbar offers. Each name maps to a
  # CSS class md-color-<key> (colors per light/dark theme live in the SCSS).
  COLORS = {
    '빨강' => 'red', '주황' => 'orange', '노랑' => 'yellow', '초록' => 'green', '하늘' => 'sky',
    '파랑' => 'blue', '보라' => 'purple', '분홍' => 'pink', '회색' => 'gray'
  }.tap { |colors| colors.values.each { |key| colors[key] = key } }.freeze
  COLOR_RE = /\{(#{Regexp.union(COLORS.keys.sort_by { |name| -name.length }).source}):((?:(?!\n)[^{}])+?)\}/

  # Longer / more specific delimiters first. Each entry:
  # [pattern (content in group 1), opening tag, closing tag]
  EMPHASIS_PASSES = [
    [/\*\*\*((?:(?!\n).)+?)\*\*\*(?!\*)/, '<strong><em>', '</em></strong>'],
    [/(?<!\*)\*\*((?:(?!\n).)+?)\*\*(?!\*)/, '<strong>', '</strong>'],
    [/(?<!_)__((?:(?!\n).)+?)__(?!_)/, '<u>', '</u>'],
    [/~~((?:(?!\n).)+?)~~(?!~)/, '<del>', '</del>'],
    [/\|\|((?:(?!\n).)+?)\|\|/, '<span class="md-spoiler">', '</span>'],
    [/(?<!\*)\*(?=\S)((?:(?!\n)[^*])+?)(?<=\S)\*(?!\*)/, '<em>', '</em>'],
    [/(?<![[:word:]])_(?=\S)((?:(?!\n)[^_])+?)(?<=\S)_(?![[:word:]])/, '<em>', '</em>'],
  ].freeze

  def initialize(html)
    @html = html.to_s
  end

  def to_s
    return @html unless /[*_~|`\\{]/.match?(@html)

    split_parts
    build_virtual
    @ops = []

    fenced_code_pass
    inline_code_pass
    escape_pass
    color_pass
    emphasis_passes

    apply_ops
    @parts.join
  end

  private

  # Alternating text/tag segments. Text is HTML-escaped upstream, so no raw
  # '<' can appear outside of real tags.
  def split_parts
    @parts = @html.split(/(<[^>]*>)/, -1)
  end

  # Concatenation of the text segments, with a map back to segment offsets.
  def build_virtual
    @virtual = +''
    @vmap = [] # [virtual start, length, index into @parts]

    @parts.each_with_index do |part, index|
      next if part.start_with?('<')

      @vmap << [@virtual.length, part.length, index]
      @virtual << part
    end
  end

  def fenced_code_pass
    each_match(FENCED_CODE_RE) do |match|
      content_begin = match.begin(1)
      content_end   = match.end(1)
      content       = match[1]

      # Discord: a first line like ```ruby is a (discarded) language tag.
      lang = content[FENCE_LANG_RE]
      content_begin += lang.length if lang
      content_begin += 1 if !lang && @virtual[content_begin] == "\n"
      content_end   -= 1 if content_end > content_begin && @virtual[content_end - 1] == "\n"

      next if content_end <= content_begin # nothing left (` ``` ``` ` etc.)

      record_op(match.begin(0), content_begin - match.begin(0), '<code class="md-codeblock">')
      record_op(content_end, match.end(0) - content_end, '</code>')

      # Pre-convert inner newlines so simple_format cannot split the block.
      (content_begin...content_end).each do |position|
        record_op(position, 1, '<br/>') if @virtual[position] == "\n"
      end

      mask(match.begin(0), match.end(0) - match.begin(0))
    end
  end

  def inline_code_pass
    each_match(INLINE_CODE_RE) do |match|
      record_op(match.begin(0), 1, '<code>')
      record_op(match.end(1), 1, '</code>')
      mask(match.begin(0), match.end(0) - match.begin(0))
    end
  end

  def escape_pass
    each_match(ESCAPE_RE) do |match|
      record_op(match.begin(0), 1, '') # drop the backslash, keep the character
      mask(match.begin(0), 2)          # neither may act as a delimiter anymore
    end
  end

  def color_pass
    each_match(COLOR_RE) do |match|
      opener_length = match.begin(2) - match.begin(0)

      record_op(match.begin(0), opener_length, %(<span class="md-color md-color-#{COLORS[match[1]]}">))
      record_op(match.end(2), 1, '</span>')

      # Like emphasis: only the markers are consumed, so the colored text can
      # still be bold, struck through, a spoiler…
      mask(match.begin(0), opener_length)
      mask(match.end(2), 1)
    end
  end

  def emphasis_passes
    EMPHASIS_PASSES.each do |pattern, opening, closing|
      each_match(pattern) do |match|
        opener_length = match.begin(1) - match.begin(0)
        closer_length = match.end(0) - match.end(1)

        record_op(match.begin(0), opener_length, opening)
        record_op(match.end(1), closer_length, closing)

        # Only the delimiters are consumed — content stays available so
        # effects can nest (**bold *italic* bold**).
        mask(match.begin(0), opener_length)
        mask(match.end(1), closer_length)
      end
    end
  end

  def each_match(pattern)
    position = 0

    while (match = pattern.match(@virtual, position))
      yield match
      position = [match.end(0), position + 1].max
    end
  end

  def record_op(position, length, replacement)
    @ops << [position, length, replacement]
  end

  def mask(position, length)
    @virtual[position, length] = MASK * length
  end

  # Ops never overlap (matched ranges are masked), so applying them from
  # right to left keeps every original offset valid.
  def apply_ops
    @ops.sort_by! { |position, _length, _replacement| -position }

    @ops.each do |position, length, replacement|
      replace_range(position, length, replacement)
    end
  end

  def replace_range(position, length, replacement)
    range_end = position + length
    first = true

    @vmap.each do |segment_start, segment_length, part_index|
      segment_end = segment_start + segment_length
      next if segment_end <= position || segment_start >= range_end

      local_start = [position - segment_start, 0].max
      local_end   = [range_end - segment_start, segment_length].min

      @parts[part_index][local_start...local_end] = first ? replacement : ''
      first = false
    end
  end
end
