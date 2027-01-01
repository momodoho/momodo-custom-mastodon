import { useEffect, useRef } from 'react';

import { defineMessages } from 'react-intl';

import { useDispatch } from 'react-redux';

import { fetchRoomsUnread } from 'mastodon/actions/rooms';
import { showAlert } from 'mastodon/actions/alerts';
import { useAppHistory } from 'mastodon/components/router';

const CHECK_INTERVAL = 60 * 1000;

const messages = defineMessages({
  title: { id: 'rooms.new_message_alert.title', defaultMessage: 'New group message' },
  one: { id: 'rooms.new_message_alert.one', defaultMessage: 'A new message came in {title}.' },
  untitled: { id: 'rooms.new_message_alert.untitled', defaultMessage: 'A new group message came in.' },
  many: { id: 'rooms.new_message_alert.many', defaultMessage: 'New messages came in {count} group chats.' },
  open: { id: 'rooms.new_message_alert.open', defaultMessage: 'Open' },
});

// momodo: keeps the group-message unread badge fresh and says when something
// new came in. One check when the app loads (against the read markers stored
// on the server, so a reload or another device shows the right state), then
// one every minute while the tab is visible. A hidden tab skips its checks and
// catches up with a single check as soon as it is shown again, if a minute
// passed. A notice shows when a room's newest unread message is newer than at
// the previous check — not for what was already unread on load, and not for
// the room on screen. Renders nothing.
// Room token -> newest unread id at the previous check. Outside the component
// so a remount (it happens when the app shell re-renders) doesn't take a new
// message for the starting point and swallow its notice.
let seen = null;

export const RoomUnreadPoller = () => {
  const dispatch = useDispatch();
  const history = useAppHistory();
  const historyRef = useRef(history);
  historyRef.current = history;

  useEffect(() => {
    let lastCheck = 0;
    let timer = null;

    const notify = (fresh) => {
      const single = fresh.length === 1 ? fresh[0] : null;
      let message = messages.many;
      if (single) message = single.title ? messages.one : messages.untitled;

      dispatch(showAlert({
        title: messages.title,
        message,
        values: { title: single?.title, count: fresh.length },
        action: messages.open,
        onClick: () => historyRef.current.push(single ? `/rooms/${single.id}` : '/rooms'),
      }));
    };

    const check = () => {
      lastCheck = Date.now();
      dispatch(fetchRoomsUnread())
        .then((data) => {
          const rooms = (data && data.rooms) || [];
          const next = new Map(rooms.map((room) => [room.id, room.latest_id]));

          if (seen !== null) {
            const fresh = rooms.filter((room) => {
              const before = seen.get(room.id);
              const newer = before === undefined || BigInt(room.latest_id) > BigInt(before);
              return newer && window.location.pathname !== `/rooms/${room.id}`;
            });
            if (fresh.length > 0) notify(fresh);
          }

          seen = next;
          return undefined;
        })
        .catch(() => undefined);
    };

    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(tick, CHECK_INTERVAL);
    };

    const tick = () => {
      if (document.visibilityState === 'visible') {
        check();
      }
      schedule();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastCheck >= CHECK_INTERVAL) {
        check();
        schedule();
      }
    };

    check();
    schedule();
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [dispatch]);

  return null;
};
