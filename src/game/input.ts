/** Keyboard, touch and gamepad merged into one analog control frame. */
export interface Controls { steer: number; throttle: number; brake: number; hand: boolean; boost: boolean; lookBack: boolean }
export type Action = 'pause' | 'camera' | 'reset' | 'mute' | 'quality' | 'restart';
export const IDLE: Controls = { steer: 0, throttle: 0, brake: 0, hand: false, boost: false, lookBack: false };

export type Key = 'left' | 'right' | 'gas' | 'brake' | 'drift' | 'boost' | 'back';
const KEYMAP: Record<string, Key> = {
  ArrowUp: 'gas', KeyW: 'gas', ArrowDown: 'brake', KeyS: 'brake', ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right', Space: 'drift', ShiftLeft: 'boost', ShiftRight: 'boost', KeyN: 'boost', KeyB: 'back',
};
const ACTIONS: Record<string, Action> = { KeyP: 'pause', Escape: 'pause', KeyC: 'camera', KeyR: 'reset', KeyM: 'mute', KeyQ: 'quality', Backspace: 'restart' };

const keys: Partial<Record<Key, boolean>> = {};
export const touchKeys: Partial<Record<Key, boolean>> = {};

export function clearInput() {
  for (const k in keys) keys[k as Key] = false;
  for (const k in touchKeys) touchKeys[k as Key] = false;
}

export function setupInput(onAction: (a: Action) => void, isDriving: () => boolean) {
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const driving = isDriving();
    const k = KEYMAP[e.code];
    if (k && driving) {
      e.preventDefault();
      if (document.activeElement instanceof HTMLElement && document.activeElement.tagName === 'BUTTON') document.activeElement.blur();
      keys[k] = true;
      return;
    }
    if (e.repeat) return;
    const a = ACTIONS[e.code];
    if (a) { e.preventDefault(); onAction(a); }
  });
  window.addEventListener('keyup', (e) => {
    const k = KEYMAP[e.code];
    if (k) { keys[k] = false; if (e.code === 'Space' && isDriving()) e.preventDefault(); }
  });
  window.addEventListener('blur', clearInput);
}

/* ---------------- gamepad (standard mapping) ---------------- */
const pad = { steer: 0, throttle: 0, brake: 0, hand: false, boost: false, lookBack: false };
let prevButtons: boolean[] = [];
let navCooldown = 0;
let navHeld = false;
export let gamepadActive = false;

function focusStep(dir: number) {
  const root = document.querySelector('[data-menu]');
  if (!root) return;
  const items = Array.from(root.querySelectorAll<HTMLElement>('button:not([disabled]), input'));
  if (!items.length) return;
  const i = items.indexOf(document.activeElement as HTMLElement);
  items[(i + dir + items.length) % items.length].focus();
}

export function pollGamepad(dt: number, onAction: (a: Action) => void, driving: boolean) {
  Object.assign(pad, IDLE);
  const gp = navigator.getGamepads ? Array.from(navigator.getGamepads()).find((g) => g && g.connected) : null;
  gamepadActive = !!gp;
  if (!gp) { prevButtons = []; return; }
  const b = (i: number) => gp.buttons[i]?.pressed ?? false;
  const v = (i: number) => gp.buttons[i]?.value ?? 0;
  const edge = (i: number) => b(i) && !prevButtons[i];
  const ax = gp.axes[0] ?? 0;
  const dz = Math.abs(ax) < 0.12 ? 0 : (ax - Math.sign(ax) * 0.12) / 0.88;
  if (edge(9)) onAction('pause');
  if (driving) {
    pad.steer = Math.sign(dz) * Math.pow(Math.abs(dz), 1.4) + (b(15) ? 1 : 0) - (b(14) ? 1 : 0);
    pad.throttle = Math.max(v(7), b(0) ? 1 : 0);
    pad.brake = v(6);
    pad.hand = b(2) || b(1);
    pad.boost = b(5) || b(4);
    pad.lookBack = b(11);
    if (edge(8)) onAction('camera');
    if (edge(3)) onAction('reset');
  } else {
    navCooldown -= dt;
    const ay = gp.axes[1] ?? 0;
    const next = b(13) || b(15) || ay > 0.6 || ax > 0.6, prev = b(12) || b(14) || ay < -0.6 || ax < -0.6;
    if ((next || prev) && navCooldown <= 0) { focusStep(next ? 1 : -1); navCooldown = navHeld ? 0.2 : 0.5; navHeld = true; }
    if (!next && !prev) { navCooldown = 0; navHeld = false; }
    if (edge(0)) (document.activeElement as HTMLElement | null)?.click();
  }
  prevButtons = gp.buttons.map((x) => x.pressed);
}

export function rumble(strength: number, ms: number) {
  const gp = navigator.getGamepads ? Array.from(navigator.getGamepads()).find((g) => g && g.connected) : null;
  const act = (gp as unknown as { vibrationActuator?: { playEffect: (t: string, o: object) => Promise<unknown> } } | null)?.vibrationActuator;
  act?.playEffect('dual-rumble', { duration: ms, strongMagnitude: Math.min(1, strength), weakMagnitude: Math.min(1, strength * 0.6) }).catch(() => {});
}

export function readInput(autoGas: boolean): Controls {
  const on = (k: Key) => !!(keys[k] || touchKeys[k]);
  const touchDriving = autoGas && document.body.classList.contains('touch');
  const brake = Math.max(on('brake') ? 1 : 0, pad.brake);
  const boost = on('boost') || pad.boost;
  let throttle = Math.max(on('gas') ? 1 : 0, pad.throttle);
  if ((touchDriving || boost) && brake < 0.1) throttle = 1;
  const digital = (on('right') ? 1 : 0) - (on('left') ? 1 : 0);
  return {
    steer: digital !== 0 ? digital : Math.max(-1, Math.min(1, pad.steer)),
    throttle, brake, hand: on('drift') || pad.hand, boost, lookBack: on('back') || pad.lookBack,
  };
}
