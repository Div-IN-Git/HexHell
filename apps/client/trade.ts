/** The trade box in the bottom bar: a bank exchange and player offers of any size. */
import { RESOURCES, RESOURCE_NAME, MAX_OFFERS_PER_TURN, handSize, tradeRatio, type Command, type Cost, type PlayerView, type Resource } from '../../packages/rules';
import { button, el } from './dom';
import { icon } from './icons';
import { cost, type PanelState } from './panel';

export function renderTrade(view: PlayerView, ui: PanelState, send: (c: Command) => void, redraw: () => void): HTMLElement {
  const hand = view.players[view.you].hand!;
  const main = view.turn === view.you && view.phase === 'main';
  const set = (change: () => void) => () => { change(); redraw(); };
  const tab = (id: PanelState['tab'], label: string) => button(label, set(() => (ui.tab = id)), false, ui.tab === id ? 'tab selected' : 'tab');
  const body: HTMLElement[] = [];

  /** One row of seven resource buttons; `note` is the small number under each icon. */
  const pick = (label: string, selected: Resource, note: (r: Resource) => string, choose: (r: Resource) => void) =>
    el('div', {}, el('h3', {}, label), el('div', { className: 'seven' }, ...RESOURCES.map((r) => {
      const b = button('', set(() => choose(r)), false, selected === r ? `chip ${r} selected` : `chip ${r}`);
      b.title = RESOURCE_NAME[r];
      b.setAttribute('aria-label', `${label}: ${RESOURCE_NAME[r]}`);
      b.setAttribute('aria-pressed', String(selected === r));
      b.append(icon(r, 22), el('small', {}, note(r)));
      return b;
    })));

  /** One row of seven − n + counters. */
  const counters = (label: string, bundle: Cost, max: (r: Resource) => number) =>
    el('div', {}, el('h3', {}, label), el('div', { className: 'seven' }, ...RESOURCES.map((r) => {
      const n = bundle[r] ?? 0;
      const step = (by: number, text: string, off: boolean) => {
        const b = button(text, set(() => (bundle[r] = n + by)), off, 'step');
        b.setAttribute('aria-label', `${by > 0 ? 'More' : 'Less'} ${RESOURCE_NAME[r]}: ${label}`);
        return b;
      };
      return el('div', { className: `counter ${r}`, title: RESOURCE_NAME[r] },
        step(1, '+', n >= max(r)), icon(r, 20), el('b', {}, String(n)), step(-1, '−', n === 0));
    })));

  if (ui.tab === 'bank') {
    const ratio = tradeRatio(view, view.you, ui.give);
    const most = Math.min(Math.floor(hand[ui.give] / ratio), view.bank[ui.get]);
    ui.count = Math.max(1, Math.min(ui.count, most));
    const same = ui.give === ui.get;
    body.push(
      pick('You give', ui.give, (r) => `${tradeRatio(view, view.you, r)}:1`, (r) => { ui.give = r; ui.count = 1; }),
      pick('You get (bank stock)', ui.get, (r) => String(view.bank[r]), (r) => { ui.get = r; ui.count = 1; }),
      el('div', { className: 'deal' },
        button('−', set(() => ui.count--), ui.count <= 1, 'step'),
        el('span', {}, same ? 'Pick two different resources' : `${ratio * ui.count} ${RESOURCE_NAME[ui.give]} → ${ui.count} ${RESOURCE_NAME[ui.get]}`),
        button('+', set(() => ui.count++), ui.count >= most, 'step')),
      button('Trade with bank', () => send({ type: 'bankTrade', give: ui.give, get: ui.get, count: ui.count }), !main || same || most < 1, 'primary'));
  } else {
    // Cards spent since the offer was drafted can no longer be offered.
    for (const r of RESOURCES) if (ui.offerGive[r]) ui.offerGive[r] = Math.min(ui.offerGive[r]!, hand[r]);
    const clash = RESOURCES.some((r) => ui.offerGive[r] && ui.offerWant[r]);
    const ready = handSize(ui.offerGive) > 0 && handSize(ui.offerWant) > 0 && !clash;
    const left = MAX_OFFERS_PER_TURN - view.offersThisTurn;
    body.push(
      counters('You give', ui.offerGive, (r) => hand[r]),
      counters('You want', ui.offerWant, () => 19),
      el('div', { className: 'deal' },
        button('Clear', set(() => { ui.offerGive = {}; ui.offerWant = {}; })),
        button(clash ? 'Same resource on both sides' : main ? `Offer to players (${left} left)` : 'Offer to players',
          () => send({ type: 'offerTrade', give: ui.offerGive, want: ui.offerWant }), !main || !ready || left < 1, 'primary')));
  }

  for (const offer of view.offers) {
    const text = `${view.players[offer.from].name} gives ${cost(offer.give)} for ${cost(offer.want)}`;
    if (offer.from === view.you) body.push(el('div', { className: 'offer' }, `Waiting: ${text}`, button('Withdraw', () => send({ type: 'cancelTrade', offerId: offer.id }))));
    else if (!offer.declined.includes(view.you)) body.unshift(el('div', { className: 'offer' }, text,
      button('Accept', () => send({ type: 'respondTrade', offerId: offer.id, accept: true }), RESOURCES.some((r) => hand[r] < (offer.want[r] ?? 0))),
      button('Decline', () => send({ type: 'respondTrade', offerId: offer.id, accept: false }))));
  }

  return el('section', { className: 'trade' }, el('div', { className: 'tabs' }, tab('bank', 'Bank'), tab('players', 'Players')), ...body);
}
