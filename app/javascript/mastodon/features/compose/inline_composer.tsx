// momodo: Twitter-style composer at the top of the home timeline.
//
// It is the same ComposeForm as the popup, rendered headless in the feed, so
// every composer feature (visibility, formatting, colours, schedule, media)
// works here too. Both share the one compose draft, so only one of them is on
// screen at a time: this box shows while the popup is hidden, and steps aside
// while the popup is open or minimised. The popup's own "new post" button is
// unchanged; pressing it while a draft is here carries the draft into the
// popup (see openNewComposer in reducers/slices/composer.ts).
//
// On wide screens the composer sits in the right column instead
// (momodo_side_composer.tsx) and this box is not shown.
//
// The box can be folded into a one-line bar; the choice is kept per account
// in the web settings (settings.composer.inlineCollapsed).
//
// Kept in its own file so upstream merges only touch the one line that mounts
// it in features/home_timeline/index.jsx.

import { useCallback } from 'react';

import { FormattedMessage } from 'react-intl';

import { CaretDownIcon, CaretUpIcon } from '@phosphor-icons/react';

import { changeSetting } from '@/mastodon/actions/settings';
import { IconButton } from '@/mastodon/components/button';
import { useConfirmBeforePageClose } from '@/mastodon/hooks/useConfirmBeforePageClose';
import { useIdentity } from '@/mastodon/identity_context';
import {
  requestComposerFocus,
  selectComposerIsChanged,
} from '@/mastodon/reducers/slices/composer';
import { useAppDispatch, useAppSelector } from '@/mastodon/store';

import { useBreakpoint } from '../ui/hooks/useBreakpoint';

import { ComposeForm } from './form';
import classes from './inline_composer.module.scss';

export const HomeInlineComposer: React.FC = () => {
  const dispatch = useAppDispatch();
  const { signedIn } = useIdentity();
  const isMobile = useBreakpoint('openable');
  const displayState = useAppSelector((state) => state.composer.displayState);
  const isChanged = useAppSelector(selectComposerIsChanged);
  const draft = useAppSelector((state) => state.compose.get('text') as string);
  const collapsed = useAppSelector(
    (state) => !!state.settings.getIn(['composer', 'inlineCollapsed']),
  );

  const setCollapsed = useCallback(
    (value: boolean) => {
      dispatch(changeSetting(['composer', 'inlineCollapsed'], value));
    },
    [dispatch],
  );
  const handleCollapse = useCallback(() => {
    setCollapsed(true);
  }, [setCollapsed]);
  const handleExpand = useCallback(() => {
    setCollapsed(false);
  }, [setCollapsed]);
  const handleExpandAndFocus = useCallback(() => {
    setCollapsed(false);
    dispatch(requestComposerFocus());
  }, [dispatch, setCollapsed]);

  const sideShown = useAppSelector((state) => state.composer.momodoSide);
  const isShown =
    signedIn && !isMobile && !sideShown && displayState === 'hidden';

  useConfirmBeforePageClose(isShown && isChanged);

  if (!isShown) {
    return null;
  }

  if (collapsed) {
    const trimmed = draft.trim();
    const firstLine = trimmed ? trimmed.split('\n')[0] : null;

    return (
      <div className={classes.collapsedRoot}>
        <button
          type='button'
          className={classes.collapsedText}
          onClick={handleExpandAndFocus}
        >
          {firstLine ?? (
            <FormattedMessage
              id='compose.post.placeholder'
              defaultMessage='What would you like to say?'
            />
          )}
        </button>

        <IconButton
          size='sm'
          variant='ghost'
          icon={CaretDownIcon}
          onClick={handleExpand}
          tooltipPlacement='top'
        >
          <FormattedMessage
            id='compose.momodo_inline.expand'
            defaultMessage='Unfold the composer'
          />
        </IconButton>
      </div>
    );
  }

  return (
    <div className={classes.root}>
      <ComposeForm headless className={classes.form} />

      <IconButton
        size='sm'
        variant='ghost'
        icon={CaretUpIcon}
        onClick={handleCollapse}
        tooltipPlacement='top'
        className={classes.collapseButton}
      >
        <FormattedMessage
          id='compose.momodo_inline.collapse'
          defaultMessage='Fold the composer'
        />
      </IconButton>
    </div>
  );
};
