// momodo: admin-adjustable maximum post length (app/lib/momodo_status_length.rb).
//
// The server limit comes from /api/v2/instance as before. When editing an
// existing post, the limit is the larger of that and the post's own length
// before the edit, so a post written under a higher limit can still be edited
// after an admin lowers it. Same rule as MomodoStatusLength.max_chars_for.
import { length } from 'stringz';

import { countableText } from './counter';

const DEFAULT_MAX_CHARS = 500;

/** Length of a post as loaded into the composer for editing. */
export function momodoEditChars(text: string, spoilerText: string): number {
  return length(countableText(text)) + length(spoilerText);
}

export function momodoMaxChars(
  serverMax: number | undefined,
  editingId: unknown,
  editChars: unknown,
): number {
  const base = serverMax ?? DEFAULT_MAX_CHARS;

  if (!editingId || typeof editChars !== 'number') {
    return base;
  }

  return Math.max(base, editChars);
}
