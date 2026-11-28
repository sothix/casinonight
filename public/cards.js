// Playing cards for blackjack, shared by the server, the phones and the TV (so they all count a hand the same
// way). A card is a number 0-51: its rank is card % 13 (0 = Ace … 9 = 10, 10 = J, 11 = Q, 12 = K) and its suit
// Math.floor(card / 13) (♠ ♥ ♦ ♣). A shoe of 6 decks holds every number six times.
// Plain older JavaScript on purpose: the TV's own browser may be old (Chrome 79).
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUITS = ['♠', '♥', '♦', '♣'];
export const rankOf = (c) => c % 13;
export const suitOf = (c) => Math.floor(c / 13) % 4;
export const isRed = (c) => suitOf(c) === 1 || suitOf(c) === 2;
/** blackjack points: an Ace is 1 here (handValue makes it 11 when that doesn't bust), pictures are 10 */
export function pointsOf(c) {
	const r = c % 13;
	return r === 0 ? 1 : r >= 9 ? 10 : r + 1;
}
/** { total, soft }: soft = an Ace is counting as 11 */
export function handValue(cards) {
	let t = 0, aces = 0;
	for (let i = 0; i < cards.length; i++) {
		if (cards[i] == null) continue; // the dealer's face-down card
		const p = pointsOf(cards[i]);
		t += p;
		if (p === 1) aces++;
	}
	const soft = aces > 0 && t + 10 <= 21;
	return { total: soft ? t + 10 : t, soft: soft };
}
export const isBlackjack = (cards) => cards.length === 2 && cards[0] != null && cards[1] != null && handValue(cards).total === 21;
export const cardName = (c) => RANKS[c % 13] + SUITS[suitOf(c)];
/** "18", "soft 17", "Bust 24", "Blackjack" */
export function valueText(cards, natural) {
	if (natural || isBlackjack(cards)) return 'Blackjack';
	const v = handValue(cards);
	if (v.total > 21) return 'Bust ' + v.total;
	return (v.soft && v.total < 21 ? 'soft ' : '') + v.total;
}
/** a card as HTML (null = face down); `cls` adds classes, e.g. 'new' to deal it in */
export function cardHTML(c, cls) {
	if (c == null) return '<span class="pcard back' + (cls ? ' ' + cls : '') + '"></span>';
	const r = RANKS[c % 13], s = SUITS[suitOf(c)];
	return '<span class="pcard' + (isRed(c) ? ' red' : '') + (cls ? ' ' + cls : '') + '"><b>' + r + '<i>' + s + '</i></b><em>' + s + '</em></span>';
}
/** what a hand's result is called */
export const OUTCOME = { win: 'WIN', blackjack: 'BLACKJACK!', push: 'PUSH', lose: 'LOSE', bust: 'BUST' };

// ---------------------------------------------------------------- Three Card Poker
// Hands, best first: straight flush, three of a kind, straight, flush, pair, high card (with three cards a
// straight beats a flush). Aces are high, and A-2-3 is the lowest straight.
const VALUE_NAME = { 14: 'Ace', 13: 'King', 12: 'Queen', 11: 'Jack' };
const valueOf = (c) => (c % 13 === 0 ? 14 : (c % 13) + 1);
const named = (v) => VALUE_NAME[v] || String(v);
const plural = (v) => (VALUE_NAME[v] ? VALUE_NAME[v] + 's' : v + 's');
/** { cat: 0 (high card) … 5 (straight flush), ranks (to break a tie), name: "Pair of 8s" } */
export function pokerHand(cards) {
	const v = cards.map(valueOf).sort((a, b) => b - a);
	const flush = suitOf(cards[0]) === suitOf(cards[1]) && suitOf(cards[1]) === suitOf(cards[2]);
	let straight = v[0] - 1 === v[1] && v[1] - 1 === v[2], top = v[0];
	if (!straight && v[0] === 14 && v[1] === 3 && v[2] === 2) {
		straight = true; // A-2-3
		top = 3;
	}
	if (straight && flush) return { cat: 5, ranks: [top], name: 'Straight flush' };
	if (v[0] === v[2]) return { cat: 4, ranks: [v[0]], name: 'Three ' + plural(v[0]) };
	if (straight) return { cat: 3, ranks: [top], name: 'Straight' };
	if (flush) return { cat: 2, ranks: v, name: 'Flush' };
	if (v[0] === v[1] || v[1] === v[2]) return { cat: 1, ranks: [v[1], v[0] === v[1] ? v[2] : v[0]], name: 'Pair of ' + plural(v[1]) };
	return { cat: 0, ranks: v, name: named(v[0]) + ' high' };
}
/** > 0: a beats b, 0: a tie, < 0: b wins */
export function comparePoker(a, b) {
	if (a.cat !== b.cat) return a.cat - b.cat;
	for (let i = 0; i < a.ranks.length; i++) if (a.ranks[i] !== b.ranks[i]) return a.ranks[i] - b.ranks[i];
	return 0;
}
/** the dealer plays only with Queen high or better */
export const dealerQualifies = (h) => h.cat > 0 || h.ranks[0] >= 12;
/** the standard way to play: Queen-6-4 or better */
export const playByTheBook = (h) => h.cat > 0 || comparePoker(h, { cat: 0, ranks: [12, 6, 4] }) >= 0;
export const PAIR_PLUS = { 5: 40, 4: 30, 3: 6, 2: 4, 1: 1 }; // the hand's cat -> pays this to 1
export const ANTE_BONUS = { 5: 5, 4: 4, 3: 1 };
export const PK_OUTCOME = { win: 'WIN', lose: 'LOSE', push: 'PUSH', fold: 'FOLD', noqualify: 'ANTE WINS' };
