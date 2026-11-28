// Three Card Poker for CasinoNight: one shared table against one dealer (like blackjack). Each player
// puts down an Ante and/or the Pair Plus side bet, gets three cards, and decides at the same time as
// everyone else: Play (put down the same again as the Ante) or Fold (lose the Ante, and the Pair Plus).
// An Ante only goes down if the money to Play it is left over, and that money stays kept back (from the
// other bets here and from roulette and blackjack) until the player decides.
//
// The dealer needs Queen high or better to qualify. Dealer doesn't qualify: the Ante pays 1 to 1 and the
// Play bet comes back. Dealer qualifies: the better hand wins (Ante and Play 1 to 1 each), a tie pushes.
// Ante bonus (whatever the dealer has, if you played): straight 1, three of a kind 4, straight flush 5 to 1.
// Pair Plus (your hand alone): pair 1, flush 4, straight 6, three of a kind 30, straight flush 40 to 1.
// Time up: a hand still undecided is played by the book (Queen-6-4 or better), otherwise folded.
//
// A hand: betting (the countdown starts with the first bet) -> deciding -> reveal (the dealer's cards,
// turned over one by one) -> result -> the next hand. A fresh 52-card deck, shuffled by the server, every
// hand; the dealer's cards never leave the server until they're turned over.
import crypto from 'node:crypto';
import { pokerHand, comparePoker, dealerQualifies, playByTheBook, PAIR_PLUS, ANTE_BONUS, cardName } from './public/cards.js';
import { round2 } from './public/bets.js';

export const REVEAL_STEP = 700; // ms between the dealer's cards being turned over
const DEAL_CARD_MS = 140; // the TV deals the cards out this fast
// one 52-card deck a hand: three cards each and three for the dealer, so 16 players at most
export const MAX_SEATS = 16;
const FULL = `The poker table is full — ${MAX_SEATS} players a hand. Bet on the next one`;

export const newPk = (no) => ({ no, phase: 'betting', bets: {}, actions: {}, closesAt: null, seats: null, dealer: null, dealtAt: null, dealMs: 0, turnEndsAt: null, revealAt: null, resolveAt: null, resolvedAt: null, results: null });

/**
 * ctx: { state() (.pk, .pkLast, .game, .settings), player(id), money(v), log(text), fail(status, message),
 * changed(), onSettled() }
 */
export function createPoker(ctx) {
	const S = () => ctx.state(), P = () => S().pk, fail = ctx.fail;
	let timer = null, deck = [], stacked = [];
	function shuffle() {
		deck = [];
		for (let c = 0; c < 52; c++) deck.push(c);
		for (let i = deck.length - 1; i > 0; i--) {
			const j = crypto.randomInt(i + 1);
			[deck[i], deck[j]] = [deck[j], deck[i]];
		}
	}
	const draw = () => (stacked.length ? stacked.shift() : deck.pop());

	function schedule() {
		clearTimeout(timer);
		timer = null;
		const k = P(), g = S().game;
		let at = null, run = null;
		if (k.phase === 'betting' && k.closesAt) [at, run] = [k.closesAt, deal];
		else if (k.phase === 'deciding') [at, run] = [k.turnEndsAt, timeUp];
		else if (k.phase === 'reveal') [at, run] = [k.resolveAt, settle];
		else if (k.phase === 'result' && !g.closing && !g.ended) [at, run] = [k.resolvedAt + S().settings.pkResultSeconds * 1000, next];
		if (run)
			timer = setTimeout(() => {
				run();
				ctx.changed();
			}, Math.max(0, at - Date.now()));
	}

	// ---------------------------------------------------------------- betting
	function shut() {
		const g = S().game;
		if (g.ended) return 'The round is over — wait for the next one';
		if (g.closing) return "Time's up — no more bets";
		if (P().phase !== 'betting') return 'Wait for the next hand';
		return null;
	}
	function startCountdown() {
		const k = P(), g = S().game;
		if (k.phase !== 'betting' || k.closesAt || !Object.keys(k.bets).length) return;
		k.closesAt = Date.now() + S().settings.pkBetSeconds * 1000;
		if (g.endsAt && k.closesAt > g.endsAt) k.closesAt = Math.max(g.endsAt, Date.now() + 3000);
		schedule();
	}
	function add(pid, spot, amount) {
		const k = P(), p = ctx.player(pid);
		p.balance = round2(p.balance - amount);
		const b = (k.bets[pid] ??= { ante: 0, pair: 0 });
		b[spot] = round2(b[spot] + amount);
		(k.actions[pid] ??= []).push([spot, amount]);
	}
	// the Play bet's money, kept back from the moment the Ante goes down until the player decides, so an
	// Ante can always be played (the server's roulette and blackjack can't spend it either)
	function heldBack(pid) {
		const k = P();
		if (k.phase === 'betting') return k.bets[pid]?.ante || 0;
		const s = k.phase === 'deciding' ? k.seats?.[pid] : null;
		return s && s.decision == null ? s.ante : 0;
	}
	function takeBack(pid, spot, amount) {
		const k = P(), b = k.bets[pid], p = ctx.player(pid);
		if (!b || !(b[spot] > 0)) return 0;
		const back = amount == null ? b[spot] : Math.min(amount, b[spot]);
		b[spot] = round2(b[spot] - back);
		if (!(b.ante > 0) && !(b.pair > 0)) delete k.bets[pid];
		if (p) p.balance = round2(p.balance + back);
		return back;
	}

	// ---------------------------------------------------------------- the deal and the decisions
	function deal() {
		const k = P();
		if (k.phase !== 'betting') return;
		const bettors = Object.keys(k.bets).filter((pid) => ctx.player(pid) && (k.bets[pid].ante > 0 || k.bets[pid].pair > 0));
		// never more players than one deck can deal (betting stops at MAX_SEATS): anyone past that gets their bet back
		const pids = bettors.slice(0, MAX_SEATS);
		for (const pid of bettors.slice(MAX_SEATS)) {
			takeBack(pid, 'ante', null);
			takeBack(pid, 'pair', null);
		}
		k.closesAt = null;
		if (!pids.length) return schedule();
		shuffle();
		k.seats = {};
		for (const pid of pids) {
			const b = k.bets[pid];
			k.seats[pid] = { cards: [], ante: b.ante, pair: b.pair, play: 0, decision: b.ante > 0 ? null : 'none', auto: false };
		}
		// three rounds: a card each, then one for the dealer
		const dealer = { cards: [] };
		for (let r = 0; r < 3; r++) {
			for (const pid of pids) k.seats[pid].cards.push(draw());
			dealer.cards.push(draw());
		}
		k.dealer = dealer;
		k.dealtAt = Date.now();
		k.dealMs = Math.min(3000, 3 * (pids.length + 1) * DEAL_CARD_MS) + 300;
		S().pkLast ??= {};
		for (const pid of pids) S().pkLast[pid] = { ante: k.bets[pid].ante, pair: k.bets[pid].pair };
		k.phase = 'deciding';
		k.turnEndsAt = k.dealtAt + k.dealMs + S().settings.pkTurnSeconds * 1000;
		if (allDecided()) return reveal(); // Pair Plus only: nothing to decide
		schedule();
	}
	const allDecided = () => Object.values(P().seats).every((s) => s.decision != null);
	function decide(pid, play) {
		const k = P();
		if (k.phase !== 'deciding') throw fail(409, k.phase === 'betting' ? "The cards aren't dealt yet" : 'Too late — the dealer is turning the cards over');
		const seat = k.seats[pid];
		if (!seat) throw fail(409, "You're not in this hand");
		if (seat.decision != null) throw fail(409, seat.decision === 'none' ? 'Your Pair Plus needs no decision' : 'You already decided');
		if (play) {
			const p = ctx.player(pid);
			if (seat.ante > p.balance + 1e-9) throw fail(409, `Playing needs ${ctx.money(seat.ante)} — you have ${ctx.money(p.balance)}`);
			p.balance = round2(p.balance - seat.ante);
			seat.play = seat.ante;
			seat.decision = 'play';
		} else seat.decision = 'fold';
		if (allDecided()) reveal();
	}
	function timeUp() {
		const k = P();
		if (k.phase !== 'deciding') return;
		for (const [pid, seat] of Object.entries(k.seats)) {
			if (seat.decision != null) continue;
			const p = ctx.player(pid), book = playByTheBook(pokerHand(seat.cards));
			seat.auto = true;
			if (book && p && seat.ante <= p.balance + 1e-9) {
				p.balance = round2(p.balance - seat.ante);
				seat.play = seat.ante;
				seat.decision = 'play';
			} else seat.decision = 'fold';
		}
		reveal();
	}

	// ---------------------------------------------------------------- the dealer, the payouts
	function reveal() {
		const k = P();
		k.phase = 'reveal';
		k.revealAt = Math.max(Date.now(), k.dealtAt + k.dealMs) + 400;
		k.resolveAt = k.revealAt + 3 * REVEAL_STEP + 600;
		schedule();
	}
	function settle() {
		const k = P(), g = S().game;
		if (k.phase !== 'reveal') return;
		const dh = pokerHand(k.dealer.cards), q = dealerQualifies(dh), lines = [];
		k.results = {};
		for (const [pid, seat] of Object.entries(k.seats)) {
			const p = ctx.player(pid), ph = pokerHand(seat.cards), folded = seat.decision === 'fold';
			const staked = round2(seat.ante + seat.pair + seat.play);
			let back = 0, outcome = null, bonus = 0, pairPays = 0;
			if (seat.pair > 0 && !folded && PAIR_PLUS[ph.cat]) {
				pairPays = PAIR_PLUS[ph.cat];
				back += seat.pair * (pairPays + 1);
			}
			if (seat.ante > 0) {
				if (folded) outcome = 'fold';
				else {
					if (ANTE_BONUS[ph.cat]) {
						bonus = ANTE_BONUS[ph.cat];
						back += seat.ante * bonus;
					}
					if (!q) {
						outcome = 'noqualify';
						back += seat.ante * 2 + seat.play; // the Ante wins, the Play bet comes back
					} else {
						const c = comparePoker(ph, dh);
						outcome = c > 0 ? 'win' : c === 0 ? 'push' : 'lose';
						if (c > 0) back += (seat.ante + seat.play) * 2;
						else if (c === 0) back += seat.ante + seat.play;
					}
				}
			}
			back = round2(back);
			if (p) p.balance = round2(p.balance + back);
			const net = round2(back - staked);
			k.results[pid] = { staked, back, net, outcome, hand: ph.name, cat: ph.cat, bonus, pairPays, pairLost: seat.pair > 0 && !pairPays };
			if (p) p.last = { game: 'pk', net, at: Date.now() };
			if (p && net > (g.biggestWin?.amount || 0)) g.biggestWin = { id: p.id, name: p.name, amount: net, game: 'pk' };
			const what = [ph.name.toLowerCase(), seat.ante > 0 ? (folded ? 'folded' : `played, ${outcome === 'noqualify' ? 'ante wins' : outcome}`) : null, bonus ? `ante bonus ${bonus} to 1` : null, seat.pair > 0 ? (pairPays ? `pair plus ${pairPays} to 1` : 'pair plus lost') : null, seat.auto ? 'time ran out' : null].filter(Boolean).join(', ');
			lines.push(`${p ? p.name : '?'} ${net >= 0 ? '+' : '−'}${ctx.money(Math.abs(net))} (${seat.cards.map(cardName).join('')} ${what})`);
		}
		k.phase = 'result';
		k.resolvedAt = Date.now();
		ctx.log(`Three Card Poker hand ${k.no}: the dealer ${k.dealer.cards.map(cardName).join('')} ${dh.name.toLowerCase()}${q ? '' : ' (doesn\'t qualify)'} · ${lines.join(' · ')}`);
		schedule();
		ctx.onSettled();
	}
	function next() {
		const k = P(), g = S().game;
		if (k.phase !== 'result' || g.closing || g.ended) return;
		S().pk = newPk(k.no + 1);
		schedule();
	}

	// ---------------------------------------------------------------- a player's moves
	function play(pid, action, body) {
		const k = P();
		if (action === 'play' || action === 'fold') return decide(pid, action === 'play');
		const why = shut();
		if (why) throw fail(409, why);
		if (action === 'bet') {
			const spot = body.spot === 'pair' ? 'pair' : body.spot === 'ante' ? 'ante' : null, amount = Number(body.amount), p = ctx.player(pid);
			if (!spot) throw fail(400, 'Ante or Pair Plus?');
			if (!S().settings.denoms.includes(amount)) throw fail(400, 'Pick one of the chip values');
			if (amount > p.balance + 1e-9) throw fail(409, `Not enough left: ${ctx.money(p.balance)}`);
			// the Ante, this chip included, must still be there to Play: 50 Ante + 5 Pair Plus needs 50 more left over
			const held = round2((k.bets[pid]?.ante || 0) + (spot === 'ante' ? amount : 0));
			if (amount + held > p.balance + 1e-9) throw fail(409, `You need ${ctx.money(held)} left over to Play — that chip would leave ${ctx.money(round2(p.balance - amount))}`);
			if (!k.bets[pid] && Object.keys(k.bets).length >= MAX_SEATS) throw fail(409, FULL);
			add(pid, spot, amount);
			return startCountdown();
		}
		if (action === 'undo') {
			const last = (k.actions[pid] || []).pop();
			if (!last) throw fail(409, 'Nothing to undo');
			return void takeBack(pid, last[0], last[1]);
		}
		if (action === 'clear') {
			const back = takeBack(pid, 'ante', null) + takeBack(pid, 'pair', null);
			if (!back) throw fail(409, 'No bet to clear');
			k.actions[pid] = [];
			return;
		}
		if (action === 'repeat') {
			const last = S().pkLast?.[pid], p = ctx.player(pid);
			if (!last) throw fail(409, 'No bet to repeat yet');
			const total = round2(last.ante + last.pair), held = round2((k.bets[pid]?.ante || 0) + last.ante), need = round2(total + held);
			if (need > p.balance + 1e-9) throw fail(409, `Repeating needs ${ctx.money(need)}${held > 0 ? ` (with ${ctx.money(held)} left over to Play)` : ''} — you have ${ctx.money(p.balance)}`);
			if (!k.bets[pid] && Object.keys(k.bets).length >= MAX_SEATS) throw fail(409, FULL);
			if (last.ante > 0) add(pid, 'ante', last.ante);
			if (last.pair > 0) add(pid, 'pair', last.pair);
			return startCountdown();
		}
		throw fail(404, 'Not found');
	}

	// ---------------------------------------------------------------- the admin, the round of the night
	function stakeOf(pid) {
		const k = P();
		if (k.phase === 'result') return 0;
		if (k.phase === 'betting') return k.bets[pid] ? round2(k.bets[pid].ante + k.bets[pid].pair) : 0;
		const s = k.seats?.[pid];
		return s ? round2(s.ante + s.pair + s.play) : 0;
	}
	function voidHand() {
		const k = P();
		if (k.phase === 'result') throw fail(409, 'This hand is already paid out');
		for (const pid of new Set([...Object.keys(k.bets), ...Object.keys(k.seats || {})])) {
			const p = ctx.player(pid), back = stakeOf(pid);
			if (p) p.balance = round2(p.balance + back);
		}
		ctx.log(`Three Card Poker hand ${k.no} cancelled: every bet went back`);
		S().pk = newPk(k.no + 1);
		schedule();
		ctx.onSettled();
	}
	function admin(action) {
		const k = P();
		if (action === 'deal') {
			if (k.phase !== 'betting') throw fail(409, 'The cards are already out');
			if (!Object.keys(k.bets).length) throw fail(409, 'Nobody has bet yet');
			deal();
		} else if (action === 'void') voidHand();
		else throw fail(404, 'Not found');
	}
	function timeUpRound() {
		const k = P();
		if (k.phase === 'betting' && Object.keys(k.bets).length) deal();
		schedule();
	}
	const idle = () => {
		const k = P();
		return k.phase === 'result' || (k.phase === 'betting' && !Object.keys(k.bets).length);
	};
	function reset() {
		S().pk = newPk(P().no + 1);
		schedule();
	}
	function removePlayer(pid) {
		const k = P(), p = ctx.player(pid), back = stakeOf(pid);
		if (p && back) p.balance = round2(p.balance + back);
		delete k.bets[pid];
		delete k.actions[pid];
		if (k.seats?.[pid] && k.phase !== 'result') {
			delete k.seats[pid];
			if (!Object.keys(k.seats).length) {
				S().pk = newPk(k.no + 1);
				schedule();
			} else if (k.phase === 'deciding' && allDecided()) reveal();
		}
		if (S().pkLast) delete S().pkLast[pid];
	}

	function view() {
		const k = P(), g = S().game, shown = k.phase === 'reveal' || k.phase === 'result';
		return {
			no: k.no,
			phase: k.phase,
			bets: k.bets,
			closesAt: k.closesAt,
			dealtAt: k.dealtAt,
			dealMs: k.dealMs,
			turnEndsAt: k.phase === 'deciding' ? k.turnEndsAt : null,
			revealAt: k.revealAt,
			resolveAt: k.resolveAt,
			resolvedAt: k.resolvedAt,
			step: REVEAL_STEP,
			// the dealer's cards stay face down (and secret) until everyone has decided
			dealer: k.dealer ? { cards: shown ? k.dealer.cards : [null, null, null] } : null,
			seats: k.seats ? Object.fromEntries(Object.entries(k.seats).map(([pid, s]) => [pid, { cards: s.cards, ante: s.ante, pair: s.pair, play: s.play, decision: s.decision, auto: s.auto }])) : null,
			results: k.phase === 'result' ? k.results : null,
			closed: !!(g.closing || g.ended)
		};
	}
	const meFor = (pid) => {
		const k = P();
		return { canUndo: k.phase === 'betting' && !!(k.actions[pid] || []).length, canRepeat: !!S().pkLast?.[pid] };
	};
	return { schedule, play, admin, view, meFor, stakeOf, heldBack, idle, timeUp: timeUpRound, reset, removePlayer, stack: (cards) => (stacked = cards.slice()) };
}
