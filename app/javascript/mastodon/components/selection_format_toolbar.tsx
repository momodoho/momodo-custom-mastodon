// momodo: select text in the compose box (or a room's message box) and a
// small toolbar appears under it: text color, bold, italic, underline,
// strikethrough, spoiler, code, clear formatting. It writes the same commands
// the server renders (app/lib/momodo_markdown.rb); see utils/momodo_format.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { RefObject } from 'react';
import { createPortal } from 'react-dom';

import { defineMessages, useIntl } from 'react-intl';

import classNames from 'classnames';

import CodeIcon from '@/material-icons/400-24px/code.svg?react';
import FormatBoldIcon from '@/material-icons/400-24px/format_bold.svg?react';
import FormatClearIcon from '@/material-icons/400-24px/format_clear.svg?react';
import FormatItalicIcon from '@/material-icons/400-24px/format_italic.svg?react';
import FormatPaintIcon from '@/material-icons/400-24px/format_paint.svg?react';
import FormatStrikethroughIcon from '@/material-icons/400-24px/format_strikethrough.svg?react';
import FormatUnderlinedIcon from '@/material-icons/400-24px/format_underlined.svg?react';
import VisibilityOffIcon from '@/material-icons/400-24px/visibility_off.svg?react';
import { Icon } from 'mastodon/components/icon';
import type { IconProp } from 'mastodon/components/icon';
import {
  activeFormats,
  applyColor,
  caretCoordinates,
  clearFormat,
  TEXT_COLORS,
  toggleFormat,
} from 'mastodon/utils/momodo_format';
import type { FormatKind, TextEdit } from 'mastodon/utils/momodo_format';

const messages = defineMessages({
  toolbar: {
    id: 'compose_form.format.toolbar',
    defaultMessage: 'Text formatting',
  },
  color: { id: 'compose_form.format.color', defaultMessage: 'Text color' },
  noColor: { id: 'compose_form.format.no_color', defaultMessage: 'No color' },
  bold: { id: 'compose_form.format.bold', defaultMessage: 'Bold' },
  italic: { id: 'compose_form.format.italic', defaultMessage: 'Italic' },
  underline: {
    id: 'compose_form.format.underline',
    defaultMessage: 'Underline',
  },
  strikethrough: {
    id: 'compose_form.format.strikethrough',
    defaultMessage: 'Strikethrough',
  },
  spoiler: { id: 'compose_form.format.spoiler', defaultMessage: 'Spoiler' },
  code: { id: 'compose_form.format.code', defaultMessage: 'Code' },
  clear: {
    id: 'compose_form.format.clear',
    defaultMessage: 'Clear formatting',
  },
});

const EFFECTS: {
  kind: FormatKind;
  icon: IconProp;
  label: keyof typeof messages;
}[] = [
  { kind: 'bold', icon: FormatBoldIcon, label: 'bold' },
  { kind: 'italic', icon: FormatItalicIcon, label: 'italic' },
  { kind: 'underline', icon: FormatUnderlinedIcon, label: 'underline' },
  {
    kind: 'strikethrough',
    icon: FormatStrikethroughIcon,
    label: 'strikethrough',
  },
  { kind: 'spoiler', icon: VisibilityOffIcon, label: 'spoiler' },
  { kind: 'code', icon: CodeIcon, label: 'code' },
];

const GAP = 8;

interface Position {
  top: number;
  left: number;
}

interface Props {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  // Called with the new text; the toolbar restores the selection itself.
  onChange: (text: string) => void;
  // The current text, so the toolbar also notices changes made from code
  // (the box being emptied after sending fires no input event).
  value?: string;
  disabled?: boolean;
}

// Keep the textarea focused and its text selected while the toolbar is used.
const keepSelection = (e: React.MouseEvent) => {
  e.preventDefault();
};

export const SelectionFormatToolbar: React.FC<Props> = ({
  textareaRef,
  onChange,
  value,
  disabled = false,
}) => {
  const intl = useIntl();
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<{
    below: Position;
    above: Position;
  } | null>(null);
  const [position, setPosition] = useState<Position | null>(null);
  const [showColors, setShowColors] = useState(false);
  const [active, setActive] = useState<Set<string>>(new Set());
  const frame = useRef<number | null>(null);

  const update = useCallback(() => {
    const el = textareaRef.current;

    if (
      !el ||
      disabled ||
      document.activeElement !== el ||
      el.selectionStart === el.selectionEnd
    ) {
      setAnchor(null);
      setShowColors(false);
      return;
    }

    const rect = el.getBoundingClientRect();
    const start = caretCoordinates(el, el.selectionStart);
    const end = caretCoordinates(el, el.selectionEnd);
    const sameLine = start.top === end.top;

    setAnchor({
      below: {
        top: rect.top + end.top - el.scrollTop + end.height + GAP,
        left: rect.left + (sameLine ? start.left : 0) - el.scrollLeft,
      },
      above: {
        top: rect.top + start.top - el.scrollTop - GAP,
        left: rect.left + start.left - el.scrollLeft,
      },
    });
    setActive(activeFormats(el.value, el.selectionStart, el.selectionEnd));
  }, [textareaRef, disabled]);

  const scheduleUpdate = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      update();
    });
  }, [update]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return undefined;

    const events = [
      'select',
      'keyup',
      'mouseup',
      'touchend',
      'scroll',
      'input',
    ];
    events.forEach((name) => {
      el.addEventListener(name, scheduleUpdate);
    });
    el.addEventListener('blur', scheduleUpdate);
    document.addEventListener('selectionchange', scheduleUpdate);
    window.addEventListener('resize', scheduleUpdate);
    window.addEventListener('scroll', scheduleUpdate, true);

    return () => {
      events.forEach((name) => {
        el.removeEventListener(name, scheduleUpdate);
      });
      el.removeEventListener('blur', scheduleUpdate);
      document.removeEventListener('selectionchange', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener('scroll', scheduleUpdate, true);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, [textareaRef, scheduleUpdate]);

  useEffect(() => {
    scheduleUpdate();
  }, [value, scheduleUpdate]);

  // Below the selection when there is room (the phone's own copy/paste menu
  // shows above it), otherwise above; never off the side of the screen.
  useLayoutEffect(() => {
    const toolbar = toolbarRef.current;

    if (!anchor || !toolbar) {
      setPosition(null);
      return;
    }

    const { width, height } = toolbar.getBoundingClientRect();
    const viewportHeight = window.visualViewport?.height ?? window.innerHeight;
    const fitsBelow = anchor.below.top + height <= viewportHeight - GAP;
    const spot = fitsBelow
      ? anchor.below
      : { top: anchor.above.top - height, left: anchor.above.left };

    setPosition({
      top: Math.max(GAP, spot.top),
      left: Math.min(Math.max(GAP, spot.left), window.innerWidth - width - GAP),
    });
  }, [anchor, showColors]);

  const apply = useCallback(
    (edit: (text: string, start: number, end: number) => TextEdit) => {
      const el = textareaRef.current;
      if (!el) return;

      const result = edit(el.value, el.selectionStart, el.selectionEnd);

      if (result.text !== el.value) {
        onChange(result.text);
      }

      // after React has put the new value in
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(result.start, result.end);
        update();
      });
    },
    [textareaRef, onChange, update],
  );

  const handleEffect = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      const kind = e.currentTarget.dataset.kind as FormatKind;
      apply((text, start, end) => toggleFormat(text, start, end, kind));
    },
    [apply],
  );

  const pickColor = useCallback(
    (name: string | null) => {
      setShowColors(false);
      apply((text, start, end) => applyColor(text, start, end, name));
    },
    [apply],
  );

  const handleColor = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      pickColor(e.currentTarget.dataset.color ?? null);
    },
    [pickColor],
  );

  const handleNoColor = useCallback(() => {
    pickColor(null);
  }, [pickColor]);

  const handleClear = useCallback(() => {
    apply(clearFormat);
  }, [apply]);

  const handleToggleColors = useCallback(() => {
    setShowColors((value) => !value);
  }, []);

  if (!anchor) return null;

  return createPortal(
    <div
      ref={toolbarRef}
      className='selection-format-toolbar'
      role='toolbar'
      aria-label={intl.formatMessage(messages.toolbar)}
      style={
        position
          ? { top: position.top, left: position.left }
          : { top: 0, left: 0, visibility: 'hidden' }
      }
      onMouseDown={keepSelection}
    >
      <div className='selection-format-toolbar__row'>
        <button
          type='button'
          className={classNames('selection-format-toolbar__button', {
            active: showColors || active.has('color'),
          })}
          title={intl.formatMessage(messages.color)}
          aria-label={intl.formatMessage(messages.color)}
          aria-expanded={showColors}
          onClick={handleToggleColors}
        >
          <Icon id='format-paint' icon={FormatPaintIcon} />
        </button>

        {EFFECTS.map(({ kind, icon, label }) => (
          <button
            key={kind}
            type='button'
            className={classNames('selection-format-toolbar__button', {
              active: active.has(kind),
            })}
            title={intl.formatMessage(messages[label])}
            aria-label={intl.formatMessage(messages[label])}
            aria-pressed={active.has(kind)}
            data-kind={kind}
            onClick={handleEffect}
          >
            <Icon id={kind} icon={icon} />
          </button>
        ))}

        <button
          type='button'
          className='selection-format-toolbar__button'
          title={intl.formatMessage(messages.clear)}
          aria-label={intl.formatMessage(messages.clear)}
          onClick={handleClear}
        >
          <Icon id='format-clear' icon={FormatClearIcon} />
        </button>
      </div>

      {showColors && (
        <div className='selection-format-toolbar__colors'>
          {TEXT_COLORS.map(({ name, key }) => (
            <button
              key={key}
              type='button'
              className={`selection-format-toolbar__swatch md-color md-color-${key}`}
              title={name}
              aria-label={name}
              data-color={name}
              onClick={handleColor}
            >
              <span />
            </button>
          ))}
          <button
            type='button'
            className='selection-format-toolbar__swatch selection-format-toolbar__swatch--none'
            title={intl.formatMessage(messages.noColor)}
            aria-label={intl.formatMessage(messages.noColor)}
            onClick={handleNoColor}
          >
            <span />
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
};
