// momodo: text effects for a selection in a plain textarea (compose box, room
// composer). The effects are the Discord-style commands the server renders
// (app/lib/momodo_markdown.rb), plus {색:텍스트} for the text colors.
//
// Every function takes the textarea's value and selection and returns the new
// value with the selection to restore, so the same text stays selected and
// more effects can be stacked on it.

export type FormatKind =
  | 'bold'
  | 'italic'
  | 'underline'
  | 'strikethrough'
  | 'spoiler'
  | 'code';

export interface TextEdit {
  text: string;
  start: number;
  end: number;
}

export interface TextColor {
  name: string; // what goes in the text, e.g. {빨강:…}
  key: string; // CSS class md-color-<key>
}

// Same names and order as MomodoMarkdown::COLORS.
export const TEXT_COLORS: TextColor[] = [
  { name: '빨강', key: 'red' },
  { name: '주황', key: 'orange' },
  { name: '노랑', key: 'yellow' },
  { name: '초록', key: 'green' },
  { name: '하늘', key: 'sky' },
  { name: '파랑', key: 'blue' },
  { name: '보라', key: 'purple' },
  { name: '분홍', key: 'pink' },
  { name: '회색', key: 'gray' },
];

const COLOR_NAMES = [
  ...TEXT_COLORS.map((color) => color.name),
  ...TEXT_COLORS.map((color) => color.key),
];

const MARKERS: Record<Exclude<FormatKind, 'bold' | 'italic'>, string> = {
  underline: '__',
  strikethrough: '~~',
  spoiler: '||',
  code: '`',
};

interface Range {
  start: number;
  end: number;
}

// Effects stop at line breaks (as on the server), so a selection over several
// lines is handled line by line. Blank lines are skipped. Leading/trailing
// spaces stay outside the markers: "*word *" would not render as italic.
const lineRanges = (text: string, start: number, end: number): Range[] => {
  const ranges: Range[] = [];
  let lineStart = start;

  for (let i = start; i <= end; i++) {
    if (i === end || text[i] === '\n') {
      let s = lineStart;
      let e = i;

      while (s < e && /\s/.test(text.charAt(s))) s++;
      while (e > s && /\s/.test(text.charAt(e - 1))) e--;

      if (e > s) ranges.push({ start: s, end: e });

      lineStart = i + 1;
    }
  }

  return ranges;
};

// Apply `edit` to each line from the last to the first (earlier offsets stay
// valid), then select from the first line's new start to the last line's end.
const perLine = (
  text: string,
  start: number,
  end: number,
  edit: (text: string, range: Range) => TextEdit,
): TextEdit => {
  const ranges = lineRanges(text, start, end);
  if (ranges.length === 0) return { text, start, end };

  let result = text;
  let lastEnd = 0;
  let firstStart = 0;

  for (let i = ranges.length - 1; i >= 0; i--) {
    const range = ranges[i];
    if (!range) continue;

    const before = result.length;
    const edited = edit(result, range);
    result = edited.text;

    if (i === ranges.length - 1) lastEnd = edited.end;
    else lastEnd += result.length - before;

    if (i === 0) firstStart = edited.start;
  }

  return { text: result, start: firstStart, end: lastEnd };
};

const runLength = (text: string, from: number, step: 1 | -1, char: string) => {
  let n = 0;
  let i = step === 1 ? from : from - 1;

  while (i >= 0 && i < text.length && text[i] === char) {
    n++;
    i += step;
  }

  return n;
};

// Markers that were selected along with the text count as around it.
const shrinkPast = (text: string, range: Range, char: string): Range => {
  const lead = Math.min(runLength(text, range.start, 1, char), 3);
  const trail = Math.min(runLength(text, range.end, -1, char), 3);
  const n = Math.min(lead, trail);

  if (n > 0 && range.end - range.start > 2 * n) {
    return { start: range.start + n, end: range.end - n };
  }

  return range;
};

const colorOpenerBefore = (text: string, position: number) => {
  const match = /\{([^{}:\n]{1,10}):$/.exec(
    text.slice(Math.max(0, position - 12), position),
  );
  return match?.[1] && COLOR_NAMES.includes(match[1]) ? match[1] : null;
};

// The color the selection already has, if it is exactly one {색:…}.
const currentColor = (text: string, range: Range) => {
  const name = colorOpenerBefore(text, range.start);
  return name && text[range.end] === '}' ? name : null;
};

// A color sits inside other effects or around them ({빨강:**a**} or
// **{빨강:a}**): when the text is colored, also look outside the color.
const throughColor = (text: string, range: Range): Range | null => {
  const name = currentColor(text, range);
  return name
    ? { start: range.start - name.length - 2, end: range.end + 1 }
    : null;
};

// ** and * share the same character: *** is both, so look at how many
// stars surround the text.
const starsAround = (text: string, range: Range) =>
  Math.min(
    runLength(text, range.start, -1, '*'),
    runLength(text, range.end, 1, '*'),
  );

const hasStars = (around: number, size: 1 | 2) =>
  size === 2 ? around >= 2 : around % 2 === 1;

const toggleStars = (text: string, range: Range, size: 1 | 2): TextEdit => {
  const { start, end } = shrinkPast(text, range, '*');
  const outer = throughColor(text, { start, end });
  const target = [{ start, end }, outer].find(
    (candidate) => candidate && hasStars(starsAround(text, candidate), size),
  );

  if (target) {
    return {
      text:
        text.slice(0, target.start - size) +
        text.slice(target.start, target.end) +
        text.slice(target.end + size),
      start: start - size,
      end: end - size,
    };
  }

  const marker = '*'.repeat(size);

  return {
    text:
      text.slice(0, start) +
      marker +
      text.slice(start, end) +
      marker +
      text.slice(end),
    start: start + size,
    end: end + size,
  };
};

const toggleMarker = (text: string, range: Range, marker: string): TextEdit => {
  let { start, end } = range;
  const selected = text.slice(start, end);

  if (
    selected.length > 2 * marker.length &&
    selected.startsWith(marker) &&
    selected.endsWith(marker)
  ) {
    start += marker.length;
    end -= marker.length;
  }

  const wrapped = (candidate: Range | null) =>
    !!candidate &&
    text.slice(candidate.start - marker.length, candidate.start) === marker &&
    text.slice(candidate.end, candidate.end + marker.length) === marker;
  const target = [{ start, end }, throughColor(text, { start, end })].find(
    wrapped,
  );

  if (target) {
    return {
      text:
        text.slice(0, target.start - marker.length) +
        text.slice(target.start, target.end) +
        text.slice(target.end + marker.length),
      start: start - marker.length,
      end: end - marker.length,
    };
  }

  return {
    text:
      text.slice(0, start) +
      marker +
      text.slice(start, end) +
      marker +
      text.slice(end),
    start: start + marker.length,
    end: end + marker.length,
  };
};

export const toggleFormat = (
  text: string,
  start: number,
  end: number,
  kind: FormatKind,
): TextEdit =>
  perLine(text, start, end, (current, range) => {
    if (kind === 'bold') return toggleStars(current, range, 2);
    if (kind === 'italic') return toggleStars(current, range, 1);

    return toggleMarker(current, range, MARKERS[kind]);
  });

// Pick a color: wrap the selection in {색:…}, change the color it already
// has, or (picking the same color again, or `null`) take the color off.
export const applyColor = (
  text: string,
  start: number,
  end: number,
  name: string | null,
): TextEdit =>
  perLine(text, start, end, (current, range) => {
    let { start: s, end: e } = range;

    // the whole {색:…} was selected: work on what is inside
    const selected = current.slice(s, e);
    const inner = /^\{([^{}:\n]{1,10}):([^{}\n]+)\}$/.exec(selected);
    if (inner?.[1] && COLOR_NAMES.includes(inner[1])) {
      s += inner[1].length + 2;
      e -= 1;
    }

    const existing = currentColor(current, { start: s, end: e });

    if (existing) {
      const openerStart = s - existing.length - 2;

      if (!name || name === existing) {
        return {
          text:
            current.slice(0, openerStart) +
            current.slice(s, e) +
            current.slice(e + 1),
          start: openerStart,
          end: openerStart + (e - s),
        };
      }

      const opener = `{${name}:`;

      return {
        text: current.slice(0, openerStart) + opener + current.slice(s),
        start: openerStart + opener.length,
        end: openerStart + opener.length + (e - s),
      };
    }

    if (!name) return { text: current, start: s, end: e };

    const opener = `{${name}:`;

    return {
      text:
        current.slice(0, s) +
        opener +
        current.slice(s, e) +
        '}' +
        current.slice(e),
      start: s + opener.length,
      end: e + opener.length,
    };
  });

const INNER_PATTERNS: [RegExp, string][] = [
  [new RegExp(`\\{(?:${COLOR_NAMES.join('|')}):([^{}\\n]+?)\\}`, 'g'), '$1'],
  [/\*\*\*([^\n]+?)\*\*\*/g, '$1'],
  [/\*\*([^\n]+?)\*\*/g, '$1'],
  [/__([^\n]+?)__/g, '$1'],
  [/~~([^\n]+?)~~/g, '$1'],
  [/\|\|([^\n]+?)\|\|/g, '$1'],
  [/`([^`\n]+)`/g, '$1'],
  [/\*(\S(?:[^*\n]*\S)?)\*/g, '$1'],
  [/(^|[^\p{L}\p{N}_])_(\S(?:[^_\n]*\S)?)_(?![\p{L}\p{N}_])/gu, '$1$2'],
];

const stripInner = (value: string) => {
  let result = value;
  let previous;

  do {
    previous = result;
    for (const [pattern, replacement] of INNER_PATTERNS) {
      result = result.replace(pattern, replacement);
    }
  } while (result !== previous);

  return result;
};

const AROUND = ['***', '**', '*', '__', '~~', '||', '`'];

// "서식 지우기": take every effect and color off the selected text, both the
// ones inside it and the ones wrapped around it.
export const clearFormat = (
  text: string,
  start: number,
  end: number,
): TextEdit =>
  perLine(text, start, end, (current, range) => {
    let { start: s, end: e } = range;
    let value = current;

    for (let guard = 0; guard < 20; guard++) {
      const color = currentColor(value, { start: s, end: e });

      if (color) {
        const length = e - s;
        const openerStart = s - color.length - 2;
        value =
          value.slice(0, openerStart) + value.slice(s, e) + value.slice(e + 1);
        s = openerStart;
        e = openerStart + length;
        continue;
      }

      const marker = AROUND.find(
        (m) =>
          value.slice(s - m.length, s) === m &&
          value.slice(e, e + m.length) === m,
      );

      if (!marker) break;

      value =
        value.slice(0, s - marker.length) +
        value.slice(s, e) +
        value.slice(e + marker.length);
      s -= marker.length;
      e -= marker.length;
    }

    const cleaned = stripInner(value.slice(s, e));

    return {
      text: value.slice(0, s) + cleaned + value.slice(e),
      start: s,
      end: s + cleaned.length,
    };
  });

// Which effects the (first line of the) selection currently has, so the
// toolbar can show them as pressed.
export const activeFormats = (text: string, start: number, end: number) => {
  const range = lineRanges(text, start, end)[0];
  const result = new Set<FormatKind | 'color'>();
  if (!range) return result;

  const stars = shrinkPast(text, range, '*');
  const candidates = [stars, throughColor(text, stars)].filter(
    (c): c is Range => !!c,
  );

  for (const candidate of candidates) {
    const around = starsAround(text, candidate);
    if (hasStars(around, 2)) result.add('bold');
    if (hasStars(around, 1)) result.add('italic');

    for (const [kind, marker] of Object.entries(MARKERS) as [
      FormatKind,
      string,
    ][]) {
      if (
        text.slice(candidate.start - marker.length, candidate.start) ===
          marker &&
        text.slice(candidate.end, candidate.end + marker.length) === marker
      ) {
        result.add(kind);
      }
    }
  }

  if (currentColor(text, range)) result.add('color');

  return result;
};

const MIRRORED = [
  'direction',
  'boxSizing',
  'width',
  'height',
  'overflowX',
  'overflowY',
  'borderTopWidth',
  'borderRightWidth',
  'borderBottomWidth',
  'borderLeftWidth',
  'borderStyle',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'fontStyle',
  'fontVariant',
  'fontWeight',
  'fontStretch',
  'fontSize',
  'lineHeight',
  'fontFamily',
  'textAlign',
  'textTransform',
  'textIndent',
  'letterSpacing',
  'wordSpacing',
  'tabSize',
] as const;

// Where a character offset sits inside a textarea, relative to its top-left
// corner (the usual mirror-div technique).
export const caretCoordinates = (el: HTMLTextAreaElement, position: number) => {
  const computed = window.getComputedStyle(el);
  const mirror = document.createElement('div');
  const style = mirror.style;

  for (const prop of MIRRORED) {
    style[prop] = computed[prop];
  }

  style.position = 'absolute';
  style.visibility = 'hidden';
  style.top = '0';
  style.left = '-9999px';
  style.whiteSpace = 'pre-wrap';
  style.overflowWrap = 'break-word';
  style.overflow = 'hidden';

  mirror.textContent = el.value.slice(0, position);

  const marker = document.createElement('span');
  marker.textContent = el.value.slice(position) || '.';
  mirror.appendChild(marker);

  document.body.appendChild(mirror);

  const fontSize = parseFloat(computed.fontSize) || 16;
  const lineHeight = parseFloat(computed.lineHeight) || fontSize * 1.3;
  const coordinates = {
    top: marker.offsetTop + (parseFloat(computed.borderTopWidth) || 0),
    left: marker.offsetLeft + (parseFloat(computed.borderLeftWidth) || 0),
    height: lineHeight,
  };

  mirror.remove();

  return coordinates;
};
