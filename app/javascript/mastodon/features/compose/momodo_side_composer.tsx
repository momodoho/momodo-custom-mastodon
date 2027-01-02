// momodo: 4.x-style composer in the empty right column of the single-column
// layout. Same headless ComposeForm as the home timeline box
// (inline_composer.tsx) and the same one draft. While it is on screen the
// home box steps aside, and "new post", replies, mentions and edits are
// written here instead of in the popup (reducers/slices/composer.ts checks
// composer.momodoSide). The popup still works when it is open or minimised;
// this panel then stays empty.
//
// Kept in its own file so upstream merges only touch the one line that mounts
// it in features/ui/components/columns_area/index.tsx.

import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { FormattedMessage } from 'react-intl';

import { Link, useLocation } from 'react-router-dom';

import { Avatar } from '@/mastodon/components/avatar';
import { DisplayName } from '@/mastodon/components/display_name';
import { useAccount } from '@/mastodon/hooks/useAccount';
import { useCurrentAccountId } from '@/mastodon/hooks/useAccountId';
import { useConfirmBeforePageClose } from '@/mastodon/hooks/useConfirmBeforePageClose';
import { useIdentity } from '@/mastodon/identity_context';
import {
  closeComposer,
  momodoSetSideComposer,
  selectComposerIsChanged,
} from '@/mastodon/reducers/slices/composer';
import { useAppDispatch, useAppSelector } from '@/mastodon/store';

import { ComposeForm } from './form';
import classes from './momodo_side_composer.module.scss';

// The right column is (viewport - 600px) / 2 wide; from here it fits the form.
const WIDE_QUERY = '(min-width: 1280px)';

// Group chat (rooms) has its own message box, so the panel steps aside there
// and comes back as soon as you leave.
const HIDDEN_PATHS = /^\/rooms(\/|$)/;

// Who is writing, like the 4.x navigation bar above the composer.
const MomodoSideProfile: React.FC = () => {
  const account = useAccount(useCurrentAccountId());

  if (!account) {
    return null;
  }

  return (
    <Link to={`/@${account.acct}`} className={classes.profile}>
      <Avatar account={account} size={46} />
      <span className={classes.profileNames}>
        <DisplayName
          account={account}
          variant='simple'
          className={classes.profileName}
        />
        <span className={classes.profileAcct}>@{account.acct}</span>
      </span>
    </Link>
  );
};

const subscribe = (callback: () => void) => {
  const watcher = window.matchMedia(WIDE_QUERY);
  watcher.addEventListener('change', callback);
  return () => {
    watcher.removeEventListener('change', callback);
  };
};

export const MomodoSideComposer: React.FC = () => {
  const dispatch = useAppDispatch();
  const { signedIn } = useIdentity();
  const wide = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(WIDE_QUERY).matches,
  );
  const { pathname } = useLocation();
  const shown = signedIn && wide && !HIDDEN_PATHS.test(pathname);
  const displayState = useAppSelector((state) => state.composer.displayState);
  const isChanged = useAppSelector(selectComposerIsChanged);
  const active = shown && displayState === 'hidden';
  const replying = useAppSelector((state) => !!state.compose.get('in_reply_to'));
  const editing = useAppSelector((state) => !!state.compose.get('id'));

  // The popup cancels a reply or an edit with its close button; headless
  // there is none, so this row stands in for it.
  const handleCancel = useCallback(() => {
    dispatch(closeComposer());
  }, [dispatch]);

  useEffect(() => {
    dispatch(momodoSetSideComposer(shown));
    return () => {
      dispatch(momodoSetSideComposer(false));
    };
  }, [dispatch, shown]);

  useConfirmBeforePageClose(active && isChanged);

  if (!shown) {
    return null;
  }

  return (
    <aside className={classes.root}>
      <MomodoSideProfile />
      {active && (
        <div className={classes.box}>
          {(replying || editing) && (
            <div className={classes.bar}>
              <span>
                {editing ? (
                  <FormattedMessage
                    id='compose.momodo_side.editing'
                    defaultMessage='Editing a post'
                  />
                ) : (
                  <FormattedMessage
                    id='compose.momodo_side.replying'
                    defaultMessage='Writing a reply'
                  />
                )}
              </span>
              <button
                type='button'
                className={classes.cancel}
                onClick={handleCancel}
              >
                <FormattedMessage
                  id='compose.momodo_side.cancel'
                  defaultMessage='Cancel'
                />
              </button>
            </div>
          )}
          <ComposeForm headless className={classes.form} />
        </div>
      )}
    </aside>
  );
};
