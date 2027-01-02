// momodo: 4.x-style content warning. The warning field stays hidden until the
// button next to the visibility picker is pressed; pressing it again removes
// the warning. A draft that already has warning text (edit, redraft, a reply
// that copies the warning) shows the field without pressing anything.

import { useCallback } from 'react';

import { defineMessages, useIntl } from 'react-intl';

import classNames from 'classnames';

import { WarningIcon } from '@phosphor-icons/react';

import { changeComposeSpoilerText } from '@/mastodon/actions/compose';
import { IconButton } from '@/mastodon/components/button';
import { momodoSetComposerCwOpen } from '@/mastodon/reducers/slices/composer';
import { useAppDispatch, useAppSelector } from '@/mastodon/store';

import classes from './momodo_cw_toggle.module.scss';

const messages = defineMessages({
  add: { id: 'compose.momodo_cw.add', defaultMessage: 'Add content warning' },
  remove: {
    id: 'compose.momodo_cw.remove',
    defaultMessage: 'Remove content warning',
  },
});

export const MOMODO_CW_INPUT_ATTR = 'data-momodo-cw';

export const useMomodoCwShown = () =>
  useAppSelector(
    (state) =>
      state.composer.momodoCwOpen || !!state.compose.get('spoiler_text'),
  );

export const MomodoCwToggle: React.FC = () => {
  const intl = useIntl();
  const dispatch = useAppDispatch();
  const shown = useMomodoCwShown();

  const handleClick = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>) => {
    if (shown) {
      dispatch(momodoSetComposerCwOpen(false));
      dispatch(changeComposeSpoilerText(''));
      return;
    }

    dispatch(momodoSetComposerCwOpen(true));
    // the field is already mounted (folded away); focus it once it is not inert
    const form = event.currentTarget.closest('form');
    requestAnimationFrame(() => {
      form
        ?.querySelector<HTMLInputElement>(`input[${MOMODO_CW_INPUT_ATTR}]`)
        ?.focus({ preventScroll: true });
    });
  },
    [dispatch, shown],
  );

  const label = intl.formatMessage(shown ? messages.remove : messages.add);

  return (
    <IconButton
      icon={WarningIcon}
      size='sm'
      className={classNames(classes.toggle, shown && classes.active)}
      aria-pressed={shown}
      onClick={handleClick}
    >
      {label}
    </IconButton>
  );
};
