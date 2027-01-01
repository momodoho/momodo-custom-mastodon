// momodo: "답장 안 한 메시지" — among my 100 most recent incoming mentions,
// the ones I have not handled yet (replied to / favourited / boosted),
// rendered as real statuses so those buttons work right here. Handling a
// status removes it from the list LIVE (store-derived filter); the server
// applies the same criteria on the next fetch. No pagination — the header
// dropdown picks how many recent mentions to scan (50/100/200/300, server
// caps it), and the refresh button re-fetches only this list.
import PropTypes from 'prop-types';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { defineMessages, useIntl, FormattedMessage } from 'react-intl';

import { Helmet } from '@unhead/react/helmet';

import { List as ImmutableList } from 'immutable';

import { useDispatch, useSelector } from 'react-redux';

import { ArrowClockwiseIcon } from '@phosphor-icons/react';

import { me } from 'mastodon/initial_state';

import { importFetchedStatuses } from 'mastodon/actions/importer';
import api from 'mastodon/api';
import { Column } from 'mastodon/components/column';
import { ColumnHeader, ColumnHeaderButton } from 'mastodon/components/column_header';
import StatusList from 'mastodon/components/status_list';

import classes from './unreplied_mentions.module.scss';

const messages = defineMessages({
  heading: { id: 'column.unreplied_mentions', defaultMessage: 'Unreplied messages' },
  range: { id: 'unreplied_mentions.range', defaultMessage: 'How many recent mentions to look through' },
  rangeOption: { id: 'unreplied_mentions.range_option', defaultMessage: 'Last {count}' },
});

const LIMITS = [50, 100, 200, 300];
const DEFAULT_LIMIT = 100;
const LIMIT_KEY = 'momodo_unreplied_limit';

const readLimit = () => {
  try {
    const stored = Number(localStorage.getItem(LIMIT_KEY));
    return LIMITS.includes(stored) ? stored : DEFAULT_LIMIT;
  } catch {
    return DEFAULT_LIMIT;
  }
};

const UnrepliedMentions = ({ multiColumn }) => {
  const intl = useIntl();
  const dispatch = useDispatch();
  const [statusIds, setStatusIds] = useState(null);
  const [limit, setLimit] = useState(readLimit);
  const [loading, setLoading] = useState(true);
  const requestId = useRef(0);

  // Only the answer to the latest request is kept, so switching the range
  // quickly can't leave an older list on screen.
  const reload = useCallback(() => {
    const id = ++requestId.current;
    setLoading(true);

    api().get('/api/v1/unreplied_mentions', { params: { limit } })
      .then((response) => {
        if (id !== requestId.current) return undefined;
        dispatch(importFetchedStatuses(response.data));
        setStatusIds(ImmutableList(response.data.map((status) => status.id)));
        return undefined;
      })
      .catch(() => {
        if (id === requestId.current) setStatusIds(ImmutableList());
      })
      .finally(() => {
        if (id === requestId.current) setLoading(false);
      });
  }, [dispatch, limit]);

  useEffect(() => {
    reload();
  }, [reload]);

  const handleLimitChange = useCallback((e) => {
    const value = Number(e.target.value);
    setLimit(value);
    try {
      localStorage.setItem(LIMIT_KEY, String(value));
    } catch {
      // private mode: keep it for this visit only
    }
  }, []);

  const handleRefresh = useCallback(() => {
    window.scrollTo({ top: 0 });
    reload();
  }, [reload]);

  // live removal: drop items the user just handled (reply / favourite /
  // boost) without waiting for a refetch
  const statuses = useSelector((state) => state.get('statuses'));

  const visibleIds = useMemo(() => {
    if (statusIds === null) {
      return null;
    }

    const repliedToByMe = new Set();

    statuses.forEach((status) => {
      if (status.get('account') === me && status.get('in_reply_to_id')) {
        repliedToByMe.add(String(status.get('in_reply_to_id')));
      }
    });

    return statusIds.filter((id) => {
      const status = statuses.get(id);

      if (!status) {
        return true;
      }

      return !status.get('favourited') && !status.get('reblogged') && !repliedToByMe.has(id);
    });
  }, [statuses, statusIds]);

  return (
    <Column bindToDocument={!multiColumn} label={intl.formatMessage(messages.heading)}>
      <ColumnHeader
        title={intl.formatMessage(messages.heading)}
        withBackButton
        extraButtons={<>
          <select
            className={classes.range}
            value={limit}
            onChange={handleLimitChange}
            aria-label={intl.formatMessage(messages.range)}
            title={intl.formatMessage(messages.range)}
          >
            {LIMITS.map((count) => (
              <option key={count} value={count}>
                {intl.formatMessage(messages.rangeOption, { count })}
              </option>
            ))}
          </select>

          <ColumnHeaderButton
            icon={ArrowClockwiseIcon}
            onClick={handleRefresh}
            disabled={loading}
          >
            <FormattedMessage id='unreplied_mentions.refresh' defaultMessage='Refresh this list' />
          </ColumnHeaderButton>
        </>}
      />

      <StatusList
        trackScroll={!multiColumn}
        statusIds={visibleIds || ImmutableList()}
        scrollKey='unreplied_mentions'
        isLoading={visibleIds === null || (loading && visibleIds.size === 0)}
        bindToDocument={!multiColumn}
        emptyMessage={<FormattedMessage id='unreplied_mentions.empty' defaultMessage='Nothing here — you have replied to all of your recent {count} mentions.' values={{ count: limit }} />}
      />

      <Helmet>
        <title>{intl.formatMessage(messages.heading)}</title>
        <meta name='robots' content='noindex' />
      </Helmet>
    </Column>
  );
};

UnrepliedMentions.propTypes = {
  multiColumn: PropTypes.bool,
};

// eslint-disable-next-line import/no-default-export
export default UnrepliedMentions;
