import { KEY } from '../../sim/simulation.js';
import { createHall } from '../../hall/layout.js';
import { entryText } from '../../hall/entry.js';
import { encodePlant, SINK, SIZES, SLOTS, TINTS } from '../../hall/offer.js';
import { Garden } from './garden.js';
import { Stands } from './stands.js';
import { Guests, nameOf } from './guests.js';
import { titleOf } from './market.js';
import { explain } from './wallet.js';

const $ = (id) => document.getElementById(id);
const SEND_EVERY = 1000 / 12;
const whole = (amount) => Number(amount / 10n ** 18n);

export function createHallVisit({ stage, backend, wallet, onLeave, release, market }) {
  let socket = null;
  let hall = null;
  let garden = null;
  let guests = null;
  let stands = null;
  let exhibit = null;
  let world = { plants: [], burned: 0 };
  let me = null;
  let aimed = -1;
  let sent = 0;
  let last = '';
  let chosen = { size: 0, tint: 0 };
  let balance = null;
  let open = false;
  let time = 0;

  const player = async () => wallet.state.address ?? wallet.guest();

  function log(who, text) {
    const line = document.createElement('p');
    const name = document.createElement('b');
    name.textContent = who;
    line.append(name, ` ${text}`);
    $('talk').append(line);
    while ($('talk').children.length > 6) $('talk').firstChild.remove();
    setTimeout(() => line.remove(), 20000);
  }

  function count() {
    const n = (guests?.size ?? 0) + 1;
    $('hall-people').textContent = socket?.readyState === 1 ? (n === 1 ? 'jesteś tu tylko Ty' : `osób w grocie: ${n}`) : 'brak połączenia z innymi';
    $('hall-crystals').textContent = `${world.plants.length} z ${SLOTS}`;
    $('hall-burned').textContent = `kryształów, spalono ${world.burned.toLocaleString('pl')} OKR`;
  }

  const show = (next) => {
    world = next;
    garden.show(world.plants);
    count();
  };

  const send = (message) => socket?.readyState === 1 && socket.send(JSON.stringify(message));

  function receive(message) {
    if (!open) return;
    if (message.type === 'hello') {
      me = message.id;
      for (const id of [...guests.items.keys()]) guests.leave(id);
      message.peers.forEach((p) => guests.meet(p));
      show(message.world);
      wallet.sign(entryText(location.host, message.nonce))
        .then(async (signature) => send({ type: 'sign', address: await player(), signature }))
        .catch(() => log('Grota', 'Bez podpisu inni widzą Cię jako gościa.'));
    } else if (message.type === 'peer') {
      if (message.peer.id !== me) guests.meet(message.peer);
      count();
    } else if (message.type === 'left') {
      guests.leave(message.id);
      count();
    } else if (message.type === 'moves') {
      for (const [id, ...at] of message.moved) if (id !== me) guests.move(id, at);
    } else if (message.type === 'world') {
      show(message.world);
    } else if (message.type === 'market') {
      market?.reload();
    } else if (message.type === 'wave') {
      guests.wave(message.id, time);
    } else if (message.type === 'say') {
      const item = guests.items.get(message.id);
      log(message.id === me ? 'Ty' : item ? nameOf(item.peer) : 'gość', message.text);
    } else if (message.type === 'refused') {
      log('Grota', message.reason);
    }
  }

  function link() {
    socket = backend.live();
    const mine = socket;
    socket.addEventListener('open', count);
    socket.addEventListener('message', (e) => receive(JSON.parse(e.data)));
    socket.addEventListener('close', () => {
      if (!open || socket !== mine) return;
      for (const id of [...guests.items.keys()]) guests.leave(id);
      last = '';
      count();
      setTimeout(() => open && socket === mine && link(), 2000);
    });
  }

  function price() {
    const cost = SIZES[chosen.size].price;
    $('plant-buy').textContent = `Posadź za ${cost} OKR`;
    $('plant-buy').disabled = balance === null || balance < cost;
    $('plant-balance').textContent = balance === null ? 'Sprawdzam saldo…' : `Masz ${balance.toLocaleString('pl')} OKR.${balance < cost ? ' Zdobądź więcej w kopalni.' : ''}`;
  }

  function choices() {
    const fill = (id, items, key, draw) => $(id).replaceChildren(...items.map((item, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-pressed', String(chosen[key] === i));
      draw(button, item);
      button.addEventListener('click', () => {
        chosen = { ...chosen, [key]: i };
        choices();
      });
      return button;
    }));
    fill('plant-sizes', SIZES, 'size', (b, s) => { b.textContent = `${s.name}, ${s.price} OKR`; });
    fill('plant-tints', TINTS, 'tint', (b, t) => {
      b.style.setProperty('--tint', `#${t.color.toString(16).padStart(6, '0')}`);
      b.title = t.name;
      b.setAttribute('aria-label', t.name);
    });
    price();
  }

  let bed = -1;
  async function offer() {
    if (exhibit) {
      release('market', exhibit);
      return;
    }
    if (aimed < 0 || garden.grown.has(aimed)) return;
    bed = aimed;
    balance = null;
    $('plant-note').textContent = 'Tokeny trafią na adres, z którego nikt ich nie wyda. W zamian kryształ na stałe rośnie pod Twoim adresem.';
    choices();
    release('plant');
    try {
      balance = whole(await backend.balance(await player()));
    } catch (error) {
      $('plant-note').textContent = explain(error);
    }
    price();
  }

  async function buy() {
    $('plant-buy').disabled = true;
    const note = (text) => { $('plant-note').textContent = text; };
    try {
      if (garden.grown.has(bed)) throw new Error('Ktoś był szybszy. Wybierz inne miejsce.');
      const amount = encodePlant({ slot: bed, ...chosen });
      if (!wallet.state.address && backend.info.rpc) await backend.fee(await player());
      note(wallet.state.address ? 'Potwierdź przelew w MetaMasku i poczekaj na blok.' : 'Wysyłam przelew…');
      const hash = await wallet.pay(SINK, amount);
      note('Przelew potwierdzony. Kryształ zaraz wyrośnie.');
      const plant = await backend.plant(hash);
      if (!plant) throw new Error('W grocie nie ma już wolnych miejsc.');
      log('Grota', plant.slot === bed ? 'Twój kryształ wyrósł.' : 'Miejsce było już zajęte, więc kryształ wyrósł w najbliższym wolnym.');
      onLeave();
    } catch (error) {
      note(explain(error));
      price();
    }
  }
  $('plant-buy').addEventListener('click', buy);

  return {
    get sim() {
      return hall?.sim;
    },
    enter() {
      hall = createHall();
      stage.load(hall.sim);
      garden = new Garden(hall.slots, stage.probe.renderTarget.texture);
      guests = new Guests();
      stands = new Stands(hall.stands, stage.probe.renderTarget.texture);
      stage.scene.add(garden.group, guests.group, stands.group);
      $('talk').replaceChildren();
      open = true;
      last = '';
      time = 0;
      show({ plants: [], burned: 0 });
      link();
      market?.reload();
    },
    exhibit(entries) {
      if (open) stands.show(entries);
    },
    leave() {
      open = false;
      socket?.close();
      socket = null;
      guests.halo.dispose();
    },
    step(turn, tilt, keys) {
      hall.sim.step(turn, tilt, keys & ~(KEY.MINE | KEY.PULSE));
    },
    offer,
    wave: () => send({ type: 'wave' }),
    say: (text) => send({ type: 'say', text }),
    frame(dt) {
      time += dt;
      const { eye, forward } = stage.sight();
      exhibit = stands.look(eye, forward);
      aimed = exhibit ? -1 : garden.look(eye, forward);
      garden.update(dt, time, aimed);
      stands.update(time, exhibit);
      guests.update(time);
      const plant = world.plants.find((p) => p.slot === aimed);
      let hint = '';
      if (exhibit) hint = `${titleOf(exhibit)}. E: ${BigInt(exhibit.price) > 0n ? 'obejrzyj i kup' : 'zobacz prośbę o pożyczkę'}`;
      else if (plant) hint = `${SIZES[plant.size].name} ${TINTS[plant.tint].name}, właściciel ${plant.owner.slice(0, 6)}…${plant.owner.slice(-4)}`;
      else if (aimed >= 0) hint = 'E: posadź tu kryształ';
      else if (time < 12) hint = 'Na postumentach stoją okazy innych graczy, a w świecących kręgach możesz posadzić kryształ';
      $('hint').textContent = hint;
      $('reticle').className = aimed >= 0 || exhibit ? 'reach' : '';
      const now = performance.now();
      if (now - sent < SEND_EVERY) return;
      sent = now;
      const p = hall.sim.player;
      const at = [p.x, p.y, p.z].map((v) => Math.round(v * 100) / 100).concat(Math.round(p.yaw), Math.round(p.pitch));
      const text = at.join();
      if (text !== last && send({ type: 'move', at }) !== false) last = text;
    }
  };
}
