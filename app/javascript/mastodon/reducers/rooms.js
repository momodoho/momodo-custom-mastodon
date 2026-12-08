import { Map as ImmutableMap, fromJS } from 'immutable';

import {
  ROOMS_FETCH_SUCCESS,
  ROOM_FETCH_SUCCESS,
  ROOM_FETCH_FAIL,
  ROOM_DESTROYED,
  ROOM_LAST_STATUS,
} from '../actions/rooms';

const initialState = ImmutableMap();

const normalizeRoom = (state, room) => state.set(room.id, fromJS(room));

const normalizeRooms = (state, rooms) => {
  rooms.forEach((room) => {
    state = normalizeRoom(state, room);
  });

  return state;
};

export default function rooms(state = initialState, action) {
  switch (action.type) {
  case ROOMS_FETCH_SUCCESS:
    return normalizeRooms(state, action.rooms);
  case ROOM_FETCH_SUCCESS:
    return normalizeRoom(state, action.room);
  case ROOM_FETCH_FAIL:
    return state.set(action.id, false);
  // Kept as a tombstone rather than removed, so a member who has the room open
  // can be told it was blown up instead of staring at a stale timeline.
  case ROOM_DESTROYED:
    return state.set(action.id, ImmutableMap({ id: action.id, deleted: true }));
  // momodo: a new message heard over my own stream (room list stays live)
  case ROOM_LAST_STATUS:
    return state.get(action.id) && !state.getIn([action.id, 'deleted'])
      ? state.setIn([action.id, 'last_status_id'], action.statusId)
      : state;
  default:
    return state;
  }
}
