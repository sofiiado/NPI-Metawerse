import { keccak256, parseEther, formatEther } from 'ethers';
import { cidOf } from '../../market/cid.js';
import { BURNED_SHARE, FINDER_SHARE, RARITIES, UNIT, readGenome, splitPrice, yearlyRate } from '../../market/specimen.js';
import { explain } from './wallet.js';

const $ = (id) => document.getElementById(id);
const DAY = 86400;
const GATEWAYS = ['', 'https://ipfs.io'];
const okr = (amount) => Number(formatEther(amount)).toLocaleString('pl', { maximumFractionDigits: 2 });
const short = (address) => `${address.slice(0, 6)}…${address.slice(-4)}`;
const days = (seconds) => {
  const n = Math.round(seconds / DAY);
  return n === 1 ? '1 dzień' : `${n} dni`;
};
const date = (seconds) => new Date(seconds * 1000).toLocaleString('pl', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

const make = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter((c) => c !== null && c !== undefined));
  return node;
};

function gem(look) {
  const color = `#${look.color.toString(16).padStart(6, '0')}`;
  const box = make('div', { className: 'gem' });
  box.innerHTML = `<svg viewBox="0 0 200 200" aria-hidden="true"><g transform="rotate(${look.shape % 40} 100 100) translate(0 6)" fill="${color}"><path d="M100 14l22 34-8 116-14 12z"/><path opacity=".6" d="M100 14L78 48l8 116 14 12z"/><path opacity=".8" d="M54 72l17 18 11 78-18-6z"/><path opacity=".45" d="M150 60l-19 26-9 80 19-7z"/></g></svg>`;
  return box;
}

export const titleOf = (entry) => {
  const look = readGenome(entry.genome);
  return `${look.rarityName} ${look.kind} nr ${entry.id}`;
};

export async function fetchRecord(entry) {
  for (const base of GATEWAYS) {
    try {
      const response = await fetch(`${base}/ipfs/${entry.cid}`, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) continue;
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (cidOf(bytes) === entry.cid && keccak256(bytes) === entry.logHash) return bytes;
    } catch {
      continue;
    }
  }
  throw new Error('Nie znaleziono zapisu zgodnego z tym okazem.');
}

export function createMarketView({ backend, wallet, onReplay, onChange }) {
  let data = { entries: [], stories: [] };
  let finds = [];
  let player = null;
  let balance = null;
  let tab = 'sale';
  let busy = false;
  let focus = null;
  let editing = null;
  let visible = false;

  const say = (text, bad = false) => {
    $('market-note').textContent = text;
    $('market-note').className = bad ? 'bad' : '';
  };

  async function read() {
    player = wallet.state.address ?? await wallet.guest();
    const [next, own, amount] = await Promise.all([backend.market(), backend.finds(player), backend.balance(player)]);
    data = next;
    finds = own;
    balance = amount;
    onChange(data.entries);
  }

  async function act(method, args, cost, done) {
    if (busy) return;
    busy = true;
    draw();
    const mask = Boolean(wallet.state.address);
    try {
      if (!mask && backend.info.rpc) await backend.fee(player);
      say(mask ? 'Potwierdź w MetaMasku.' : 'Wysyłam transakcję…');
      await wallet.trade(method, args, cost, (stage) => say(
        stage === 'approve'
          ? (mask ? 'Krok 1 z 2: pozwól targowi pobrać dokładnie tę kwotę.' : 'Zezwalam na pobranie kwoty…')
          : (mask ? `${cost > 0n ? 'Ostatni krok: potwierdź' : 'Potwierdź'} transakcję w MetaMasku i poczekaj na blok.` : 'Czekam na blok…')
      ));
      await backend.refreshMarket();
      await read();
      editing = null;
      say(done);
    } catch (error) {
      say(explain(error), true);
    }
    busy = false;
    draw();
  }

  const button = (text, action, quiet = false) => {
    const node = make('button', { type: 'button', textContent: text, disabled: busy, className: quiet ? 'quiet' : '' });
    node.addEventListener('click', action);
    return node;
  };

  const number = (label, value) => {
    const input = make('input', { type: 'number', min: '0', step: '1', value, inputMode: 'numeric' });
    return { input, node: make('label', {}, `${label} `, input) };
  };

  const amountOf = (input, least = 1) => {
    if (!/^\d{1,9}$/.test(input.value) || Number(input.value) < least) throw new Error(least ? 'Wpisz całą kwotę, co najmniej 1 OKR.' : 'Wpisz całą kwotę.');
    return parseEther(input.value);
  };
  const guarded = (action) => () => {
    try {
      action();
    } catch (error) {
      say(error.message, true);
    }
  };

  const watch = (entry) => button('Zobacz, jak go wykopano', async () => {
    say('Pobieram zapis i sprawdzam jego skrót…');
    try {
      const bytes = await fetchRecord(entry);
      say('');
      onReplay(entry, bytes);
    } catch (error) {
      say(error.message, true);
    }
  }, true);

  function sellForm(entry) {
    const price = number('Cena w OKR', '200');
    const share = make('p', { className: 'tip' });
    const update = () => {
      try {
        const s = splitPrice(amountOf(price.input));
        const finder = entry.finder === player;
        share.textContent = `Dostaniesz ${okr(finder ? s.seller + s.finder : s.seller)} OKR. ${finder ? '' : `Znalazca dostanie ${okr(s.finder)}, a `}${okr(s.burned)} OKR ${finder ? 'zniknie z obiegu' : 'zniknie z obiegu'}.`;
      } catch (error) {
        share.textContent = error.message;
      }
    };
    price.input.addEventListener('input', update);
    update();
    return make('div', { className: 'form' }, price.node, share,
      make('div', { className: 'actions' }, button('Wystaw', guarded(() => act('setPrice', [entry.id, amountOf(price.input)], 0n, 'Okaz jest na sprzedaż i stoi na postumencie w grocie.'))), button('Anuluj', () => { editing = null; draw(); }, true)));
  }

  function loanForm(entry) {
    const amount = number('Chcę pożyczyć', '300');
    const fee = number('Oddam więcej o', '15');
    const time = make('select', {}, ...[1, 3, 7, 14, 30].map((d) => make('option', { value: String(d), textContent: days(d * DAY), selected: d === 7 })));
    const cost = make('p', { className: 'tip' });
    const update = () => {
      try {
        const a = amountOf(amount.input);
        const f = amountOf(fee.input, 0);
        const rate = yearlyRate(a, f, Number(time.value) * DAY) * 100;
        cost.textContent = `Oddasz ${okr(a + f)} OKR w ciągu ${days(Number(time.value) * DAY)}. W skali roku to ${rate.toLocaleString('pl', { maximumFractionDigits: 0 })}%. Jeśli się spóźnisz, pożyczający może zabrać okaz.`;
      } catch (error) {
        cost.textContent = error.message;
      }
    };
    for (const field of [amount.input, fee.input, time]) field.addEventListener('input', update);
    update();
    return make('div', { className: 'form' }, amount.node, fee.node, make('label', {}, 'Na jak długo ', time), cost,
      make('div', { className: 'actions' }, button('Poproś o pożyczkę', guarded(() => act('askLoan', [entry.id, amountOf(amount.input), amountOf(fee.input, 0), Number(time.value) * DAY], 0n, 'Prośba czeka w dziale Pożyczki.'))), button('Anuluj', () => { editing = null; draw(); }, true)));
  }

  function actionsFor(entry) {
    const own = entry.owner === player;
    const price = BigInt(entry.price);
    const loan = entry.loan;
    const list = [];
    let state = '';
    if (loan?.lender) {
      const owed = BigInt(loan.amount) + BigInt(loan.fee);
      const late = Date.now() / 1000 > loan.due;
      state = `${own ? 'Zastawiony' : `Zastaw gracza ${short(entry.owner)}`}. Do spłaty ${okr(owed)} OKR do ${date(loan.due)}${late ? ', termin minął' : ''}.`;
      if (own) list.push(button(`Spłać ${okr(owed)} OKR`, () => act('repay', [entry.id], owed, 'Pożyczka spłacona. Okaz znów jest wolny.')));
      else if (loan.lender === player && late) list.push(button('Przejmij okaz', () => act('seize', [entry.id], 0n, 'Okaz jest Twój.')));
    } else if (loan) {
      state = `Szuka pożyczki ${okr(loan.amount)} OKR na ${days(loan.duration)}, zwrot ${okr(BigInt(loan.amount) + BigInt(loan.fee))} OKR.`;
      if (own) list.push(button('Wycofaj prośbę', () => act('cancelLoan', [entry.id], 0n, 'Prośba wycofana.'), true));
      else list.push(button(`Pożycz ${okr(loan.amount)} OKR`, () => act('lend', [entry.id, loan.amount, loan.fee, loan.duration], BigInt(loan.amount), 'Pożyczka udzielona. Okaz jest zabezpieczeniem do spłaty.')));
    } else if (price > 0n) {
      state = `Cena ${okr(price)} OKR.`;
      if (own) list.push(button('Wycofaj ze sprzedaży', () => act('setPrice', [entry.id, 0], 0n, 'Okaz wrócił do Twojej kolekcji.'), true));
      else list.push(button(`Kup za ${okr(price)} OKR`, () => act('buy', [entry.id, price], price, 'Okaz jest Twój.')));
    } else if (own && editing?.id !== entry.id) {
      list.push(button('Sprzedaj', () => { editing = { id: entry.id, form: sellForm }; draw(); }), button('Pożycz pod zastaw', () => { editing = { id: entry.id, form: loanForm }; draw(); }, true));
    }
    return { state, list };
  }

  function card(entry) {
    const look = readGenome(entry.genome);
    const { state, list } = actionsFor(entry);
    const form = tab === 'mine' && editing?.id === entry.id ? editing.form(entry) : null;
    const node = make('article', { className: `lot r${look.rarity}` },
      gem(look),
      make('div', {},
        make('h3', { textContent: titleOf(entry) }),
        make('p', { textContent: `Czystość ${look.purity} na 100, wykopany w grze na ${entry.score.toLocaleString('pl')} punktów${entry.finder === player ? ' przez Ciebie' : ` przez ${short(entry.finder)}`}.` }),
        state ? make('p', { className: 'state', textContent: state }) : null,
        form ?? make('div', { className: 'actions' }, ...list, watch(entry))));
    if (focus === entry.id) {
      node.classList.add('focus');
      requestAnimationFrame(() => node.scrollIntoView({ block: 'center' }));
    }
    return node;
  }

  function economy() {
    const sales = data.stories.filter((s) => s.type === 'Sold');
    const count = (type) => data.stories.filter((s) => s.type === type).length;
    const turnover = sales.reduce((a, s) => a + BigInt(s.amount), 0n);
    const open = data.entries.filter((e) => e.loan?.lender);
    const facts = [
      ['Okazy w obiegu', data.entries.length.toLocaleString('pl')],
      ['Sprzedaże', sales.length.toLocaleString('pl')],
      ['Obrót', `${okr(turnover)} OKR`],
      ['Zniknęło z obiegu na targu', `${okr((turnover * 200n) / 10000n)} OKR`],
      ['Czynne pożyczki', `${open.length}, razem ${okr(open.reduce((a, e) => a + BigInt(e.loan.amount), 0n))} OKR`],
      ['Pożyczki spłacone i przejęte zastawy', `${count('LoanRepaid')} i ${count('Seized')}`]
    ];
    const nodes = [make('dl', { className: 'facts' }, ...facts.map(([k, v]) => make('div', {}, make('dt', { textContent: k }), make('dd', { textContent: v }))))];
    if (sales.length > 1) nodes.push(chart(sales));
    else nodes.push(make('p', { className: 'tip', textContent: 'Wykres cen pojawi się po drugiej sprzedaży.' }));
    nodes.push(make('table', { className: 'rare' },
      make('caption', { textContent: 'Szansa na rzadkość i ostatnia cena' }),
      ...[...RARITIES].reverse().map((r) => {
        const known = new Set(data.entries.filter((e) => readGenome(e.genome).rarityName === r.name).map((e) => e.id));
        const last = sales.filter((s) => known.has(s.id)).at(-1);
        return make('tr', {}, make('th', { scope: 'row', textContent: r.name }), make('td', { textContent: `${Math.round(r.share * 100)}%` }), make('td', { textContent: last ? `${okr(last.amount)} OKR` : 'brak sprzedaży' }));
      })));
    nodes.push(make('p', { className: 'tip', textContent: `Z każdej sprzedaży ${FINDER_SHARE * 100}% dostaje znalazca okazu, a ${BURNED_SHARE * 100}% znika z obiegu. Kontrakt robi to sam, bez pośrednika. Tokeny są testowe i nie mają wartości pieniężnej.` }));
    return nodes;
  }

  function chart(sales) {
    const recent = sales.slice(-30);
    const values = recent.map((s) => Number(BigInt(s.amount) / UNIT));
    const top = Math.max(...values, 1);
    const x = (i) => 12 + (i / (values.length - 1)) * 376;
    const y = (v) => 108 - (v / top) * 92;
    const figure = make('figure', { className: 'chart' });
    figure.innerHTML = `<svg viewBox="0 0 400 120" role="img" aria-label="Ceny ostatnich sprzedaży, najwyższa ${top} OKR"><path d="M12 108H388" stroke="#38525a"/><path d="${values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join('')}" fill="none" stroke="#7ff0dd" stroke-width="2"/>${values.map((v, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="4" fill="#7ff0dd"><title>${v} OKR</title></circle>`).join('')}</svg>`;
    figure.append(make('figcaption', { textContent: `Ostatnie sprzedaże, od ${Math.min(...values).toLocaleString('pl')} do ${top.toLocaleString('pl')} OKR` }));
    return figure;
  }

  async function keep(runId) {
    if (busy) return;
    say('Przygotowuję okaz i publikuję zapis przebiegu…');
    try {
      const ready = await backend.keep(runId);
      const v = ready.voucher;
      await act('keep', [[v.player, v.runId, v.logHash, v.seed, v.score, v.deadline], ready.signature, ready.record], 0n,
        ready.pinned ? 'Okaz jest Twój. Zapis przebiegu leży w sieci IPFS.' : 'Okaz jest Twój. Zapis przebiegu przechowuje serwer gry.');
    } catch (error) {
      say(explain(error), true);
    }
  }

  const findCard = (find) => make('article', { className: 'lot' }, make('div', { className: 'gem' }),
    make('div', {}, make('h3', { textContent: `Nieodebrany okaz z gry na ${find.score.toLocaleString('pl')} punktów` }),
      make('p', { textContent: 'Rzadkość i kolor poznasz po odebraniu. Zapis sterowania z tej gry stanie się publiczny, żeby każdy mógł ją sprawdzić.' }),
      make('div', { className: 'actions' }, button('Odbierz okaz', () => keep(find.runId)))));

  function draw() {
    if (!visible) return;
    $('market-balance').textContent = balance === null ? 'Łączę z targiem…' : `Masz ${okr(balance)} OKR na koncie ${short(player)}.`;
    for (const t of document.querySelectorAll('[data-tab]')) t.setAttribute('aria-selected', String(t.dataset.tab === tab));
    const { entries } = data;
    const empty = (text) => [make('p', { className: 'tip', textContent: text })];
    let nodes;
    if (balance === null) nodes = [];
    else if (tab === 'sale') {
      const lots = entries.filter((e) => BigInt(e.price) > 0n);
      nodes = lots.length ? lots.reverse().map(card) : empty('Nikt teraz nic nie sprzedaje. Wystaw własny okaz w dziale Moje okazy.');
    } else if (tab === 'loans') {
      const asked = entries.filter((e) => e.loan && !e.loan.lender);
      const given = entries.filter((e) => e.loan?.lender === player);
      nodes = [...asked, ...given].map(card);
      if (!nodes.length) nodes = empty('Nikt nie szuka pożyczki. Możesz zastawić własny okaz w dziale Moje okazy.');
    } else if (tab === 'mine') {
      nodes = [...finds.map(findCard), ...entries.filter((e) => e.owner === player).reverse().map(card)];
      if (!nodes.length) nodes = empty('Nie masz jeszcze okazów. Zagraj, odbierz tokeny, a potem okaz z tej gry.');
    } else nodes = economy();
    $('market-list').replaceChildren(...nodes);
  }

  for (const t of document.querySelectorAll('[data-tab]')) {
    t.addEventListener('click', () => {
      tab = t.dataset.tab;
      focus = null;
      editing = null;
      say('');
      draw();
    });
  }

  const reload = async () => {
    try {
      await read();
    } catch (error) {
      say(explain(error), true);
    }
    if (!editing) draw();
  };

  setInterval(() => visible && !busy && !editing && !document.hidden && balance !== null && reload(), 8000);

  return {
    get entries() {
      return data.entries;
    },
    reload,
    async open(next = null) {
      visible = true;
      balance = null;
      editing = null;
      focus = next?.id ?? null;
      if (next?.tab) tab = next.tab;
      say('');
      draw();
      await reload();
    },
    close() {
      visible = false;
    }
  };
}
