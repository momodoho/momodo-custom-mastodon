// momodo: "화면 이벤트" overlay. The server sends `screen_event` on the user
// stream (see ScreenEventWorker); the image shows over a lightly dimmed screen
// and goes away on click, Escape or after 30 seconds.

const DURATION = 30_000;
const FADE = 250;

let current: { el: HTMLElement; timer: number; onKey: (e: KeyboardEvent) => void } | null = null;

function close() {
  if (!current) return;

  const { el, timer, onKey } = current;
  current = null;
  window.clearTimeout(timer);
  document.removeEventListener('keydown', onKey);
  el.style.opacity = '0';
  window.setTimeout(() => { el.remove(); }, FADE);
}

export function showScreenEvent(payload: { url?: string }) {
  const url = payload.url;
  if (!url) return;

  const img = new Image();

  img.onload = () => {
    close();

    const el = document.createElement('div');
    el.className = 'momodo-screen-event';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Screen event');
    el.style.cssText = [
      'position:fixed', 'inset:0', 'z-index:2147483000',
      'display:flex', 'align-items:center', 'justify-content:center',
      'background:rgba(0,0,0,.2)', 'cursor:pointer',
      'opacity:0', `transition:opacity ${FADE}ms ease`,
    ].join(';');

    img.alt = '';
    img.draggable = false;
    img.style.cssText = 'display:block;max-width:90vw;max-height:85vh;object-fit:contain;user-select:none;pointer-events:none';
    el.appendChild(img);

    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    el.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    document.body.appendChild(el);

    current = { el, onKey, timer: window.setTimeout(close, DURATION) };
    window.requestAnimationFrame(() => { el.style.opacity = '1'; });
  };

  img.src = url;
}
