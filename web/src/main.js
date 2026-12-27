import * as THREE from 'three';
import { createSimulation, KEY, RUN_TICKS, TICK_RATE, CHECKPOINT_TICKS, PULSE_COOLDOWN } from '../../sim/simulation.js';
import { createRecorder, decodeRecording } from '../../sim/recording.js';
import { Stage } from './stage.js';
import { createAudio } from './audio.js';
import { connect, encodeRun } from './backend.js';
import { createWallet, explain } from './wallet.js';
import { createHand } from './hand.js';
import { createHallVisit } from './hall.js';
import { createMarketView, titleOf } from './market.js';
import { createHeadset, headsetReady } from './headset.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const UNITS_PER_PIXEL = 22.9;
const BINDINGS = {
  KeyW: KEY.FORWARD, ArrowUp: KEY.FORWARD, KeyS: KEY.BACK, ArrowDown: KEY.BACK, KeyA: KEY.LEFT, ArrowLeft: KEY.LEFT,
  KeyD: KEY.RIGHT, ArrowRight: KEY.RIGHT, Space: KEY.JUMP, KeyQ: KEY.PULSE, ShiftLeft: KEY.SPRINT, ShiftRight: KEY.SPRINT
};

const read = (key, fallback) => {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
};
const store = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    return;
  }
};

const audio = createAudio();
const stage = new Stage(canvas, read('glebia-grafika', 'high'));
const held = new Set();
let backend;
let wallet = null;
let session = null;
let sim = null;
let recorder = null;
let checkpoints = [];
let phase = 'loading';
let pending = [0, 0];
const hand = createHand(() => UNITS_PER_PIXEL * Number($('sensitivity').value));
let mining = false;
let latch = 0;
let accumulator = 0;
let last = 0;
let lastRun = null;
let dragging = false;
let frames = [];
let hall = null;
let talking = false;
let market = null;
let headset = null;
let origin = 'menu';
let tape = null;

const show = (id, visible) => { $(id).hidden = !visible; };
const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;

function showWallet(state) {
  const connected = Boolean(state.address);
  const right = state.chainId === Number(backend.info.chainId);
  $('wallet').className = connected ? (right ? 'on' : 'on wrong') : '';
  $('wallet-text').textContent = connected
    ? `MetaMask ${short(state.address)}, ${right ? `sieć ${backend.info.network}` : 'inna sieć'}`
    : state.available ? 'MetaMask nie jest połączony.' : 'Bez MetaMaska gra utworzy portfel testowy.';
  show('wallet', true);
  show('wallet-switch', connected && !right);
  show('wallet-leave', connected);
  show('guest', state.available && !connected);
  show('wallet-install', !state.available);
  if (!$('start').disabled) $('start').textContent = startLabel();
}

const needsWallet = () => Boolean(wallet?.state.available && !wallet.state.address);
const startLabel = () => (needsWallet() ? 'Połącz MetaMask' : 'Zejdź do jaskini');

async function useWallet(action) {
  $('start').disabled = true;
  try {
    await action();
  } catch (error) {
    $('wallet-text').textContent = explain(error);
  }
  $('start').disabled = false;
  $('start').textContent = startLabel();
}

function tick(until = Infinity) {
  const moved = hand.take(until);
  pending[0] += moved[0];
  pending[1] += moved[1];
  let keys = latch;
  latch = 0;
  for (const code of held) keys |= BINDINGS[code] ?? 0;
  if (mining) keys |= KEY.MINE;
  const clamp = (v) => Math.max(-8191, Math.min(8191, Math.trunc(v)));
  const turn = clamp(pending[0]);
  const tilt = clamp(pending[1]);
  pending[0] -= turn;
  pending[1] -= tilt;
  stage.remember();
  const events = sim.step(turn, tilt, keys);
  recorder.push(turn, tilt, keys);
  if (sim.state.tick % CHECKPOINT_TICKS === 0) checkpoints.push(sim.digest());
  if (events.length) {
    stage.handle(events);
    react(events);
  }
  if (sim.state.tick >= RUN_TICKS) complete();
}

function wander(until) {
  let keys = latch;
  latch = 0;
  if (headset?.active) {
    const step = headset.steer(sim.player);
    stage.remember();
    hall.step(step.turn, -sim.player.pitch, step.keys);
    return;
  }
  for (const code of held) keys |= BINDINGS[code] ?? 0;
  const moved = hand.take(until);
  pending[0] += moved[0];
  pending[1] += moved[1];
  const clamp = (v) => Math.max(-8191, Math.min(8191, Math.trunc(v)));
  const turn = clamp(pending[0]);
  const tilt = clamp(pending[1]);
  pending[0] -= turn;
  pending[1] -= tilt;
  stage.remember();
  hall.step(turn, tilt, keys);
}

function rewind() {
  const i = sim.state.tick;
  if (i >= tape.log.ticks) {
    finishReplay();
    return;
  }
  stage.remember();
  const events = sim.step(tape.log.turn[i], tape.log.tilt[i], tape.log.keys[i]);
  tape.mining = Boolean(tape.log.keys[i] & KEY.MINE);
  if (events.length) {
    stage.handle(events);
    react(events);
  }
}

function finishReplay() {
  tape.done = true;
  tape.mining = false;
  $('replay-info').textContent = sim.state.score === tape.entry.score
    ? `Koniec. Odtworzony wynik ${sim.state.score.toLocaleString('pl')} zgadza się z zapisanym w łańcuchu.`
    : `Odtworzony wynik ${sim.state.score.toLocaleString('pl')} różni się od zapisanego w łańcuchu: ${tape.entry.score.toLocaleString('pl')}.`;
}

function react(events) {
  for (const e of events) {
    if (e.type === 'crack' || e.type === 'shatter') {
      const gain = $('gain');
      gain.textContent = `+${e.points}`;
      gain.classList.remove('show');
      void gain.offsetWidth;
      gain.classList.add('show');
      if (e.type === 'shatter') audio.shatter();
      else audio.crack(sim.state.combo);
    } else if (e.type === 'pulse') {
      audio.pulse();
    }
  }
}

function updateHud() {
  const s = sim.state;
  const left = Math.ceil((RUN_TICKS - s.tick) / TICK_RATE);
  $('time').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  $('clock').classList.toggle('low', left <= 20);
  $('points').textContent = s.score;
  $('depth').textContent = `${Math.round(120 + (9 - sim.player.y) * 4)} m pod ziemią`;
  const live = s.tick - s.lastBreak < 4 * TICK_RATE;
  $('combo').textContent = live && s.combo > 0 ? `seria ×${(1 + s.combo / 4).toLocaleString('pl')}` : '';
  $('reticle').className = s.aim.kind === 'none' ? '' : s.aim.onCore ? 'reach core' : 'reach';
  const wait = Math.max(0, s.pulseReady - s.tick);
  $('pulse-fill').style.transform = `scaleY(${1 - wait / PULSE_COOLDOWN})`;
  const second = s.tick / TICK_RATE;
  let hint = '';
  if (second < 7) hint = 'Podejdź do kryształu i przytrzymaj lewy przycisk myszy';
  else if (second < 14) hint = 'Celuj w jasny rdzeń. Po każdym pęknięciu zmienia miejsce';
  else if (second < 20) hint = 'Q wysyła impuls, który odsłania złoża ukryte w skale';
  $('hint').textContent = phase === 'replay' ? '' : hint;
}

function idle(now) {
  const p = sim.player;
  const angle = now * 0.00005;
  const yaw = sim.world.spawn.yaw + Math.sin(angle * 5) * 1500;
  p.yaw = yaw;
  p.pitch = 700 + Math.sin(angle * 3) * 250;
}

function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000 || 0);
  const lastFrame = last;
  last = now;
  if (!sim) return;
  const playing = phase === 'playing';
  if (playing) {
    frames.push(now - lastFrame);
    accumulator += dt;
    while (accumulator >= 1 / TICK_RATE && phase === 'playing') {
      accumulator -= 1 / TICK_RATE;
      tick(now - accumulator * 1000);
    }
    updateHud();
  } else if (phase === 'hall') {
    accumulator += dt;
    while (accumulator >= 1 / TICK_RATE) {
      accumulator -= 1 / TICK_RATE;
      wander(now - accumulator * 1000);
    }
  } else if (phase === 'replay') {
    accumulator = tape.done ? 0 : Math.min(accumulator + dt * tape.speed, 32 / TICK_RATE);
    while (accumulator >= 1 / TICK_RATE && !tape.done) {
      accumulator -= 1 / TICK_RATE;
      rewind();
    }
    updateHud();
  } else if (phase === 'menu') {
    idle(now);
  }
  const active = phase === 'replay' ? tape.mining : phase === 'playing' && mining;
  audio.drill(active, sim.state.aim.kind, sim.state.aim.onCore);
  audio.update(now / 1000);
  const walking = playing || phase === 'hall';
  const ahead = walking ? hand.waiting() : [0, 0];
  stage.frame(dt, walking || phase === 'replay' ? Math.min(1, accumulator * TICK_RATE) : 1, active, walking ? [pending[0] + ahead[0], pending[1] + ahead[1]] : ahead);
  if (hall && phase.startsWith('hall')) hall.frame(dt);
}

function prepare(seed) {
  sim = createSimulation(seed);
  recorder = createRecorder();
  checkpoints = [];
  frames = [];
  pending = [0, 0];
  hand.clear();
  accumulator = 0;
  stage.load(sim);
}

function capture() {
  try {
    const request = canvas.requestPointerLock?.();
    request?.catch?.(() => {});
  } catch {
    dragging = false;
  }
}

async function start() {
  $('start').disabled = true;
  $('start').textContent = 'Schodzę…';
  audio.begin();
  capture();
  try {
    if (backend.online) {
      session = await backend.begin(wallet.state.address ?? await wallet.guest());
    } else {
      session = await backend.begin();
    }
    prepare(session.seed);
    phase = 'playing';
    stage.armed = true;
    last = performance.now();
    show('menu', false);
    show('result', false);
    show('hud', true);
  } catch (error) {
    document.exitPointerLock?.();
    $('mode').textContent = `Nie udało się rozpocząć: ${error.message}`;
  }
  $('start').disabled = false;
  $('start').textContent = startLabel();
}

function pause() {
  if (phase !== 'playing') return;
  phase = 'paused';
  held.clear();
  mining = false;
  show('pause', true);
}

function resume() {
  phase = 'playing';
  pending = [0, 0];
  hand.clear();
  show('pause', false);
  capture();
}

function visit() {
  audio.begin();
  capture();
  sim = null;
  hall.enter();
  sim = hall.sim;
  stage.armed = false;
  pending = [0, 0];
  hand.clear();
  held.clear();
  accumulator = 0;
  phase = 'hall';
  for (const id of ['menu', 'result', 'hall-menu', 'plant']) show(id, false);
  $('hud').className = 'visiting';
  show('hud', true);
  show('hall-hud', true);
}

function openMarket(from, options) {
  origin = from;
  for (const id of ['menu', 'result']) show(id, false);
  show('market', true);
  market.open(options);
}

function closeMarket() {
  market.close();
  show('market', false);
  if (origin === 'hall') backToHall();
  else show(origin, true);
}

function startReplay(entry, bytes) {
  const log = decodeRecording(bytes, RUN_TICKS);
  if (origin === 'hall') hall.leave();
  origin = 'menu';
  market.close();
  show('market', false);
  prepare(entry.seed);
  tape = { entry, log, speed: 1, done: false, mining: false };
  phase = 'replay';
  stage.armed = true;
  $('hud').className = 'replaying';
  $('replay-title').textContent = titleOf(entry);
  $('replay-info').textContent = 'Zapis pobrany i zgodny ze skrótem w łańcuchu. Gra odtwarza go krok po kroku.';
  $('replay-speed').textContent = 'Tempo ×1';
  show('hud', true);
  show('replay', true);
}

function endReplay() {
  if (phase !== 'replay') return;
  const { id } = tape.entry;
  tape = null;
  stage.armed = false;
  $('hud').className = '';
  show('hud', false);
  show('replay', false);
  prepare(20261225);
  phase = 'menu';
  openMarket('menu', { id });
}

async function wearHeadset() {
  try {
    await headset.begin();
    phase = 'hall';
    show('hall-menu', false);
  } catch (error) {
    $('hall-vr').textContent = `Gogle nie odpowiadają: ${error.message}`;
  }
}

function rest(panel = 'hall-menu', exhibit = null) {
  phase = 'hall-rest';
  held.clear();
  closeTalk();
  if (panel === 'market') openMarket('hall', exhibit ? { id: exhibit.id, tab: BigInt(exhibit.price) > 0n ? 'sale' : 'loans' } : null);
  else show(panel, true);
  show('hud', false);
  show('hall-hud', false);
  document.exitPointerLock?.();
}

function backToHall() {
  phase = 'hall';
  pending = [0, 0];
  hand.clear();
  show('hall-menu', false);
  show('plant', false);
  show('hud', true);
  show('hall-hud', true);
  capture();
}

function leaveHall() {
  hall.leave();
  $('hud').className = '';
  for (const id of ['hud', 'hall-hud', 'hall-menu', 'plant']) show(id, false);
  prepare(20261225);
  phase = 'menu';
  show('menu', true);
}

function openTalk() {
  talking = true;
  held.clear();
  show('say', true);
  $('say-text').focus();
}

function closeTalk() {
  talking = false;
  $('say-text').value = '';
  $('say-text').blur();
  show('say', false);
}

function step(text, state) {
  const li = document.createElement('li');
  li.textContent = text;
  if (state) li.className = state;
  $('steps').append(li);
  return li;
}

const MESSAGES = {
  accepted: ['Przebieg potwierdzony', 'Weryfikator odtworzył cały przebieg i uzyskał ten sam wynik.'],
  bot: ['Nagroda wstrzymana', 'Ruch celownika wygląda na sterowany programem.'],
  review: ['Przebieg do sprawdzenia', 'Część sygnałów jest nietypowa, więc nagroda czeka na ręczną ocenę.'],
  insufficient: ['Za mało danych', 'Rozbij więcej kryształów, żeby weryfikator mógł ocenić przebieg.'],
  mismatch: ['Wynik się nie zgadza', 'Odtworzony przebieg dał inny wynik niż zgłoszony.'],
  invalid: ['Uszkodzony zapis', 'Nie da się odtworzyć tego przebiegu.']
};

async function complete() {
  phase = 'done';
  stage.armed = false;
  mining = false;
  held.clear();
  document.exitPointerLock?.();
  show('hud', false);
  show('pause', false);
  show('result', true);
  $('steps').replaceChildren();
  $('signals').replaceChildren();
  $('result-title').textContent = 'Sprawdzam przebieg';
  $('result-score').textContent = sim.state.score;
  $('result-note').textContent = '';
  show('claim', false);
  show('watch', false);
  show('visit-after', false);
  show('keep', false);
  show('save', false);
  const ticks = sim.state.tick;
  const claim = { score: sim.state.score, digest: sim.digest(), checkpoints };
  const run = encodeRun(recorder.finish(), claim);
  const times = frames.sort((a, b) => a - b);
  const at = (q) => Math.round((times[Math.floor((times.length - 1) * q)] ?? 0) * 100) / 100;
  lastRun = {
    version: 1, seed: session.seed, ...run,
    display: { frames: times.length, medianMs: at(0.5), p95Ms: at(0.95), width: innerWidth, height: innerHeight, quality: $('quality').value, browser: navigator.userAgent }
  };
  const first = step(`Odtwarzam ${ticks.toLocaleString('pl')} kroków gry`);
  try {
    const result = await backend.submit(session, run);
    first.className = result.status === 'invalid' ? 'bad' : 'done';
    if (result.digest) step(result.status === 'mismatch' ? 'Stan świata różni się od zgłoszonego' : `Stan świata zgodny: ${result.digest}`, result.status === 'mismatch' ? 'bad' : 'done');
    if (result.signals?.length) {
      step(`Podejrzenie automatyzacji: ${Math.round(result.suspicion * 100)}%`, result.status === 'accepted' ? 'done' : 'bad');
      for (const s of result.signals) {
        const row = document.createElement('div');
        const name = document.createElement('span');
        const track = document.createElement('span');
        const bar = document.createElement('i');
        name.textContent = s.label;
        bar.style.width = `${Math.round(s.suspicion * 100)}%`;
        if (s.suspicion > 0.5) bar.className = 'warn';
        track.append(bar);
        row.append(name, track);
        $('signals').append(row);
      }
    }
    const [title, note] = MESSAGES[result.status] ?? MESSAGES.invalid;
    $('result-title').textContent = title;
    $('result-note').textContent = backend.online || result.status !== 'accepted' ? note : `${note} To wersja pokazowa bez wypłaty tokenów.`;
    $('claim').disabled = false;
    show('claim', Boolean(result.voucher));
    session.voucher = result.voucher;
    session.signature = result.signature;
  } catch (error) {
    first.className = 'bad';
    $('result-title').textContent = 'Weryfikacja nie powiodła się';
    $('result-note').textContent = error.message;
  }
  show('save', true);
}

$('start').addEventListener('click', () => (needsWallet() ? useWallet(wallet.connect) : start()));
$('guest').addEventListener('click', start);
$('again').addEventListener('click', start);
$('wallet-switch').addEventListener('click', () => useWallet(wallet.switchChain));
$('wallet-leave').addEventListener('click', () => useWallet(wallet.disconnect));
$('resume').addEventListener('click', resume);
$('finish').addEventListener('click', complete);
$('claim').addEventListener('click', async () => {
  $('claim').disabled = true;
  try {
    const hash = backend.info.relay
      ? (await backend.claim(session.runId)).hash
      : await wallet.claim(session.voucher, session.signature);
    show('watch', wallet.state.address === session.voucher.player);
    show('claim', false);
    show('visit-after', true);
    show('keep', Boolean(market));
    step(`Tokeny wypłacone, transakcja ${hash.slice(0, 10)}…`, 'done');
  } catch (error) {
    $('claim').disabled = false;
    $('result-note').textContent = `Wypłata nie powiodła się: ${explain(error)}`;
  }
});
$('watch').addEventListener('click', async () => {
  try {
    if (await wallet.watchToken()) show('watch', false);
  } catch (error) {
    $('result-note').textContent = explain(error);
  }
});
$('save').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(lastRun));
    $('save').textContent = 'Skopiowano zapis';
  } catch {
    $('save').textContent = 'Przeglądarka zablokowała kopiowanie';
  }
  setTimeout(() => { $('save').textContent = 'Kopiuj zapis do badań'; }, 2500);
});

const MOVE = 'getCoalescedEvents' in (window.PointerEvent?.prototype ?? {}) ? 'pointermove' : 'mousemove';
document.addEventListener(MOVE, (e) => {
  if (phase !== 'playing' && phase !== 'hall') return;
  if (document.pointerLockElement === canvas || dragging) hand.push(e);
});
canvas.addEventListener('mousedown', (e) => {
  if (phase === 'hall') {
    dragging = document.pointerLockElement !== canvas;
    if (dragging) capture();
    return;
  }
  if (phase !== 'playing') return;
  if (document.pointerLockElement !== canvas) {
    dragging = true;
    capture();
  }
  if (e.button === 0) mining = true;
});
window.addEventListener('mouseup', () => {
  mining = false;
  dragging = false;
});
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('keydown', (e) => {
  if (phase === 'hall') {
    if (talking) {
      if (e.code === 'Escape') closeTalk();
      return;
    }
    if (e.code === 'Escape' || e.code === 'KeyP') rest();
    else if (e.code === 'KeyT' && market) rest('market');
    else if (e.code === 'Enter') {
      e.preventDefault();
      openTalk();
    } else if (e.code === 'KeyF' && !e.repeat) hall.wave();
    else if (e.code === 'KeyE' && !e.repeat) hall.offer();
    else if (e.code in BINDINGS) {
      e.preventDefault();
      if (!e.repeat) latch |= BINDINGS[e.code];
      held.add(e.code);
    }
    return;
  }
  if (e.code === 'Escape' && phase === 'replay') endReplay();
  else if (e.code === 'Escape' && !$('market').hidden) closeMarket();
  if (phase !== 'playing') return;
  if (e.code === 'Escape' || e.code === 'KeyP') {
    document.exitPointerLock?.();
    pause();
    return;
  }
  if (!(e.code in BINDINGS)) return;
  e.preventDefault();
  if (!e.repeat) latch |= BINDINGS[e.code];
  held.add(e.code);
});
window.addEventListener('keyup', (e) => held.delete(e.code));
window.addEventListener('blur', () => {
  held.clear();
  pause();
});
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && phase === 'playing') pause();
  if (!document.pointerLockElement && phase === 'hall' && !headset.active) rest();
});

for (const panel of document.querySelectorAll('.panel')) {
  const mark = () => panel.classList.toggle('more', panel.scrollHeight - panel.clientHeight - panel.scrollTop > 4);
  panel.addEventListener('scroll', mark, { passive: true });
  new ResizeObserver(mark).observe(panel);
  new MutationObserver(mark).observe(panel, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
}

$('visit').addEventListener('click', visit);
$('visit-after').addEventListener('click', visit);
$('trade').addEventListener('click', () => openMarket('menu'));
$('keep').addEventListener('click', () => openMarket('result', { tab: 'mine' }));
$('hall-trade').addEventListener('click', () => {
  show('hall-menu', false);
  openMarket('hall');
});
$('hall-vr').addEventListener('click', wearHeadset);
$('market-close').addEventListener('click', closeMarket);
$('replay-end').addEventListener('click', endReplay);
$('replay-speed').addEventListener('click', () => {
  tape.speed = tape.speed >= 8 ? 1 : tape.speed * 2;
  $('replay-speed').textContent = `Tempo ×${tape.speed}`;
});
$('hall-back').addEventListener('click', backToHall);
$('hall-exit').addEventListener('click', leaveHall);
$('plant-cancel').addEventListener('click', backToHall);
$('say').addEventListener('submit', (e) => {
  e.preventDefault();
  if ($('say-text').value.trim()) hall.say($('say-text').value);
  closeTalk();
});

$('quality').value = read('glebia-grafika', 'high');
$('sensitivity').value = read('glebia-czulosc', '1');
$('quality').addEventListener('change', (e) => {
  store('glebia-grafika', e.target.value);
  stage.setQuality(e.target.value);
});
$('sensitivity').addEventListener('change', (e) => store('glebia-czulosc', e.target.value));
$('sound').addEventListener('change', (e) => audio.mute(!e.target.checked));

backend = await connect();
if (backend.online) {
  wallet = await createWallet(backend.info, showWallet);
  if (backend.info.market) {
    market = createMarketView({ backend, wallet, onReplay: startReplay, onChange: (entries) => hall.exhibit(entries) });
    show('trade', true);
    show('hall-trade', true);
  }
  hall = createHallVisit({ stage, backend, wallet, market, release: rest, onLeave: backToHall });
  headset = createHeadset({ stage, onTrigger: () => hall.wave(), onEnd: () => phase === 'hall' && rest() });
  headsetReady().then((ready) => show('hall-vr', ready));
  show('visit', true);
}
$('mode').textContent = backend.online
  ? `Połączono z siecią ${backend.info.network}. Potwierdzony wynik zamienisz na tokeny OKR.`
  : 'Wersja pokazowa: weryfikacja działa w przeglądarce, bez wypłaty tokenów.';
prepare(20261225);
phase = 'menu';
$('start').disabled = false;
$('start').textContent = startLabel();
stage.renderer.setAnimationLoop(loop);

if (new URLSearchParams(location.search).has('test')) {
  window.glebia = { THREE, stage, visit, get hall() { return hall; }, get market() { return market; }, get headset() { return headset; }, get sim() { return sim; }, set phase(v) { phase = v; }, prepare, tick };
}
