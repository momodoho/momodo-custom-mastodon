import { useCallback } from 'react';

import { FormattedMessage } from 'react-intl';

import { changeComposeVisibility } from '@/mastodon/actions/compose_typed';
import type { StatusVisibility } from '@/mastodon/api_types/statuses';
import { Button, CaretIcon } from '@/mastodon/components/button';
import {
  Menu,
  MenuList,
  MenuTrigger,
  MenuItemGroup,
  MenuItemRadio,
} from '@/mastodon/components/menu';
import { Tooltip } from '@/mastodon/components/tooltip';
import { useAppDispatch, useAppSelector } from '@/mastodon/store';

import { selectComposePrivacy } from './selectors';

// momodo: a post here is 전체 공개 (unlisted) or 비공개 멘션 (direct), nothing
// else (the server enforces the same rule). Unlike upstream, a private
// message can be switched back to 전체 공개 from the same menu.
export const ComposeVisibility: React.FC<{ className?: string }> = ({
  className,
}) => {
  const privacy = useAppSelector(selectComposePrivacy);
  const isEditing = useAppSelector((state) => !!state.compose.get('id'));

  if (isEditing) {
    return (
      <div className={className}>
        <Tooltip
          renderTextWhenClosed
          text={
            <FormattedMessage
              id='compose.privacy.editing'
              defaultMessage='Visibility can’t be edited after a post has been published.'
            />
          }
        >
          {({ getTooltipProps, tooltipId }) => (
            <Button
              {...getTooltipProps()}
              size='sm'
              aria-disabled
              aria-describedby={tooltipId}
            >
              <ComposeVisibilityButtonText privacy={privacy} />
            </Button>
          )}
        </Tooltip>
      </div>
    );
  }

  return (
    <div className={className}>
      <Menu>
        <MenuTrigger as={Button} size='sm' trailingIcon={CaretIcon}>
          <ComposeVisibilityButtonText privacy={privacy} />
        </MenuTrigger>

        <ComposeVisibilityMenu />
      </Menu>
    </div>
  );
};

export const ComposeVisibilityButtonText: React.FC<{
  privacy: StatusVisibility;
}> = ({ privacy }) => {
  if (privacy === 'direct') {
    return (
      <FormattedMessage
        id='privacy.direct.short'
        defaultMessage='Specific people'
      />
    );
  }

  return (
    <FormattedMessage
      id='privacy.unlisted.short'
      defaultMessage='Quiet public'
    />
  );
};

const ComposeVisibilityMenu: React.FC = () => {
  const privacy = useAppSelector(selectComposePrivacy);

  const dispatch = useAppDispatch();
  const handlePrivacyChange = useCallback(
    ({ value }: { value: string }) => {
      if (value === 'direct' || value === 'unlisted') {
        dispatch(changeComposeVisibility(value));
      }
    },
    [dispatch],
  );

  return (
    <MenuList placement='bottom-start' offset={4} maxWidth={280}>
      <MenuItemGroup
        label={
          <FormattedMessage
            id='compose.visibility.title'
            defaultMessage='Visibility'
          />
        }
      >
        <MenuItemRadio
          name='visibility'
          value='unlisted'
          checked={privacy !== 'direct'}
          onChange={handlePrivacyChange}
          description={
            <FormattedMessage
              id='privacy.unlisted.long'
              defaultMessage='Fewer algorithmic fanfares'
            />
          }
        >
          <FormattedMessage
            id='privacy.unlisted.short'
            defaultMessage='Quiet public'
          />
        </MenuItemRadio>

        <MenuItemRadio
          name='visibility'
          value='direct'
          checked={privacy === 'direct'}
          onChange={handlePrivacyChange}
          description={
            <FormattedMessage
              id='privacy.direct.long'
              defaultMessage='Everyone mentioned in the post'
            />
          }
        >
          <FormattedMessage
            id='privacy.direct.short'
            defaultMessage='Specific people'
          />
        </MenuItemRadio>
      </MenuItemGroup>
    </MenuList>
  );
};
