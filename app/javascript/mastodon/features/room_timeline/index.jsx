import PropTypes from 'prop-types';
import { PureComponent } from 'react';

import { defineMessages, FormattedMessage } from 'react-intl';

import { Helmet } from '@unhead/react/helmet';
import { Link, withRouter } from 'react-router-dom';

import ImmutablePropTypes from 'react-immutable-proptypes';
import { connect } from 'react-redux';

import { BellIcon, BellSlashIcon } from '@phosphor-icons/react';

import { injectIntl } from '@/mastodon/components/intl';
import ArrowBackIcon from '@/material-icons/400-24px/arrow_back.svg?react';
import CampaignIcon from '@/material-icons/400-24px/campaign.svg?react';
import EditIcon from '@/material-icons/400-24px/edit.svg?react';
import GroupsIcon from '@/material-icons/400-24px/groups.svg?react';
import LogoutIcon from '@/material-icons/400-24px/logout.svg?react';
import PersonAddIcon from '@/material-icons/400-24px/person_add.svg?react';
import { showAlert } from 'mastodon/actions/alerts';
import { openModal } from 'mastodon/actions/modal';
import { catchUpRoomTimeline, fetchRoom, fetchRoomPins, fetchRooms, leaveRoom, destroyRoom, markRoomRead, setRoomPushMuted } from 'mastodon/actions/rooms';
import { Icon } from 'mastodon/components/icon';
import { connectRoomStream } from 'mastodon/actions/streaming';
import { expandRoomTimeline } from 'mastodon/actions/timelines';
import { LoadingIndicator } from 'mastodon/components/loading_indicator';
import { RoomAvatar } from 'mastodon/features/rooms/components/room_avatar';
import { RoomsShell } from 'mastodon/features/rooms/components/rooms_shell';
import BundleColumnError from 'mastodon/features/ui/components/bundle_column_error';
import { WithRouterPropTypes } from 'mastodon/utils/react_router';

import { RoomChat } from './components/room_chat';
import { RoomComposer } from './components/room_composer';
import { RoomPinsBanner } from './components/room_pins_banner';

const messages = defineMessages({
  leaveTitle: { id: 'rooms.leave.title', defaultMessage: 'Leave room' },
  leaveMessage: { id: 'rooms.leave.message', defaultMessage: 'Leave this room? You will no longer see its messages or be able to post here. Posts you already wrote stay in the room.' },
  leaveConfirm: { id: 'rooms.leave.confirm', defaultMessage: 'Leave' },
  destroyTitle: { id: 'rooms.destroy.title', defaultMessage: 'Leave and delete room' },
  destroyMessage: { id: 'rooms.destroy.message', defaultMessage: 'You own this room, so leaving deletes it. Every member is removed and every message in the room is permanently erased. This cannot be undone.' },
  destroyConfirm: { id: 'rooms.destroy.confirm', defaultMessage: 'Delete room' },
  destroyed: { id: 'rooms.destroyed.title', defaultMessage: 'Room deleted' },
  back: { id: 'rooms.back', defaultMessage: 'Back' },
  manage: { id: 'rooms.manage_members', defaultMessage: 'Invite / manage members' },
  leave: { id: 'rooms.leave.action', defaultMessage: 'Leave room' },
  members: { id: 'rooms.members.title', defaultMessage: 'Members' },
  destroy: { id: 'rooms.destroy.action', defaultMessage: 'Leave and delete room' },
  pins: { id: 'rooms.pins.title', defaultMessage: 'Group notices' },
  rename: { id: 'rooms.rename.title', defaultMessage: 'Rename room' },
  pushMute: { id: 'rooms.push.mute', defaultMessage: 'Turn off push notifications for this room' },
  pushUnmute: { id: 'rooms.push.unmute', defaultMessage: 'Turn on push notifications for this room' },
  pushMuted: { id: 'rooms.push.muted', defaultMessage: 'Push notifications for this room are off on all your devices.' },
  pushUnmuted: { id: 'rooms.push.unmuted', defaultMessage: 'Push notifications for this room are on again.' },
});

const mapStateToProps = (state, props) => ({
  room: state.getIn(['rooms', props.params.id]),
  // momodo: unread badge — newest message id in this room + whether the
  // poller still thinks it is unread; either changing means "mark read again".
  topId: state.getIn(['timelines', `room:${props.params.id}`, 'items', 0]),
  isUnread: state.get('room_unread').has(props.params.id),
});

const MARK_READ_DELAY = 2000;
// momodo: safety net while a room is on screen — the stream should bring every
// message, but a half-dead connection (phone, flaky network) can drop some
// silently. One cheap "anything newer?" request.
const CATCH_UP_INTERVAL = 30 * 1000;

class RoomTimeline extends PureComponent {

  static propTypes = {
    params: PropTypes.object.isRequired,
    dispatch: PropTypes.func.isRequired,
    intl: PropTypes.object.isRequired,
    room: PropTypes.oneOfType([ImmutablePropTypes.map, PropTypes.bool]),
    topId: PropTypes.string,
    isUnread: PropTypes.bool,
    ...WithRouterPropTypes,
  };

  handleShowMembers = () => {
    const { dispatch } = this.props;
    const { id } = this.props.params;

    dispatch(openModal({ modalType: 'ROOM_MEMBERS', modalProps: { roomId: id } }));
  };

  // momodo: owner-only rename
  handleRename = () => {
    const { dispatch } = this.props;
    const { id } = this.props.params;

    dispatch(openModal({ modalType: 'ROOM_RENAME', modalProps: { roomId: id } }));
  };

  // momodo: 그룹 공지 popup
  // momodo: per-room push switch (app push only; badge and in-page notice stay)
  handleTogglePush = () => {
    const { dispatch, room } = this.props;
    const { id } = this.props.params;
    const muted = !room.get('push_muted');

    dispatch(setRoomPushMuted(id, muted))
      .then(() => dispatch(showAlert({ message: muted ? messages.pushMuted : messages.pushUnmuted })))
      .catch(() => undefined);
  };

  handleShowPins = () => {
    const { dispatch } = this.props;
    const { id } = this.props.params;

    dispatch(openModal({ modalType: 'ROOM_PINS', modalProps: { roomId: id } }));
  };

  handleLeave = () => {
    const { dispatch, history, intl, room } = this.props;
    const { id } = this.props.params;

    // The owner cannot walk out and leave the room behind: their exit blows it
    // up, so they get a heavier warning and a different confirm label.
    const isOwner = !!(room && room.get && room.get('owner'));

    dispatch(openModal({
      modalType: 'CONFIRM',
      modalProps: {
        title: intl.formatMessage(isOwner ? messages.destroyTitle : messages.leaveTitle),
        message: intl.formatMessage(isOwner ? messages.destroyMessage : messages.leaveMessage),
        confirm: intl.formatMessage(isOwner ? messages.destroyConfirm : messages.leaveConfirm),
        onConfirm: () => {
          dispatch(isOwner ? destroyRoom(id) : leaveRoom(id))
            .then(() => {
              dispatch(fetchRooms());
              history.push('/rooms');
              return '';
            })
            .catch(() => {});
        },
      },
    }));
  };

  componentDidMount () {
    const { dispatch } = this.props;
    const { id } = this.props.params;

    dispatch(fetchRoom(id));
    // Opened before: add what came in meanwhile instead of reloading.
    dispatch(catchUpRoomTimeline(id));
    dispatch(fetchRoomPins(id));

    this.disconnect = dispatch(connectRoomStream(id));

    this.markRead();
    document.addEventListener('visibilitychange', this.handleVisibility);
    window.addEventListener('online', this.catchUp);
    this.catchUpTimer = setInterval(this.handleTick, CATCH_UP_INTERVAL);
  }

  catchUp = () => {
    this.props.dispatch(catchUpRoomTimeline(this.props.params.id));
  };

  handleTick = () => {
    if (document.visibilityState === 'visible') {
      this.catchUp();
    }
  };

  // momodo: unread badge. Opening a room reads it. While it stays open, new
  // messages arriving over the stream are read too — batched (one request per
  // burst) and only while the tab is actually visible; a hidden tab reads
  // them when it comes back.
  markRead = () => {
    clearTimeout(this.markReadTimer);
    this.markReadTimer = null;

    if (document.visibilityState !== 'visible') {
      this.pendingRead = true;
      return;
    }

    this.pendingRead = false;
    this.props.dispatch(markRoomRead(this.props.params.id));
  };

  scheduleMarkRead = () => {
    if (!this.markReadTimer) {
      this.markReadTimer = setTimeout(this.markRead, MARK_READ_DELAY);
    }
  };

  handleVisibility = () => {
    if (document.visibilityState !== 'visible') {
      return;
    }

    // Back to the tab (or the phone woke up): fetch what the stream may have missed.
    this.catchUp();

    if (this.pendingRead) {
      this.markRead();
    }
  };

  componentDidUpdate (prevProps) {
    const { dispatch, params: { id } } = this.props;

    if (id !== prevProps.params.id) {
      if (this.disconnect) {
        this.disconnect();
        this.disconnect = null;
      }

      dispatch(fetchRoom(id));
      dispatch(catchUpRoomTimeline(id));
      dispatch(fetchRoomPins(id));

      this.disconnect = dispatch(connectRoomStream(id));

      this.markRead();
    } else if (this.props.topId !== prevProps.topId || (this.props.isUnread && !prevProps.isUnread)) {
      this.scheduleMarkRead();
    }
  }

  componentWillUnmount () {
    clearTimeout(this.markReadTimer);
    clearInterval(this.catchUpTimer);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    window.removeEventListener('online', this.catchUp);

    if (this.disconnect) {
      this.disconnect();
      this.disconnect = null;
    }
  }

  handleLoadMore = maxId => {
    const { id } = this.props.params;
    this.props.dispatch(expandRoomTimeline(id, { maxId }));
  };


  render () {
    const { intl, room } = this.props;
    const { id } = this.props.params;

    if (typeof room === 'undefined') {
      return (
        <RoomsShell pane='chat' activeId={id}>
          <div className='room-chat__loading'><LoadingIndicator /></div>
        </RoomsShell>
      );
    } else if (room === false) {
      return (
        <BundleColumnError errorType='routing' />
      );
    } else if (room.get('deleted')) {
      // The owner blew the room up while we had it open (or we just did it
      // ourselves) — say so instead of leaving a dead timeline on screen.
      return (
        <RoomsShell pane='chat' activeId={id}>
          <div className='rooms-placeholder'>
            <div className='rooms-placeholder__icon'><Icon id='users' icon={GroupsIcon} /></div>
            <h2>{intl.formatMessage(messages.destroyed)}</h2>
            <p>
              <FormattedMessage id='rooms.destroyed.explanation' defaultMessage='The owner left this room, so the room and all of its messages are gone.' />
            </p>
            <Link to='/rooms' className='button rooms-placeholder__button'>
              <FormattedMessage id='rooms.destroyed.back' defaultMessage='Back to group messages' />
            </Link>
          </div>

          <Helmet>
            <title>{intl.formatMessage(messages.destroyed)}</title>
            <meta name='robots' content='noindex' />
          </Helmet>
        </RoomsShell>
      );
    }

    const title = room.get('title');
    const isMember = room.get('member');
    const isOwner = room.get('owner');

    return (
      <RoomsShell pane='chat' activeId={id}>
        <div className='room-pane'>
          <header className='room-pane__header'>
            <Link to='/rooms' className='room-pane__back' title={intl.formatMessage(messages.back)} aria-label={intl.formatMessage(messages.back)}>
              <Icon id='arrow-left' icon={ArrowBackIcon} />
            </Link>

            <RoomAvatar room={room} size={40} />

            <div className='room-pane__title'>
              <h2>{title}</h2>
              <button
                type='button'
                className='room-pane__subtitle room-pane__subtitle--button'
                onClick={this.handleShowMembers}
                title={intl.formatMessage(messages.members)}
              >
                <FormattedMessage
                  id='rooms.members_count'
                  defaultMessage='{count, plural, one {# member} other {# members}}'
                  values={{ count: room.get('members_count') }}
                />
              </button>
            </div>

            <div className='room-pane__actions'>
              {isMember && (
                <button
                  type='button'
                  className='room-pane__action'
                  title={intl.formatMessage(messages.pins)}
                  aria-label={intl.formatMessage(messages.pins)}
                  onClick={this.handleShowPins}
                >
                  <Icon id='bullhorn' icon={CampaignIcon} />
                </button>
              )}
              {isMember && (
                <button
                  type='button'
                  className={`room-pane__action${room.get('push_muted') ? ' room-pane__action--muted' : ''}`}
                  title={intl.formatMessage(room.get('push_muted') ? messages.pushUnmute : messages.pushMute)}
                  aria-label={intl.formatMessage(room.get('push_muted') ? messages.pushUnmute : messages.pushMute)}
                  aria-pressed={!!room.get('push_muted')}
                  onClick={this.handleTogglePush}
                >
                  <Icon id={room.get('push_muted') ? 'bell-slash' : 'bell'} icon={room.get('push_muted') ? BellSlashIcon : BellIcon} />
                </button>
              )}
              {isOwner && (
                <button
                  type='button'
                  className='room-pane__action'
                  title={intl.formatMessage(messages.rename)}
                  aria-label={intl.formatMessage(messages.rename)}
                  onClick={this.handleRename}
                >
                  <Icon id='pencil' icon={EditIcon} />
                </button>
              )}
              {isOwner && (
                <Link to={`/rooms/${id}/members`} className='room-pane__action' title={intl.formatMessage(messages.manage)} aria-label={intl.formatMessage(messages.manage)}>
                  <Icon id='user-plus' icon={PersonAddIcon} />
                </Link>
              )}
              {isMember && (
                <button
                  type='button'
                  className='room-pane__action room-pane__action--danger'
                  title={intl.formatMessage(isOwner ? messages.destroy : messages.leave)}
                  aria-label={intl.formatMessage(isOwner ? messages.destroy : messages.leave)}
                  onClick={this.handleLeave}
                >
                  <Icon id='sign-out' icon={LogoutIcon} />
                </button>
              )}
            </div>
          </header>

          {isMember && <RoomPinsBanner roomId={id} onOpen={this.handleShowPins} />}

          <RoomChat roomId={id} onLoadMore={this.handleLoadMore} canPin={!!isMember} />

          {isMember && <RoomComposer roomId={id} />}
        </div>

        <Helmet>
          <title>{title}</title>
          <meta name='robots' content='noindex' />
        </Helmet>
      </RoomsShell>
    );
  }

}

export default withRouter(connect(mapStateToProps)(injectIntl(RoomTimeline)));
