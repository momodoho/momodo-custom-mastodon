import { useCallback, useRef } from 'react';

import { defineMessages, useIntl } from 'react-intl';

import { EyeSlashIcon } from '@phosphor-icons/react';

import { changeComposeSpoilerText } from '@/mastodon/actions/compose';
import { TextInput } from '@/mastodon/components/form_fields';
import { normalizeKey } from '@/mastodon/components/hotkeys/utils';
import { Icon } from '@/mastodon/components/icon';
import {
  clearComposerErrors,
  requestComposerFocus,
} from '@/mastodon/reducers/slices/composer';
import { useAppDispatch, useAppSelector } from '@/mastodon/store';
import { isKeyComposing } from '@/mastodon/utils/events';

import classes from '../styles.module.scss';

import {
  MOMODO_CW_INPUT_ATTR,
  useMomodoCwShown,
} from './momodo_cw_toggle'; // momodo
import momodoClasses from './momodo_cw_toggle.module.scss'; // momodo
import { selectComposeSensitive } from './selectors';

const messages = defineMessages({
  placeholder: {
    id: 'compose.sensitive.placeholder',
    defaultMessage: 'Add content warning…',
  },
  sensitiveMissing: {
    id: 'form_error.blank',
    defaultMessage: 'Field cannot be blank.',
  },
});

// momodo: the field only shows after the content warning button is pressed.
// It stays mounted and folds away (inert while closed) so opening and closing
// can slide instead of jumping the text box.
export const ComposeSensitiveField: React.FC<
  React.ComponentPropsWithoutRef<'input'>
> = (props) => {
  const shown = useMomodoCwShown();
  return (
    <div
      className={momodoClasses.collapse}
      data-open={shown}
      inert={!shown}
    >
      <div className={momodoClasses.collapseInner}>
        <MomodoSensitiveField {...props} />
      </div>
    </div>
  );
};

const MomodoSensitiveField: React.FC<
  React.ComponentPropsWithoutRef<'input'>
> = (props) => {
  const { sensitiveText } = useAppSelector(selectComposeSensitive);

  const intl = useIntl();
  const inputRef = useRef<HTMLInputElement>(null);
  const dispatch = useAppDispatch();

  const onChange: React.ChangeEventHandler<HTMLInputElement> = useCallback(
    (event) => {
      dispatch(changeComposeSpoilerText(event.target.value));
      if (event.target.value) {
        dispatch(clearComposerErrors(['empty']));
      }
    },
    [dispatch],
  );
  const onKeyDown: React.KeyboardEventHandler<HTMLInputElement> = useCallback(
    (event) => {
      if (isKeyComposing(event)) {
        return;
      }

      const key = normalizeKey(event.key);
      if (key === 'enter') {
        event.preventDefault();
        dispatch(requestComposerFocus());
        return false;
      } else if (key === 'escape') {
        event.preventDefault();
        inputRef.current?.blur();
        return false;
      }
      return;
    },
    [dispatch],
  );

  const onWrapperClick: React.MouseEventHandler = useCallback((event) => {
    if (event.target instanceof HTMLInputElement) {
      return;
    }
    inputRef.current?.focus();
  }, []);


  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div
      className={classes.sensitiveWrapper}
      data-contents={!!sensitiveText}
      onClick={onWrapperClick}
    >
      {/* momodo: only shown once asked for, so no "+ add" look */}
      <Icon icon={EyeSlashIcon} />
      <TextInput
        {...props}
        ref={inputRef}
        {...{ [MOMODO_CW_INPUT_ATTR]: true }}
        aria-required='true'
        value={sensitiveText}
        onChange={onChange}
        onKeyDown={onKeyDown}
        className={classes.sensitive}
        placeholder={intl.formatMessage(messages.placeholder)}
      />
    </div>
  );
};
