/* ============================================================================
   Session — boot, lock, sleep, restart

   The boot sequence is short on purpose: a splash you cannot skip is a splash
   that gets annoying by the third visit, so it runs once per session, can be
   clicked through, and is skipped entirely on a return visit within the hour.
   ========================================================================== */

import { h, fill, on, sleep } from '../core/dom.js';
import { bus } from '../core/bus.js';
import { prefs, vault, isWin } from '../core/store.js';
import { glyph, avatar } from '../core/icons.js';
import { play, unlock as unlockAudio } from '../core/sound.js';
import { wallpaperThumb } from './wallpaper.js';

let host = null;
let phase = 'boot';

const BOOT_STEPS = [
  'Starting kernel services',
  'Mounting local volumes',
  'Loading window server',
  'Preparing workspace',
];

export const currentPhase = () => phase;

/* ---------------------------------------------------------------------------
   Boot
   -------------------------------------------------------------------------*/
export async function runBoot() {
  phase = 'boot';
  const recent = Date.now() - (vault.get('last-session', 0) || 0) < 3600_000;
  if (!prefs.get('bootAnimation') || recent) return finishBoot({ quick: true });

  const barFill = h('i');
  const status = h('div.status', isWin() ? 'Starting…' : BOOT_STEPS[0]);
  const mark = h('div.mark', { style: { color: '#f2f2f5' } }, glyph('omega', 88, { weight: 1.6 }));

  const screen = h('div.boot', { onclick: () => finishBoot({ quick: true }) },
    mark,
    // A ring of dots rather than a bar: Windows does not tell you how far
    // through it is, it just tells you it is working.
    isWin()
      ? h('div.boot-spinner', h('i'), h('i'), h('i'), h('i'), h('i'), h('i'))
      : h('div.bar', barFill),
    status,
  );
  fill(host, screen);
  host.classList.remove('hidden');

  let progress = 0;
  for (let i = 0; i < BOOT_STEPS.length; i++) {
    if (!isWin()) status.textContent = BOOT_STEPS[i];
    const target = ((i + 1) / BOOT_STEPS.length) * 100;
    while (progress < target) {
      progress = Math.min(target, progress + 4 + Math.random() * 8);
      barFill.style.width = progress + '%';
      await sleep(38);
      if (phase !== 'boot') return;
    }
  }
  await sleep(180);
  if (phase === 'boot') finishBoot({});
}

function finishBoot() {
  vault.set('last-session', Date.now());
  if (prefs.get('passcode')) showLock({ firstRun: true });
  else enterDesktop({ chime: true });
}

/* ---------------------------------------------------------------------------
   Lock screen
   -------------------------------------------------------------------------*/
export function showLock({ firstRun = false } = {}) {
  phase = 'lock';
  bus.emit('session', { phase });

  const clock = h('div.lk-clock');
  const date = h('div.lk-date');
  const hint = h('div.lk-hint', prefs.get('passcode') ? 'Enter your passcode' : 'Press return to unlock');

  const input = h('input', {
    type: 'password',
    placeholder: 'Passcode',
    'aria-label': 'Passcode',
    autocomplete: 'current-password',
  });
  const field = h('div.lk-field', input, h('span.lk-go', {
    onclick: () => attempt(),
  }, glyph('arrowR', 15)));

  const tick = () => {
    const now = new Date();
    clock.textContent = now.toLocaleTimeString(undefined, {
      hour: prefs.get('clock24') ? '2-digit' : 'numeric',
      minute: '2-digit',
      hour12: !prefs.get('clock24'),
    });
    date.textContent = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  };
  tick();
  const timer = setInterval(tick, 1000);

  const attempt = () => {
    const set = prefs.get('passcode');
    if (!set || input.value === set) {
      clearInterval(timer);
      play('unlock');
      enterDesktop({ chime: firstRun });
      return;
    }
    input.value = '';
    field.classList.remove('shake');
    void field.offsetWidth;
    field.classList.add('shake');
    hint.textContent = 'Incorrect passcode — try again';
    play('error');
  };

  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') attempt(); });

  const screen = h('div.lock', { style: { backgroundImage: `url(${wallpaperThumb(prefs.get('wallpaper'), 960, 600)})` } },
    clock, date,
    h('div.lk-user',
      h('div.lk-avatar', { onclick: () => input.focus() }, avatar(prefs.get('userName'), 84)),
      h('div.lk-name', prefs.get('userName')),
      field,
      hint,
    ),
    h('div.lk-tools',
      h('button', { onclick: () => bus.emit('session:sleep') }, glyph('moon', 18), 'Sleep'),
      h('button', { onclick: () => bus.emit('session:restart') }, glyph('refresh', 18), 'Restart'),
      h('button', { onclick: () => bus.emit('session:shutdown') }, glyph('power', 18), 'Shut Down'),
    ),
  );

  fill(host, screen);
  host.classList.remove('hidden');
  host.classList.remove('fading');
  setTimeout(() => input.focus(), 200);
}

/* ---------------------------------------------------------------------------
   Desktop
   -------------------------------------------------------------------------*/
async function enterDesktop({ chime = false } = {}) {
  phase = 'desktop';
  host.classList.add('fading');
  await sleep(560);
  host.classList.add('hidden');
  host.classList.remove('fading');
  fill(host);
  bus.emit('session', { phase });
  if (chime) { unlockAudio(); play('boot'); }
}

/* ---------------------------------------------------------------------------
   Sleep / restart / shut down
   -------------------------------------------------------------------------*/
export function sleepScreen() {
  phase = 'sleep';
  const screen = h('div.sleep');
  fill(host, screen);
  host.classList.remove('hidden');
  play('lock');

  const wake = () => {
    off.forEach((o) => o());
    screen.classList.add('waking');
    setTimeout(() => {
      if (prefs.get('passcode')) showLock();
      else enterDesktop({});
    }, 460);
  };
  const off = [
    on(window, 'pointerdown', wake),
    on(window, 'keydown', wake),
  ];
}

export async function restart() {
  phase = 'boot';
  host.classList.remove('hidden');
  fill(host, h('div.boot',
    h('div.mark', { style: { color: '#f2f2f5' } }, glyph('omega', 88, { weight: 1.6 })),
    isWin()
      ? h('div.boot-spinner', h('i'), h('i'), h('i'), h('i'), h('i'), h('i'))
      : null,
    h('div.status', 'Restarting…'),
  ));
  await sleep(1400);
  window.location.reload();
}

export function shutdown() {
  phase = 'off';
  host.classList.remove('hidden');
  const screen = h('div.boot', { style: { cursor: 'default' } },
    h('div.status', { style: { bottom: 'auto', opacity: 0.8 } }, 'It is now safe to close this tab.'),
    h('button.btn', {
      style: { marginTop: '90px' },
      onclick: () => window.location.reload(),
    }, 'Power on'),
  );
  fill(host, screen);
  play('lock');
}

export function initSession() {
  host = document.getElementById('session');

  bus.on('session:lock', () => { play('lock'); showLock(); });
  bus.on('session:sleep', sleepScreen);
  bus.on('session:restart', restart);
  bus.on('session:shutdown', shutdown);

  // The first genuine interaction unlocks audio — browsers require a gesture,
  // and it is also simply better manners than making noise on page load.
  const arm = () => {
    unlockAudio();
    window.removeEventListener('pointerdown', arm);
    window.removeEventListener('keydown', arm);
  };
  on(window, 'pointerdown', arm);
  on(window, 'keydown', arm);
}
