// momodo: the post being replied to is clamped to two lines (reply.tsx).
// When it is cut off, a button below opens the whole text and closes it again.

import { useCallback, useLayoutEffect, useState } from 'react';

import { FormattedMessage } from 'react-intl';

import classes from './momodo_reply_more.module.scss';

export const useMomodoReplyMore = (contentKey: unknown) => {
  const [node, setNode] = useState<HTMLAnchorElement | null>(null);
  // Remembers which text was opened, so another reply starts closed again.
  const [openedKey, setOpenedKey] = useState<unknown>(null);
  const expanded = openedKey !== null && openedKey === contentKey;
  const [clipped, setClipped] = useState(false);

  useLayoutEffect(() => {
    const el = node;
    if (!el || expanded) {
      return;
    }

    const check = () => {
      setClipped(el.scrollHeight > el.clientHeight + 1);
    };
    check();

    const observer = new ResizeObserver(check);
    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [node, expanded, contentKey]);

  const toggle = useCallback(() => {
    setOpenedKey(expanded ? null : (contentKey ?? null));
  }, [expanded, contentKey]);

  const button =
    clipped || expanded ? (
      <button type='button' className={classes.more} onClick={toggle}>
        {expanded ? (
          <FormattedMessage
            id='compose.momodo_reply.less'
            defaultMessage='Show less'
          />
        ) : (
          <FormattedMessage
            id='compose.momodo_reply.more'
            defaultMessage='Show more'
          />
        )}
      </button>
    ) : null;

  return {
    setNode,
    className: expanded ? classes.expanded : undefined,
    button,
  };
};
