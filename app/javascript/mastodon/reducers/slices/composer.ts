import { createSlice, isAction } from '@reduxjs/toolkit';
import type { PayloadAction } from '@reduxjs/toolkit';
import { isList } from 'immutable';

import { length } from 'stringz';

import {
  changeCompose,
  clearComposeSuggestions,
  COMPOSE_DIRECT,
  COMPOSE_FOCUS,
  COMPOSE_MENTION,
  COMPOSE_REPLY,
  COMPOSE_RESET,
  COMPOSE_SET_STATUS,
  COMPOSE_SUBMIT_SUCCESS,
  COMPOSE_UPLOAD_REQUEST,
  directCompose,
  resetCompose,
  submitCompose,
} from '@/mastodon/actions/compose';
import {
  changeComposeVisibility,
  PRIVATE_QUOTE_MODAL_ID,
  replyComposeById,
} from '@/mastodon/actions/compose_typed';
import { openModal } from '@/mastodon/actions/modal';
import { REDRAFT } from '@/mastodon/actions/statuses';
import type {
  ApiStatusJSON,
  StatusVisibility,
} from '@/mastodon/api_types/statuses';
import { countableText } from '@/mastodon/features/compose/util/counter';
import { momodoMaxChars } from '@/mastodon/features/compose/util/momodo_max_chars';
import {
  createAppSelector,
  createAppThunk,
} from '@/mastodon/store/typed_functions';

export const COMPOSER_TEXTAREA_ID = 'composer-text';
export function getComposerTextarea() {
  const textarea = document.getElementById(COMPOSER_TEXTAREA_ID);
  if (textarea instanceof HTMLTextAreaElement) {
    return textarea;
  }
  return null;
}
export interface ComposerTextareaSelection {
  start: number;
  end: number;
}

interface PendingFocus {
  selection: ComposerTextareaSelection | null;
}

type DisplayState = 'hidden' | 'showing' | 'minimized';

export type ComposeType = 'post' | 'message' | 'reply' | 'replyPrivate';

export type ComposerPublishError = 'empty' | 'too-long';

interface ComposerState {
  displayState: DisplayState;
  pendingFocus: PendingFocus | null;
  publishErrors: ComposerPublishError[];
  initialText: string;
  momodoSide: boolean; // momodo: right-column composer on screen
  momodoCwOpen: boolean; // momodo: content warning field opened by its button
}

const initialState: ComposerState = {
  displayState: 'hidden',
  pendingFocus: null,
  publishErrors: [],
  initialText: '',
  momodoSide: false,
  momodoCwOpen: false,
};

const composerSlice = createSlice({
  name: 'composer',
  initialState,
  reducers: {
    // momodo: 4.x-style content warning — the field shows only after its
    // toolbar button is pressed (or when the draft already has a warning).
    momodoSetCwOpen(state, action: PayloadAction<boolean>) {
      state.momodoCwOpen = action.payload;
    },
    showComposer(state) {
      state.displayState = 'showing';
    },
    minimizeComposerToggle(state) {
      state.displayState =
        state.displayState === 'showing' ? 'minimized' : 'showing';
    },
    minimizeComposer(state) {
      state.displayState = 'minimized';
    },
    hideComposer(state) {
      state.displayState = 'hidden';
    },
    // momodo: features/compose/momodo_side_composer.tsx
    momodoSetSide(state, action: PayloadAction<boolean>) {
      state.momodoSide = action.payload;
    },
    requestFocus(
      state,
      action: PayloadAction<ComposerTextareaSelection | undefined>,
    ) {
      state.pendingFocus = { selection: action.payload ?? null };
    },
    clearPendingFocus(state) {
      state.pendingFocus = null;
    },
    addError(state, action: PayloadAction<ComposerPublishError>) {
      if (!state.publishErrors.includes(action.payload)) {
        state.publishErrors.push(action.payload);
      }
      state.pendingFocus = { selection: null };
    },
    clearErrors(
      state,
      action: PayloadAction<ComposerPublishError[] | undefined>,
    ) {
      const errorsToClear = action.payload;
      if (errorsToClear) {
        state.publishErrors = state.publishErrors.filter(
          (existingError) => !errorsToClear.includes(existingError),
        );
      } else {
        state.publishErrors = [];
      }
    },
    setInitialText(
      state,
      action: PayloadAction<
        { text: string } & Partial<ComposerTextareaSelection>
      >,
    ) {
      const { text, start = text.length, end = text.length } = action.payload;
      state.initialText = text;
      state.pendingFocus = { selection: { start, end } };
    },
    reset(state) {
      state.pendingFocus = null;
      state.publishErrors = [];
      state.initialText = '';
    },
  },
  extraReducers(builder) {
    builder.addMatcher(
      (action) =>
        isAction(action) &&
        [
          COMPOSE_REPLY,
          COMPOSE_FOCUS,
          COMPOSE_MENTION,
          COMPOSE_DIRECT,
          COMPOSE_SET_STATUS,
          COMPOSE_UPLOAD_REQUEST,
          REDRAFT,
        ].includes(action.type),
      (state) => {
        // momodo: with the right-column composer on screen, replies, edits
        // and mentions are written there instead of in the popup.
        if (state.momodoSide && state.displayState === 'hidden') {
          state.pendingFocus ??= { selection: null };
          return;
        }
        state.displayState = 'showing';
      },
    );
    // momodo: a posted or cleared draft closes the content warning field again
    builder.addMatcher(
      (action) =>
        isAction(action) &&
        [COMPOSE_SUBMIT_SUCCESS, COMPOSE_RESET].includes(action.type),
      (state) => {
        state.momodoCwOpen = false;
      },
    );
  },
});

export const composer = composerSlice.reducer;

export const {
  momodoSetSide: momodoSetSideComposer,
  momodoSetCwOpen: momodoSetComposerCwOpen,
  minimizeComposer,
  requestFocus: requestComposerFocus,
  clearPendingFocus: clearComposerFocusRequest,
  clearErrors: clearComposerErrors,
} = composerSlice.actions;

export const initializeComposer = createAppThunk(
  (
    arg:
      | { noSelect?: boolean; selectAfterFirstSpace?: boolean }
      | undefined = {},
    { getState, dispatch },
  ) => {
    const text = getState().compose.get('text', '') as string;

    let start = text.length;
    let end = text.length;
    if (arg.noSelect) {
      start = 0;
      end = 0;
    }
    if (arg.selectAfterFirstSpace) {
      start = text.search(/\s/) + 1;
    }

    dispatch(composerSlice.actions.setInitialText({ text, start, end }));
  },
);

export const minimizeComposerToggle = createAppThunk(
  (_arg, { dispatch, getState }) => {
    dispatch(composerSlice.actions.minimizeComposerToggle());

    const displayState = getState().composer.displayState;
    if (displayState !== 'showing') {
      dispatch(clearComposeSuggestions());
    }
  },
);

export const selectComposerIsChanged = createAppSelector(
  [
    (state) => state.compose.get('text') as string,
    (state) => state.compose.get('spoiler_text') as string,
    (state) => !!state.compose.get('poll'),
    (state) => !!state.compose.get('quoted_status_id'),
    (state) =>
      state.compose.get(
        'media_attachments',
      ) as unknown as Immutable.List<unknown>,
    (state) => Number(state.compose.get('pending_media_attachments')),
    (state) => state.composer.initialText,
  ],
  (
    text,
    spoilerText,
    hasPoll,
    hasQuote,
    attachments,
    pendingAttachmentsNum,
    initialText,
  ) =>
    text !== initialText ||
    spoilerText.trim().length > 0 ||
    hasPoll ||
    hasQuote ||
    attachments.size > 0 ||
    pendingAttachmentsNum > 0,
);

interface ComposeNewPost {
  type?: 'post';
}
interface ComposeNewReply {
  type: 'reply';
  toStatusId: string;
}
interface ComposeNewMessage {
  type: 'message';
  toAccountId?: string;
}
type ComposeNewPayload = (
  | ComposeNewPost
  | ComposeNewReply
  | ComposeNewMessage
) & { force?: boolean };

export const openNewComposer = createAppThunk(
  (payload: ComposeNewPayload | undefined = {}, { dispatch, getState }) => {
    // momodo: a draft can exist while the popup is hidden when it was typed
    // in the home timeline box (features/compose/inline_composer.tsx).
    const wasHidden = getState().composer.displayState === 'hidden';

    // Always show the composer if it is closed or minimized.
    // momodo: unless the right-column composer takes it (momodo_side_composer.tsx).
    // The "새 게시물" buttons (type 'post') still open the popup, as in 5.0;
    // the n hotkey, messages and loaded drafts go to the right column.
    if (
      !(wasHidden && getState().composer.momodoSide && payload.type !== 'post')
    ) {
      dispatch(composerSlice.actions.showComposer());
    }

    const isChanged = selectComposerIsChanged(getState());
    // momodo: a plain "new post" then just moves that draft into the popup.
    if (
      !payload.force &&
      isChanged &&
      wasHidden &&
      (payload.type ?? 'post') === 'post'
    ) {
      dispatch(requestComposerFocus());
      return;
    }
    if (!payload.force && isChanged) {
      dispatch(
        openModal({
          modalType: 'COMPOSER_DRAFT_DELETE',
          modalProps: {
            openNew: true,
          },
        }),
      );
      return;
    }

    // Reset but don't hide.
    dispatch(composerSlice.actions.reset());
    dispatch(resetCompose());
    dispatch(clearComposeSuggestions());

    if (payload.type === 'message') {
      const account =
        !!payload.toAccountId && getState().accounts.get(payload.toAccountId);
      if (account) {
        dispatch(directCompose(account));
      } else {
        dispatch(changeComposeVisibility('direct'));
        dispatch(requestComposerFocus());
      }
    } else if (payload.type === 'reply') {
      dispatch(replyComposeById({ statusId: payload.toStatusId }));
    } else {
      dispatch(requestComposerFocus());
    }
  },
);

export const resetComposer = createAppThunk((_arg, { dispatch }) => {
  dispatch(composerSlice.actions.reset());
  dispatch(composerSlice.actions.hideComposer());
  dispatch(resetCompose());
  dispatch(clearComposeSuggestions());
});

export const closeComposer = createAppThunk((_arg, { getState, dispatch }) => {
  const isChanged = selectComposerIsChanged(getState());

  if (isChanged) {
    dispatch(
      openModal({
        modalType: 'COMPOSER_DRAFT_DELETE',
        modalProps: {},
      }),
    );
  } else {
    dispatch(resetComposer());
  }
});

/**
 * Closes the composer if it's empty, otherwise minimises it
 */
export const closeOrMinimizeComposer = createAppThunk(
  (_arg, { getState, dispatch }) => {
    // momodo: Escape typed in the home timeline box must not minimise a
    // popup that is not open (features/compose/inline_composer.tsx).
    if (getState().composer.displayState === 'hidden') {
      return;
    }

    const isChanged = selectComposerIsChanged(getState());

    if (isChanged) {
      dispatch(minimizeComposer());
    } else {
      dispatch(closeComposer());
    }
  },
);

export const selectIsMinimized = createAppSelector(
  [(state) => state.composer.displayState],
  (displayState) => displayState === 'minimized',
);

export const submitComposer = createAppThunk(
  (
    arg: undefined | { redirectOnSuccess?: boolean; force?: boolean } = {},
    { getState, dispatch },
  ) => {
    const textareaValue = getComposerTextarea()?.value;
    if (
      textareaValue &&
      (getState().compose.get('text') as string) !== textareaValue
    ) {
      dispatch(changeCompose(textareaValue));
    }

    const { compose, meta, statuses, server, settings, composer } = getState();

    const text =
      (compose.get('text') as string) + (compose.get('spoiler_text') as string);

    const attachments = compose.get('media_attachments');
    if (!text.trim() && isList(attachments) && attachments.isEmpty()) {
      dispatch(composerSlice.actions.addError('empty'));
    }

    // momodo: editing an older post allows its original length
    const maxChars = momodoMaxChars(
      server.server.item?.configuration.statuses.max_characters,
      compose.get('id'),
      compose.get('momodo_edit_chars'),
    );
    const textLength = length(countableText(text));
    if (textLength > maxChars) {
      dispatch(composerSlice.actions.addError('too-long'));
    }

    // We need to get a fresh state to detect the dispatched errors.
    const {
      composer: { publishErrors },
    } = getState();
    if (publishErrors.length > 0) {
      return;
    }

    const privacy = compose.get('privacy') as StatusVisibility;
    const missingAltText = (
      compose.get('media_attachments') as unknown as Immutable.List<
        Immutable.Map<string, string>
      >
    ).some(
      (media) =>
        ['image', 'gifv'].includes(media.get('type') ?? '') &&
        (media.get('description') ?? '').length === 0,
    );
    const me = meta.get('me') as string | null;
    const quotedStatusId = compose.get('quoted_status_id') as string | null;
    const quoteToPrivate =
      !!quotedStatusId &&
      privacy === 'private' &&
      statuses.getIn([quotedStatusId, 'account']) !== me &&
      !settings.getIn(['dismissed_banners', PRIVATE_QUOTE_MODAL_ID]);

    const { force, redirectOnSuccess } = arg;
    // momodo: with the pin on, an ordinary new post or reply leaves the
    // composer open and empty for the next one. Edits still close, and so do
    // direct messages: the fresh composer would fall back to the default
    // visibility, and the next message could go out as a public post.
    const keepOpen =
      composer.displayState === 'showing' &&
      !!settings.getIn(['composer', 'keepOpenAfterPost']) &&
      !compose.get('id') &&
      privacy !== 'direct' &&
      !redirectOnSuccess;

    if (
      !!meta.get('missing_alt_text_modal') &&
      missingAltText &&
      privacy !== 'direct' &&
      !force
    ) {
      dispatch(
        openModal({
          modalType: 'CONFIRM_MISSING_ALT_TEXT',
          modalProps: {},
        }),
      );
    } else if (quoteToPrivate && !force) {
      dispatch(
        openModal({
          modalType: 'CONFIRM_PRIVATE_QUOTE_NOTIFY',
          modalProps: {},
        }),
      );
    } else {
      dispatch(
        submitCompose((status: ApiStatusJSON) => {
          if (redirectOnSuccess) {
            window.location.assign(status.url);
          }

          if (keepOpen) {
            dispatch(openNewComposer({ force: true }));
          } else {
            dispatch(resetComposer());
          }
        }),
      );
    }
  },
);
