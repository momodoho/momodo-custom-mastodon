import { useEffect } from 'react';

import { FormattedMessage } from 'react-intl';

import type { Map as ImmutableMap } from 'immutable';

import FediIcon from '@/images/icons/icon_fediverse.svg?react';
import { fetchFollowRequests } from '@/mastodon/actions/accounts';
import { fetchLists } from '@/mastodon/actions/lists';
import { fetchFollowedHashtags } from '@/mastodon/actions/tags_typed';
import { useIdentity } from '@/mastodon/identity_context';
import { localLiveFeedAccess } from '@/mastodon/initial_state';
import { canViewFeed } from '@/mastodon/permissions';
import { getOrderedLists } from '@/mastodon/selectors/lists';
import { selectUnreadNotificationGroupsCount } from '@/mastodon/selectors/notifications';
import { useAppDispatch, useAppSelector } from '@/mastodon/store';

import { useHasAnnouncements } from '../announcements/hooks';

export function useCustomFeeds() {
  const dispatch = useAppDispatch();
  const { signedIn } = useIdentity();
  const customFeeds = useAppSelector((state) => getOrderedLists(state));

  useEffect(() => {
    if (signedIn) {
      void dispatch(fetchLists());
    }
  }, [dispatch, signedIn]);

  return {
    customFeeds,
  };
}

export function useFollowedHashtags() {
  const dispatch = useAppDispatch();
  const { signedIn } = useIdentity();
  const { tags, stale } = useAppSelector((state) => state.followedTags);

  useEffect(() => {
    if (stale && signedIn) {
      void dispatch(fetchFollowedHashtags());
    }
  }, [dispatch, stale, signedIn]);

  return { followedHashtags: tags };
}

// momodo: number of my rooms with messages I haven't seen (kept fresh by
// RoomUnreadPoller, cleared by opening the room).
export function useRoomUnreadCount() {
  return useAppSelector((state) => state.room_unread.size);
}

export function useNotificationsCount() {
  const unreadNotificationsCount = useAppSelector(
    selectUnreadNotificationGroupsCount,
  );
  const { signedIn } = useIdentity();

  const { unreadAnnouncementCount } = useHasAnnouncements({ fetch: signedIn });

  return unreadNotificationsCount + unreadAnnouncementCount;
}

export function useFollowRequestsCount({
  fetch = true,
}: { fetch?: boolean } = {}) {
  const followRequestsCount = useAppSelector(
    (state) =>
      (
        state.user_lists.getIn(['follow_requests', 'items']) as
          | ImmutableMap<string, unknown>
          | undefined
      )?.size ?? 0,
  );
  const dispatch = useAppDispatch();

  useEffect(() => {
    if (fetch) {
      dispatch(fetchFollowRequests());
    }
  }, [dispatch, fetch]);

  return followRequestsCount;
}

const isFediverseFeedsLinkActive = (
  match: unknown,
  { pathname }: { pathname: string },
) => {
  return !!match || pathname.startsWith('/public');
};

export function usePublicFeedsLink() {
  const { signedIn, permissions } = useIdentity();

  const canViewLocalFeed = canViewFeed(
    signedIn,
    permissions,
    localLiveFeedAccess,
  );
  // momodo: one feed only — this server (/public and /public/remote redirect
  // to /public/local, see features/ui/index.jsx). Hidden when that feed is off.
  if (!canViewLocalFeed) {
    return null;
  }

  return {
    link: '/public/local',
    icon: FediIcon,
    isActive: isFediverseFeedsLinkActive,
    label: (
      <FormattedMessage
        id='column.firehose_singular'
        defaultMessage='Live feed'
      />
    ),
  };
}
