// momodo: a push notification opens the web app with `?as=<account id>` (see
// withAccount in service_worker/web_push_notifications.js). Before the app
// renders, switch to that account if this browser is logged into it, so a
// group message or a mention opens as the account it was sent to.
//
// Returns true when the page is about to reload as the other account.

import { accountRing, me } from 'mastodon/initial_state';

const csrfToken = () =>
  document
    .querySelector<HTMLMetaElement>('meta[name="csrf-token"]')
    ?.getAttribute('content') ?? '';

export async function switchAccountFromUrl(): Promise<boolean> {
  const url = new URL(window.location.href);
  const wanted = url.searchParams.get('as');

  if (!wanted) return false;

  url.searchParams.delete('as');
  const cleanUrl = `${url.pathname}${url.search}${url.hash}`;

  if (me && wanted !== me && accountRing.some((entry) => entry.id === wanted)) {
    try {
      const response = await fetch(
        `/auth/accounts/switch?id=${encodeURIComponent(wanted)}`,
        {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'X-CSRF-Token': csrfToken(),
            'X-Requested-With': 'XMLHttpRequest',
          },
        },
      );

      if (response.ok) {
        window.location.replace(cleanUrl);
        return true;
      }
    } catch (error) {
      console.warn(
        'Could not switch to the account of the notification',
        error,
      );
    }
  }

  window.history.replaceState(window.history.state, '', cleanUrl);
  return false;
}
