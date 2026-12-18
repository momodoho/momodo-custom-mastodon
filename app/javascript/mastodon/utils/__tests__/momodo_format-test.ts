import {
  activeFormats,
  applyColor,
  clearFormat,
  toggleFormat,
} from '../momodo_format';

// "[" and "]" mark the selection in these cases.
const parse = (marked: string) => {
  const start = marked.indexOf('[');
  const end = marked.indexOf(']') - 1;
  return { text: marked.replace('[', '').replace(']', ''), start, end };
};

const show = ({
  text,
  start,
  end,
}: {
  text: string;
  start: number;
  end: number;
}) => `${text.slice(0, start)}[${text.slice(start, end)}]${text.slice(end)}`;

const run = (
  marked: string,
  fn: (
    text: string,
    start: number,
    end: number,
  ) => { text: string; start: number; end: number },
) => {
  const { text, start, end } = parse(marked);
  return show(fn(text, start, end));
};

describe('toggleFormat', () => {
  it('wraps the selection and keeps it selected', () => {
    expect(
      run('출석 [일 할 시간]인가', (t, s, e) => toggleFormat(t, s, e, 'bold')),
    ).toBe('출석 **[일 할 시간]**인가');
    expect(
      run('a [b] c', (t, s, e) => toggleFormat(t, s, e, 'underline')),
    ).toBe('a __[b]__ c');
    expect(run('a [b] c', (t, s, e) => toggleFormat(t, s, e, 'spoiler'))).toBe(
      'a ||[b]|| c',
    );
  });

  it('takes the effect off when pressed again', () => {
    expect(run('a **[b]** c', (t, s, e) => toggleFormat(t, s, e, 'bold'))).toBe(
      'a [b] c',
    );
    expect(
      run('a [~~b~~] c', (t, s, e) => toggleFormat(t, s, e, 'strikethrough')),
    ).toBe('a [b] c');
  });

  it('tells bold and italic apart', () => {
    expect(run('**[b]**', (t, s, e) => toggleFormat(t, s, e, 'italic'))).toBe(
      '***[b]***',
    );
    expect(run('***[b]***', (t, s, e) => toggleFormat(t, s, e, 'italic'))).toBe(
      '**[b]**',
    );
    expect(run('***[b]***', (t, s, e) => toggleFormat(t, s, e, 'bold'))).toBe(
      '*[b]*',
    );
    expect(run('*[b]*', (t, s, e) => toggleFormat(t, s, e, 'bold'))).toBe(
      '***[b]***',
    );
  });

  it('keeps spaces at the edges outside the markers', () => {
    expect(
      run('a[ word ]b', (t, s, e) => toggleFormat(t, s, e, 'italic')),
    ).toBe('a *[word]* b');
  });

  it('formats each line of a multi-line selection', () => {
    expect(
      run('[one\n\ntwo]', (t, s, e) => toggleFormat(t, s, e, 'bold')),
    ).toBe('**[one**\n\n**two]**');
  });
});

describe('applyColor', () => {
  it('colors, recolors and uncolors', () => {
    expect(run('a [b] c', (t, s, e) => applyColor(t, s, e, '빨강'))).toBe(
      'a {빨강:[b]} c',
    );
    expect(
      run('a {빨강:[b]} c', (t, s, e) => applyColor(t, s, e, '파랑')),
    ).toBe('a {파랑:[b]} c');
    expect(
      run('a {빨강:[b]} c', (t, s, e) => applyColor(t, s, e, '빨강')),
    ).toBe('a [b] c');
    expect(run('a [{빨강:b}] c', (t, s, e) => applyColor(t, s, e, null))).toBe(
      'a [b] c',
    );
  });

  it('works together with other effects', () => {
    expect(run('**[굵게]**', (t, s, e) => applyColor(t, s, e, '보라'))).toBe(
      '**{보라:[굵게]}**',
    );
    // the effect outside the color can still be taken off
    expect(
      run('**{보라:[굵게]}**', (t, s, e) => toggleFormat(t, s, e, 'bold')),
    ).toBe('{보라:[굵게]}');
    expect(
      run('~~{보라:[a]}~~', (t, s, e) =>
        toggleFormat(t, s, e, 'strikethrough'),
      ),
    ).toBe('{보라:[a]}');
  });
});

describe('clearFormat', () => {
  it('removes effects around and inside the selection', () => {
    expect(run('**{빨강:[a]}**', clearFormat)).toBe('[a]');
    expect(run('x [**b** ~~c~~ {초록:d} ||e||] y', clearFormat)).toBe(
      'x [b c d e] y',
    );
  });

  it('leaves snake_case and plain braces alone', () => {
    expect(run('[snake_case_name {1, 2}]', clearFormat)).toBe(
      '[snake_case_name {1, 2}]',
    );
  });
});

describe('activeFormats', () => {
  it('reports what the selection already has', () => {
    const { text, start, end } = parse('***{빨강:[a]}***');
    expect(activeFormats(text, start, end)).toEqual(
      new Set(['bold', 'italic', 'color']),
    );

    const plain = parse('__[a]__');
    expect(activeFormats(plain.text, plain.start, plain.end)).toEqual(
      new Set(['underline']),
    );
  });
});
