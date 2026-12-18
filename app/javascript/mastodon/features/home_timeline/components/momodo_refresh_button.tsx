// momodo: "refresh" button in the home column header.
//
// Kept cheap on purpose:
// - posts that streaming already delivered but holds back ("new posts"
//   button setting) are shown first, with no request at all;
// - then ONE request asks only for posts newer than the newest one on screen
//   (expandHomeTimeline without maxId sends since_id), so an up-to-date feed
//   costs an empty response;
// - the button stays disabled for COOLDOWN_MS after each press, and the
//   timeline action itself skips the call while another load is running.
// It never reloads the page or re-fetches posts already shown.

import { useCallback, useEffect, useRef, useState } from 'react';

import { FormattedMessage } from 'react-intl';

import { ArrowClockwiseIcon } from '@phosphor-icons/react';

import { expandHomeTimeline, loadPending } from '@/mastodon/actions/timelines';
import { ColumnHeaderButton } from '@/mastodon/components/column_header';
import { useAppDispatch, useAppSelector } from '@/mastodon/store';

const COOLDOWN_MS = 10_000;

export const HomeRefreshButton: React.FC = () => {
  const dispatch = useAppDispatch();
  const isLoading = useAppSelector(
    (state) => !!state.timelines.getIn(['home', 'isLoading']),
  );
  const [coolingDown, setCoolingDown] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
    },
    [],
  );

  const handleClick = useCallback(() => {
    setCoolingDown(true);
    timer.current = setTimeout(() => {
      setCoolingDown(false);
    }, COOLDOWN_MS);

    window.scrollTo({ top: 0 });
    dispatch(loadPending('home'));
    void Promise.resolve(dispatch(expandHomeTimeline())).then(() => {
      // With the "new posts" button setting, fresh posts land in pending again.
      dispatch(loadPending('home'));
    });
  }, [dispatch]);

  return (
    <ColumnHeaderButton
      icon={ArrowClockwiseIcon}
      onClick={handleClick}
      disabled={coolingDown || isLoading}
      loading={isLoading && coolingDown}
    >
      <FormattedMessage
        id='home.momodo_refresh'
        defaultMessage='Load newest posts'
      />
    </ColumnHeaderButton>
  );
};
