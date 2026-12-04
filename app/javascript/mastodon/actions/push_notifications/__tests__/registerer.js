// momodo: one browser push subscription shared by every account of the
// browser (account ring). Opening the web app as another account must attach
// that account to the existing subscription, not replace it — a new
// subscription gets a new endpoint and silences the other accounts.

import { fromJS } from 'immutable';

const SERVER_KEY =
  'BB37UCyc8LLX4PNQSe-04vSFvpUWGrENubUaslVFM_l5TxcGVMY0C3RXPeUJAQHKYlcOM2P4vTYmkoo0VZGZTM4';
const OTHER_KEY =
  'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';

const post = vi.fn();

vi.mock('../../../api', () => ({ default: () => ({ post }) }));
vi.mock('../../../initial_state', () => ({ me: '1' }));
vi.mock('../../../settings', () => ({
  pushNotificationsSetting: { get: () => null, set: vi.fn(), remove: vi.fn() },
}));

const keyBytes = (key) => {
  const base64 = (key + '='.repeat((4 - (key.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)).buffer;
};

class FakePushSubscription {
  constructor(endpoint, key) {
    this.endpoint = endpoint;
    this.options = { applicationServerKey: keyBytes(key) };
    this.unsubscribe = vi.fn(() => Promise.resolve(true));
  }

  getKey() {
    return null;
  }

  toJSON() {
    return { endpoint: this.endpoint, keys: { p256dh: 'p', auth: 'a' } };
  }
}

let currentRegistration = null;

const setup = (subscription) => {
  const registration = {
    pushManager: {
      getSubscription: vi.fn(() => Promise.resolve(subscription)),
      subscribe: vi.fn(() =>
        Promise.resolve(new FakePushSubscription('https://push.example/new', SERVER_KEY)),
      ),
    },
  };

  currentRegistration = registration;

  return registration;
};

const state = (endpoint) =>
  fromJS({ push_notifications: { subscription: endpoint ? { endpoint } : null } });

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('push notification registerer (account ring)', () => {
  let register;

  beforeAll(async () => {
    // must exist before the module is imported: it checks for support once
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      get: () => ({ ready: Promise.resolve(currentRegistration) }),
    });
    globalThis.PushSubscription = FakePushSubscription;
    window.PushManager = function PushManager() {};
    document.head.insertAdjacentHTML(
      'beforeend',
      `<meta name="applicationServerKey" content="${SERVER_KEY}">`,
    );

    ({ register } = await import('../registerer'));
  });

  beforeEach(() => {
    post.mockReset();
    post.mockResolvedValue({
      data: { id: '9', endpoint: 'https://push.example/1', alerts: {} },
    });
  });

  test('attaches a new account of the browser to the existing subscription', async () => {
    const subscription = new FakePushSubscription('https://push.example/1', SERVER_KEY);
    const registration = setup(subscription);
    const dispatch = vi.fn();

    register()(dispatch, () => state(null));
    await settle();

    expect(post).toHaveBeenCalledWith('/api/web/push_subscriptions', {
      subscription: { ...subscription.toJSON(), standard: true },
    });
    expect(subscription.unsubscribe).not.toHaveBeenCalled();
    expect(registration.pushManager.subscribe).not.toHaveBeenCalled();
  });

  test('leaves an account that is already attached alone', async () => {
    const subscription = new FakePushSubscription('https://push.example/1', SERVER_KEY);
    setup(subscription);

    register()(vi.fn(), () => state('https://push.example/1'));
    await settle();

    expect(post).not.toHaveBeenCalled();
    expect(subscription.unsubscribe).not.toHaveBeenCalled();
  });

  test('still replaces a subscription made with another server key', async () => {
    const subscription = new FakePushSubscription('https://push.example/1', OTHER_KEY);
    const registration = setup(subscription);

    register()(vi.fn(), () => state('https://push.example/1'));
    await settle();

    expect(subscription.unsubscribe).toHaveBeenCalled();
    expect(registration.pushManager.subscribe).toHaveBeenCalled();
    expect(post).toHaveBeenCalledWith(
      '/api/web/push_subscriptions',
      expect.objectContaining({
        subscription: expect.objectContaining({ endpoint: 'https://push.example/new' }),
      }),
    );
  });
});
