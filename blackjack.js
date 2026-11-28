// Blackjack for CasinoNight: one shared table against one dealer. Everyone bets in the same hand and
// plays their own cards at the same time on their phone; the TV shows every seat.
//
// Rules: 6 decks (a fresh shoe once three quarters are dealt), the dealer stands on soft 17, blackjack pays
// 3 to 2, double on any first two cards (after a split too), split pairs up to 4 hands (split Aces get one
// card each), insurance when the dealer shows an Ace (pays 2 to 1). No surrender. The dealer peeks for
// blackjack, so nobody plays a hand the dealer has already won.
//
// A hand: betting (the countdown starts with the first bet) -> [insurance, if the dealer shows an Ace] ->
// playing (everyone at once, with a time limit; time up = stand) -> dealer (the hole card, then the dealer
// draws, shown card by card) -> result -> the next hand.
//
// The server deals everything: the shoe and the dealer's face-down card never leave it until they're played.
import crypto from 'node:crypto';
import { handValue, isBlackjack, pointsOf, cardName } from './public/cards.js';
import { round2 } from './public/bets.js';

export const DECKS = 6;
export const DEALER_STEP = 900; // ms between the dealer's cards being shown
const INSURANCE_MS = 10000; // to decide on insurance
const DEAL_CARD_MS = 220; // the TV deals the cards out one by one this fast

export const newBj = (no) => ({ no, phase: 'betting', bets: {}, actions: {}, closesAt: null, seats: null, dealer: null, dealtAt: null, dealMs: 0, insuranceEndsAt: null, turnEndsAt: null, dealerAt: null, resolveAt: null, resolvedAt: null, results: null });

/**
 * ctx: { state() (the server's whole state: .bj, .bjShoe, .bjLast, .game, .settings), player(id), money(v),
 * log(text), fail(status, message), free(id) (what they can spend here: a poker Ante keeps its Play money back),
 * heldNote(id) (says so in a message), changed(), onSettled() (a hand paid out: the night's round may be over) }
 */
export function createBlackjack(ctx) {
	const S = () => ctx.state(), B = () => S().bj, fail = ctx.fail;
	const free = (pid) => (ctx.free ? ctx.free(pid) : ctx.player(pid).balance), note = (pid) => (ctx.heldNote ? ctx.heldNote(pid) : '');
	let timer = null;
	let stacked = []; // tests only: the next cards to deal

	// ---------------------------------------------------------------- the shoe
	function freshShoe() {
		const cards = [];
		for (let d = 0; d < DECKS; d++) for (let c = 0; c < 52; c++) cards.push(c);
		for (let i = cards.length - 1; i > 0; i--) {
			const j = crypto.randomInt(i + 1);
			[cards[i], cards[j]] = [cards[j], cards[i]];
		}
		S().bjShoe = { cards, pos: 0 };
	}
	function draw() {
		if (stacked.length) return stacked.shift();
		if (!S().bjShoe || S().bjShoe.pos >= S().bjShoe.cards.length) freshShoe();
		const sh = S().bjShoe;
		return sh.cards[sh.pos++];
	}

	// ---------------------------------------------------------------- timers
	function schedule() {
		clearTimeout(timer);
		timer = null;
		const b = B(), g = S().game;
		let at = null, run = null;
		if (b.phase === 'betting' && b.closesAt) [at, run] = [b.closesAt, deal];
		else if (b.phase === 'insurance') [at, run] = [b.insuranceEndsAt, endInsurance];
		else if (b.phase === 'playing') [at, run] = [b.turnEndsAt, timeUpTurns];
		else if (b.phase === 'dealer') [at, run] = [b.resolveAt, settle];
		else if (b.phase === 'result' && !g.closing && !g.ended) [at, run] = [b.resolvedAt + ctx.state().settings.bjResultSeconds * 1000, next];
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
		if (B().phase !== 'betting') return 'Wait for the next hand';
		return null;
	}
	function startCountdown() {
		const b = B(), g = S().game;
		if (b.phase !== 'betting' || b.closesAt || !Object.keys(b.bets).length) return;
		b.closesAt = Date.now() + S().settings.bjBetSeconds * 1000;
		if (g.endsAt && b.closesAt > g.endsAt) b.closesAt = Math.max(g.endsAt, Date.now() + 3000); // the round's end comes first
		schedule();
	}
	function addBet(pid, amount) {
		const b = B(), p = ctx.player(pid);
		p.balance = round2(p.balance - amount);
		b.bets[pid] = round2((b.bets[pid] || 0) + amount);
		(b.actions[pid] ??= []).push(amount);
	}
	function takeBack(pid, amount) {
		const b = B(), p = ctx.player(pid), had = b.bets[pid] || 0, back = amount == null ? had : Math.min(amount, had);
		if (!(back > 0)) return 0;
		b.bets[pid] = round2(had - back);
		if (!(b.bets[pid] > 0)) delete b.bets[pid];
		if (p) p.balance = round2(p.balance + back);
		return back;
	}

	// ---------------------------------------------------------------- the deal
	function deal() {
		const b = B();
		if (b.phase !== 'betting') return;
		const pids = Object.keys(b.bets).filter((pid) => b.bets[pid] > 0 && ctx.player(pid));
		b.closesAt = null;
		if (!pids.length) return schedule(); // everyone took their chips back: wait for the next first bet
		if (!S().bjShoe || S().bjShoe.pos > S().bjShoe.cards.length * 0.75) freshShoe();
		b.seats = {};
		for (const pid of pids) b.seats[pid] = { hands: [{ cards: [], bet: b.bets[pid], doubled: false, done: false, split: false, splitAces: false, natural: false }], insurance: null };
		const dealer = { cards: [], revealed: false };
		// one card each, the dealer's face-up card, a second card each, the dealer's face-down card
		for (const pid of pids) b.seats[pid].hands[0].cards.push(draw());
		dealer.cards.push(draw());
		for (const pid of pids) b.seats[pid].hands[0].cards.push(draw());
		dealer.cards.push(draw());
		b.dealer = dealer;
		b.dealtAt = Date.now();
		b.dealMs = Math.min(3200, 2 * (pids.length + 1) * DEAL_CARD_MS) + 300;
		for (const seat of Object.values(b.seats)) {
			const h = seat.hands[0];
			if (isBlackjack(h.cards)) h.done = h.natural = true;
		}
		S().bjLast ??= {};
		for (const pid of pids) S().bjLast[pid] = b.bets[pid];
		const up = pointsOf(dealer.cards[0]);
		if (up === 1) {
			b.phase = 'insurance';
			b.insuranceEndsAt = b.dealtAt + b.dealMs + INSURANCE_MS;
			return schedule();
		}
		if (up === 10 && isBlackjack(dealer.cards)) return dealerTurn(); // the dealer peeks: blackjack, nothing to play
		startPlaying();
	}
	function endInsurance() {
		const b = B();
		if (b.phase !== 'insurance') return;
		for (const seat of Object.values(b.seats)) if (seat.insurance == null) seat.insurance = 0;
		if (isBlackjack(b.dealer.cards)) return dealerTurn(); // insurance pays
		startPlaying();
	}
	function startPlaying() {
		const b = B();
		b.phase = 'playing';
		b.turnEndsAt = Math.max(Date.now(), b.dealtAt + b.dealMs) + S().settings.bjTurnSeconds * 1000;
		if (allDone()) return dealerTurn(); // everyone has blackjack
		schedule();
	}
	const allDone = () => Object.values(B().seats).every((s) => s.hands.every((h) => h.done));
	function timeUpTurns() {
		const b = B();
		if (b.phase !== 'playing') return;
		for (const seat of Object.values(b.seats))
			for (const h of seat.hands)
				if (!h.done) {
					h.done = true; // time up: stand
					seat.timedOut = true;
				}
		dealerTurn();
	}

	// ---------------------------------------------------------------- the dealer
	function dealerTurn() {
		const b = B(), d = b.dealer;
		b.phase = 'dealer';
		d.revealed = true;
		b.dealerAt = Math.max(Date.now(), b.dealtAt + b.dealMs) + 400;
		// the dealer draws only if someone is still in with a hand that isn't blackjack
		const live = Object.values(b.seats).some((s) => s.hands.some((h) => !h.natural && handValue(h.cards).total <= 21));
		if (live && !isBlackjack(d.cards)) while (handValue(d.cards).total < 17) d.cards.push(draw()); // stands on soft 17
		b.resolveAt = b.dealerAt + (d.cards.length - 1) * DEALER_STEP + 700;
		schedule();
	}
	function settle() {
		const b = B(), d = b.dealer, g = S().game;
		if (b.phase !== 'dealer') return;
		const dv = handValue(d.cards).total, dBJ = isBlackjack(d.cards), lines = [];
		b.results = {};
		for (const [pid, seat] of Object.entries(b.seats)) {
			const p = ctx.player(pid);
			let staked = 0, back = 0;
			for (const h of seat.hands) {
				const v = handValue(h.cards).total;
				let out, pay;
				if (h.natural && dBJ) [out, pay] = ['push', h.bet];
				else if (h.natural) [out, pay] = ['blackjack', h.bet * 2.5]; // 3 to 2
				else if (v > 21) [out, pay] = ['bust', 0];
				else if (dBJ) [out, pay] = ['lose', 0];
				else if (dv > 21 || v > dv) [out, pay] = ['win', h.bet * 2];
				else if (v === dv) [out, pay] = ['push', h.bet];
				else [out, pay] = ['lose', 0];
				h.outcome = out;
				h.paid = round2(pay);
				staked += h.bet;
				back += pay;
			}
			if (seat.insurance > 0) {
				staked += seat.insurance;
				if (dBJ) back += seat.insurance * 3; // 2 to 1, and the insurance back
			}
			staked = round2(staked);
			back = round2(back);
			if (p) p.balance = round2(p.balance + back);
			const net = round2(back - staked);
			if (p) p.last = { game: 'bj', net, at: Date.now() }; // shown on their phone
			b.results[pid] = { staked, back, net };
			if (p && net > (g.biggestWin?.amount || 0)) g.biggestWin = { id: p.id, name: p.name, amount: net, game: 'bj' };
			const hands = seat.hands.map((h) => `${h.cards.map(cardName).join('')} ${h.natural ? 'blackjack' : handValue(h.cards).total} ${h.outcome}`).join(', ');
			lines.push(`${p ? p.name : '?'} ${net >= 0 ? '+' : '−'}${ctx.money(Math.abs(net))} (${hands}${seat.insurance > 0 ? ', insured' : ''}${seat.timedOut ? ', time ran out' : ''})`);
		}
		b.phase = 'result';
		b.resolvedAt = Date.now();
		ctx.log(`Blackjack hand ${b.no}: the dealer ${d.cards.map(cardName).join('')} ${dBJ ? 'has blackjack' : dv > 21 ? `busts (${dv})` : `stands on ${dv}`} · ${lines.join(' · ')}`);
		schedule();
		ctx.onSettled();
	}
	function next() {
		const b = B(), g = S().game;
		if (b.phase !== 'result' || g.closing || g.ended) return;
		S().bj = newBj(b.no + 1);
		schedule();
	}

	// ---------------------------------------------------------------- a player's moves
	function activeHand(pid, idx) {
		const b = B();
		if (b.phase !== 'playing') throw fail(409, b.phase === 'insurance' ? 'Insurance first' : b.phase === 'betting' ? 'The cards aren\'t dealt yet' : 'Too late — the dealer is playing');
		const seat = b.seats[pid];
		if (!seat) throw fail(409, "You're not in this hand");
		const i = seat.hands.findIndex((h) => !h.done);
		if (i < 0) throw fail(409, 'Your hand is finished');
		if (idx != null && Number(idx) !== i) throw fail(409, 'That hand is finished');
		return { seat, h: seat.hands[i], i };
	}
	function pay(pid, amount) {
		const p = ctx.player(pid);
		if (amount > free(pid) + 1e-9) throw fail(409, `That needs ${ctx.money(amount)} — you have ${ctx.money(free(pid))}${note(pid)}`);
		p.balance = round2(p.balance - amount);
	}
	function afterMove() {
		if (allDone()) dealerTurn();
	}
	function play(pid, action, body) {
		const b = B();
		if (action === 'bet') {
			const why = shut();
			if (why) throw fail(409, why);
			const amount = Number(body.amount);
			if (!S().settings.denoms.includes(amount)) throw fail(400, 'Pick one of the chip values');
			if (amount > free(pid) + 1e-9) throw fail(409, `Not enough left: ${ctx.money(free(pid))}${note(pid)}`);
			addBet(pid, amount);
			return startCountdown();
		}
		if (action === 'undo' || action === 'clear' || action === 'repeat') {
			const why = shut();
			if (why) throw fail(409, why);
			if (action === 'undo') {
				const last = (b.actions[pid] || []).pop();
				if (!last) throw fail(409, 'Nothing to undo');
				takeBack(pid, last);
			} else if (action === 'clear') {
				if (!takeBack(pid, null)) throw fail(409, 'No bet to clear');
				b.actions[pid] = [];
			} else {
				const last = S().bjLast?.[pid];
				if (!last) throw fail(409, 'No bet to repeat yet');
				if (last > free(pid) + 1e-9) throw fail(409, `Repeating needs ${ctx.money(last)} — you have ${ctx.money(free(pid))}${note(pid)}`);
				addBet(pid, last);
				startCountdown();
			}
			return;
		}
		if (action === 'insurance') {
			if (b.phase !== 'insurance') throw fail(409, 'Insurance is only when the dealer shows an Ace');
			const seat = b.seats[pid];
			if (!seat) throw fail(409, "You're not in this hand");
			if (seat.insurance != null) throw fail(409, 'You already decided');
			if (body.take) {
				const cost = round2(seat.hands[0].bet / 2);
				pay(pid, cost);
				seat.insurance = cost;
			} else seat.insurance = 0;
			if (Object.values(b.seats).every((s) => s.insurance != null)) endInsurance();
			return;
		}
		const { seat, h, i } = activeHand(pid, body.hand);
		if (action === 'hit') {
			if (h.splitAces) throw fail(409, 'Split Aces get one card each');
			h.cards.push(draw());
			if (handValue(h.cards).total >= 21) h.done = true;
		} else if (action === 'stand') h.done = true;
		else if (action === 'double') {
			if (h.cards.length !== 2 || h.splitAces) throw fail(409, 'You can double on your first two cards');
			pay(pid, h.bet);
			h.bet = round2(h.bet * 2);
			h.doubled = true;
			h.cards.push(draw());
			h.done = true;
		} else if (action === 'split') {
			if (h.cards.length !== 2 || pointsOf(h.cards[0]) !== pointsOf(h.cards[1])) throw fail(409, 'You can split a pair');
			if (seat.hands.length >= 4) throw fail(409, 'Four hands is the most');
			if (h.splitAces) throw fail(409, 'Split Aces can\'t be split again');
			pay(pid, h.bet);
			const aces = pointsOf(h.cards[0]) === 1;
			const h2 = { cards: [h.cards.pop()], bet: h.bet, doubled: false, done: false, split: true, splitAces: aces, natural: false };
			h.split = true;
			h.splitAces = aces;
			h.cards.push(draw());
			h2.cards.push(draw());
			seat.hands.splice(i + 1, 0, h2);
			for (const x of [h, h2]) if (aces || handValue(x.cards).total === 21) x.done = true;
			// another hand to play: more time for the table (half the time to play a hand, at least 10 seconds)
			const extra = Math.max(10, Math.round(S().settings.bjTurnSeconds / 2)) * 1000;
			b.turnEndsAt = Math.max(b.turnEndsAt + extra, Date.now() + extra);
			schedule();
		} else throw fail(404, 'Not found');
		afterMove();
	}

	// ---------------------------------------------------------------- the admin, the round of the night
	function stakeOf(pid) {
		const b = B();
		if (b.phase === 'result') return 0;
		if (b.phase === 'betting') return b.bets[pid] || 0;
		const seat = b.seats?.[pid];
		return seat ? round2(seat.hands.reduce((t, h) => t + h.bet, 0) + (seat.insurance > 0 ? seat.insurance : 0)) : 0;
	}
	/** every chip in this hand back to its owner, and a fresh hand */
	function voidHand(why) {
		const b = B();
		if (b.phase === 'result') throw fail(409, 'This hand is already paid out');
		for (const pid of new Set([...Object.keys(b.bets), ...Object.keys(b.seats || {})])) {
			const p = ctx.player(pid), back = stakeOf(pid);
			if (p) p.balance = round2(p.balance + back);
		}
		ctx.log(`Blackjack hand ${b.no} cancelled${why ? ` (${why})` : ''}: every bet went back`);
		S().bj = newBj(b.no + 1);
		schedule();
		ctx.onSettled();
	}
	function admin(action) {
		const b = B();
		if (action === 'deal') {
			if (b.phase !== 'betting') throw fail(409, 'The cards are already out');
			if (!Object.keys(b.bets).length) throw fail(409, 'Nobody has bet yet');
			deal();
		} else if (action === 'void') voidHand();
		else throw fail(404, 'Not found');
	}
	/** the night's round time is up: a hand with bets down is dealt now; no new hands after this one */
	function timeUp() {
		const b = B();
		if (b.phase === 'betting' && Object.keys(b.bets).length) deal();
		schedule();
	}
	const idle = () => {
		const b = B();
		return b.phase === 'result' || (b.phase === 'betting' && !Object.keys(b.bets).length);
	};
	function reset() {
		S().bj = newBj(B().no + 1);
		freshShoe();
		schedule();
	}
	function removePlayer(pid) {
		const b = B(), p = ctx.player(pid), back = stakeOf(pid);
		if (p && back) p.balance = round2(p.balance + back);
		delete b.bets[pid];
		delete b.actions[pid];
		if (b.seats?.[pid] && b.phase !== 'result') {
			delete b.seats[pid];
			if (!Object.keys(b.seats).length) {
				S().bj = newBj(b.no + 1); // nobody left at the table
				schedule();
			} else if (b.phase === 'playing') afterMove();
			else if (b.phase === 'insurance' && Object.values(b.seats).every((s) => s.insurance != null)) endInsurance(); // everyone left has answered
		}
		if (S().bjLast) delete S().bjLast[pid];
	}

	// ---------------------------------------------------------------- what the screens are sent
	function view() {
		const b = B(), d = b.dealer, g = S().game;
		return {
			no: b.no,
			phase: b.phase,
			bets: b.bets,
			closesAt: b.closesAt,
			dealtAt: b.dealtAt,
			dealMs: b.dealMs,
			insuranceEndsAt: b.phase === 'insurance' ? b.insuranceEndsAt : null,
			turnEndsAt: b.phase === 'playing' ? b.turnEndsAt : null,
			dealerAt: b.dealerAt,
			resolveAt: b.resolveAt,
			resolvedAt: b.resolvedAt,
			step: DEALER_STEP,
			// the face-down card stays a secret until the dealer turns it over
			dealer: d ? { cards: d.revealed ? d.cards : [d.cards[0], null], revealed: !!d.revealed } : null,
			seats: b.seats
				? Object.fromEntries(
						Object.entries(b.seats).map(([pid, s]) => [
							pid,
							{
								insurance: s.insurance,
								timedOut: !!s.timedOut,
								hands: s.hands.map((h) => ({ cards: h.cards, bet: h.bet, doubled: h.doubled, done: h.done, split: h.split, splitAces: h.splitAces, natural: h.natural, outcome: b.phase === 'result' ? h.outcome : null, paid: b.phase === 'result' ? h.paid : null }))
							}
						])
					)
				: null,
			results: b.phase === 'result' ? b.results : null,
			closed: !!(g.closing || g.ended)
		};
	}
	const meFor = (pid) => {
		const b = B();
		return { canUndo: b.phase === 'betting' && !!(b.actions[pid] || []).length, canRepeat: !!S().bjLast?.[pid] };
	};
	return { schedule, play, admin, view, meFor, stakeOf, idle, timeUp, reset, removePlayer, stack: (cards) => (stacked = cards.slice()) };
}
