// momodo: 웹앱 settings page (app/views/settings/web_app/show.html.haml).
//
// Install help for the visitor's platform, and push notifications for this
// device. The browser holds one push subscription; the server attaches it to
// every account of the browser that is ticked (Settings::WebAppController).

import ready from '../mastodon/ready';

interface AccountState {
  id: string;
  subscribed: boolean;
}

interface PushState {
  accounts: AccountState[];
  alerts: Record<string, boolean> | null;
}

interface Messages {
  status_on: string;
  status_off: string;
  saved: string;
  test_sent: string;
  test_failed: string;
  error: string;
  denied: string;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

const $ = (id: string) => document.getElementById(id);

const $button = (id: string) =>
  document.getElementById(id) as HTMLButtonElement | null;

const show = (el: HTMLElement | null, visible = true) => {
  el?.classList.toggle('hidden', !visible);
};

const isIOS = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

const isAndroid = () => /Android/i.test(navigator.userAgent);

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

const csrfToken = () =>
  document
    .querySelector<HTMLMetaElement>('meta[name="csrf-token"]')
    ?.getAttribute('content') ?? '';

const request = async (method: string, url: string, body: unknown) => {
  const response = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-CSRF-Token': csrfToken(),
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) throw new Error(`HTTP ${response.status}`);

  return (await response.json()) as unknown;
};

// 5.0 dropped utils/base64, so the base64url key is decoded here.
const urlBase64ToUint8Array = (base64String: string) => {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const raw = window.atob(
    (base64String + padding).replace(/-/g, '+').replace(/_/g, '/'),
  );
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
};

const sameKey = (subscription: PushSubscription, serverKey: string) => {
  const key = subscription.options.applicationServerKey;
  if (!key) return false;

  return (
    new Uint8Array(key).toString() ===
    urlBase64ToUint8Array(serverKey).toString()
  );
};

// The web UI registers the service worker when it loads; register it here too
// in case this browser has never opened it (same script and scope as main.tsx
// uses in production).
const serviceWorker = async () => {
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) return existing;

  await navigator.serviceWorker.register('/sw.js', {
    scope: '/',
    type: 'module',
  });

  return navigator.serviceWorker.ready;
};

const setupInstall = () => {
  const platform = isIOS() ? 'ios' : isAndroid() ? 'android' : 'desktop';

  document
    .querySelectorAll<HTMLDetailsElement>('.momodo-web-app__platform')
    .forEach((details) => {
      if (details.dataset.platform === platform) {
        details.open = true;
        details.parentElement?.insertBefore(
          details,
          details.parentElement.querySelector('.momodo-web-app__platform'),
        );
      }
    });

  if (isStandalone()) show($('momodo-web-app-installed'));

  const button = $button('momodo-web-app-install');
  let deferred: BeforeInstallPromptEvent | null = null;

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    show(button);
  });

  window.addEventListener('appinstalled', () => {
    show(button, false);
    show($('momodo-web-app-installed'));
  });

  button?.addEventListener('click', () => {
    if (!deferred) return;
    void deferred.prompt();
    deferred = null;
    show(button, false);
  });
};

const setupPush = (root: HTMLElement) => {
  const serverKey = root.dataset.serverKey ?? '';
  const messages = JSON.parse(root.dataset.messages ?? '{}') as Messages;
  const stateUrl = root.dataset.stateUrl ?? '';
  const updateUrl = root.dataset.updateUrl ?? '';
  const testUrl = root.dataset.testUrl ?? '';

  const panel = $('momodo-web-app-push');
  const options = $('momodo-web-app-options');
  const status = $('momodo-web-app-status');
  const message = $('momodo-web-app-message');
  const enableButton = $button('momodo-web-app-enable');
  const disableButton = $button('momodo-web-app-disable');
  const saveButton = $button('momodo-web-app-save');
  const testButton = $button('momodo-web-app-test');
  const deniedPanel = $('momodo-web-app-denied');
  const recheckButton = $button('momodo-web-app-recheck');

  const supported =
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  if (!supported) {
    show(
      $(
        isIOS() && !isStandalone()
          ? 'momodo-web-app-ios-install'
          : 'momodo-web-app-unsupported',
      ),
    );
    return;
  }

  if (!serverKey) return;

  show(panel);

  const accountBoxes = () =>
    Array.from(
      root.querySelectorAll<HTMLInputElement>('input[name="account_ids[]"]'),
    );
  const alertBoxes = () =>
    Array.from(root.querySelectorAll<HTMLInputElement>('input[name="alerts"]'));

  const say = (text: string) => {
    if (message) message.textContent = text;
  };

  const busy = (on: boolean) => {
    [enableButton, disableButton, saveButton, testButton].forEach((b) => {
      if (b) b.disabled = on;
    });
  };

  const render = (state: PushState | null) => {
    const on = !!state && state.accounts.some((a) => a.subscribed);
    const attached = !!state && state.alerts !== null;

    if (status)
      status.textContent = on ? messages.status_on : messages.status_off;
    show(enableButton, !attached);
    show(disableButton, attached);
    show(options, attached);

    if (!state || !attached) return;

    const subscribed = new Set(
      state.accounts.filter((a) => a.subscribed).map((a) => a.id),
    );
    accountBoxes().forEach((box) => {
      box.checked = subscribed.has(box.value);
    });
    alertBoxes().forEach((box) => {
      box.checked = state.alerts?.[box.value] === true;
    });
  };

  const formBody = (subscription: PushSubscription) => ({
    subscription: subscription.toJSON(),
    account_ids: accountBoxes()
      .filter((b) => b.checked)
      .map((b) => b.value),
    alerts: Object.fromEntries(alertBoxes().map((b) => [b.value, b.checked])),
  });

  const currentSubscription = async () => {
    const registration = await serviceWorker();
    const subscription = await registration.pushManager.getSubscription();

    return { registration, subscription };
  };

  // A blocked permission can't be reset from the page (only the browser or
  // phone settings can), so show this device's steps for it. refresh() runs
  // again when the permission changes or the page comes back into view, so the
  // on button returns by itself once it is allowed.
  const showDenied = () => {
    const platform = isIOS()
      ? 'ios'
      : isAndroid()
        ? isStandalone()
          ? 'android_app'
          : 'android'
        : 'desktop';

    deniedPanel
      ?.querySelectorAll<HTMLElement>('.momodo-web-app__denied-steps')
      .forEach((steps) => {
        show(steps, steps.dataset.platform === platform);
      });
    show(deniedPanel);
    show(enableButton, false);
    show(disableButton, false);
    show(options, false);
    if (status) status.textContent = messages.status_off;
  };

  const refresh = async () => {
    if (Notification.permission === 'denied') {
      showDenied();
      return;
    }

    show(deniedPanel, false);

    const { subscription } = await currentSubscription();

    if (!subscription || !sameKey(subscription, serverKey)) {
      render(null);
      return;
    }

    render(
      (await request('POST', stateUrl, {
        endpoint: subscription.endpoint,
      })) as PushState,
    );
  };

  enableButton?.addEventListener('click', () => {
    busy(true);
    say('');

    void (async () => {
      try {
        const permission = await Notification.requestPermission();

        if (permission === 'denied') {
          showDenied();
          return;
        }

        // Closed the prompt without choosing: asking again works later.
        if (permission !== 'granted') return;

        const { registration, subscription: old } = await currentSubscription();
        let subscription = old;

        if (subscription && !sameKey(subscription, serverKey)) {
          await subscription.unsubscribe();
          subscription = null;
        }

        subscription ??= await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: new Uint8Array(
            urlBase64ToUint8Array(serverKey),
          ),
        });

        // First time on: every account and every type, then let them untick.
        accountBoxes().forEach((b) => (b.checked = true));
        alertBoxes().forEach((b) => (b.checked = true));

        render(
          (await request(
            'PUT',
            updateUrl,
            formBody(subscription),
          )) as PushState,
        );
        say(messages.saved);
      } catch (error) {
        console.error(error);
        say(messages.error);
      } finally {
        busy(false);
      }
    })();
  });

  saveButton?.addEventListener('click', () => {
    busy(true);

    void (async () => {
      try {
        const { subscription } = await currentSubscription();
        if (!subscription) {
          render(null);
          return;
        }

        render(
          (await request(
            'PUT',
            updateUrl,
            formBody(subscription),
          )) as PushState,
        );
        say(messages.saved);
      } catch (error) {
        console.error(error);
        say(messages.error);
      } finally {
        busy(false);
      }
    })();
  });

  disableButton?.addEventListener('click', () => {
    busy(true);

    void (async () => {
      try {
        const { subscription } = await currentSubscription();

        if (subscription) {
          await request('DELETE', updateUrl, {
            endpoint: subscription.endpoint,
          });
          await subscription.unsubscribe();
        }

        render(null);
        say('');
      } catch (error) {
        console.error(error);
        say(messages.error);
      } finally {
        busy(false);
      }
    })();
  });

  testButton?.addEventListener('click', () => {
    busy(true);

    void (async () => {
      try {
        const { subscription } = await currentSubscription();
        if (!subscription) return;

        const result = (await request('POST', testUrl, {
          endpoint: subscription.endpoint,
        })) as { sent: number; total?: number };

        say(
          result.sent > 0
            ? messages.test_sent
                .replace('{sent}', String(result.sent))
                .replace('{total}', String(result.total ?? result.sent))
            : messages.test_failed,
        );
      } catch (error) {
        console.error(error);
        say(messages.test_failed);
      } finally {
        busy(false);
      }
    })();
  });

  const recheck = () => {
    refresh().catch((error: unknown) => {
      console.error(error);
      render(null);
    });
  };

  recheckButton?.addEventListener('click', () => {
    say('');
    recheck();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') recheck();
  });

  // Older Safari has no Permissions API; the visibility check covers it.
  if ('permissions' in navigator) {
    navigator.permissions
      .query({ name: 'notifications' })
      .then((permission) => {
        permission.addEventListener('change', recheck);
        return undefined;
      })
      .catch(() => undefined);
  }

  recheck();
};

ready(() => {
  const root = document.getElementById('momodo-web-app');
  if (!root) return;

  setupInstall();
  setupPush(root);
}).catch((error: unknown) => {
  console.error(error);
});
