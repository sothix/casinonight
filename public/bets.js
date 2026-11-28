// CasinoNight - every bet on a double-zero layout. Shared by the server (checking bets, working out
// payouts) and the pages (drawing the felt, finding the bet a tap is on), so it has no DOM in it.

export const DZ = 37; // "00"
export const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const lbl = (n) => (n === DZ ? '00' : String(n));
export const colorOf = (n) => (n === 0 || n === DZ ? 'green' : RED.has(n) ? 'red' : 'black');
export const round2 = (v) => Math.round(v * 100) / 100;
export const isPocket = (n) => Number.isInteger(n) && n >= 0 && n <= DZ;
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

// the double-zero wheel, clockwise from 0
export const WHEEL = [0, 28, 9, 26, 30, 11, 7, 20, 32, 17, 5, 22, 34, 15, 3, 24, 36, 13, 1, DZ, 27, 10, 25, 29, 12, 8, 19, 31, 18, 6, 21, 33, 16, 4, 23, 35, 14, 2];

// ---------------------------------------------------------------- layout geometry (SVG units)
// Landscape: 0 / 00 on the left, 3-6-9…36 along the top row, 1-4-7…34 along the bottom row next to the
// dozens, "2 to 1" columns on the right. (The phone draws the same board turned a quarter turn.)
export const ZW = 100, CW = 100, CH = 110, DH = 90;
export const GX = ZW, G12 = GX + 12 * CW, GRID_H = 3 * CH;
export const BOARD_W = G12 + CW, BOARD_H = GRID_H + 2 * DH;
export const S = 26; // thickness of a split / street hot strip
export const K = 34; // size of a corner / six line / trio hot square
export const CHEV = -14; // the zero box's pointed left edge
export const numAt = (c, r) => 3 * c + 3 - r; // c = 0..11 left to right, r = 0..2 top to bottom

export function cellRect(n) {
	const c = Math.floor((n - 1) / 3), r = 3 * c + 3 - n;
	return { x: GX + c * CW, y: r * CH, w: CW, h: CH };
}

// ---------------------------------------------------------------- the bets
export const ODDS = { straight: 35, split: 17, street: 11, trio: 11, corner: 8, five: 6, line: 5, column: 2, dozen: 2, even: 1 };
export const BETS = [];
export const BET = {};
const rc = (cx, cy, w, h) => ({ x: cx - w / 2, y: cy - h / 2, w, h });

function add(type, id, nums, name, cx, cy, hot, z) {
	const b = { type, id, nums, name, cx, cy, hot, z, odds: ODDS[type], outside: type === 'column' || type === 'dozen' || type === 'even' };
	BETS.push(b);
	BET[id] = b;
}

for (let c = 0; c < 12; c++)
	for (let r = 0; r < 3; r++) {
		const n = numAt(c, r), x = GX + c * CW, y = r * CH;
		add('straight', 'n' + n, [n], 'Straight ' + n, x + CW / 2, y + CH / 2, { x, y, w: CW, h: CH }, 0);
	}
add('straight', 'n00', [DZ], 'Straight 00', ZW / 2, GRID_H / 4, { x: CHEV, y: 0, w: ZW - CHEV, h: GRID_H / 2 }, 0);
add('straight', 'n0', [0], 'Straight 0', ZW / 2, (GRID_H * 3) / 4, { x: CHEV, y: GRID_H / 2, w: ZW - CHEV, h: GRID_H / 2 }, 0);

[[2, 1, 'Column 1–34'], [1, 2, 'Column 2–35'], [0, 3, 'Column 3–36']].forEach(([r, k, name]) => {
	const nums = range(1, 36).filter((n) => n % 3 === k % 3);
	add('column', 'col' + k, nums, name, G12 + CW / 2, r * CH + CH / 2, { x: G12, y: r * CH, w: CW, h: CH }, 0);
});
['1st 12', '2nd 12', '3rd 12'].forEach((name, d) => {
	const x = GX + d * 4 * CW;
	add('dozen', 'doz' + (d + 1), range(12 * d + 1, 12 * d + 12), name, x + 2 * CW, GRID_H + DH / 2, { x, y: GRID_H, w: 4 * CW, h: DH }, 0);
});
[
	['low', '1 to 18', (n) => n <= 18],
	['even', 'Even', (n) => n % 2 === 0],
	['red', 'Red', (n) => RED.has(n)],
	['black', 'Black', (n) => !RED.has(n)],
	['odd', 'Odd', (n) => n % 2 === 1],
	['high', '19 to 36', (n) => n >= 19]
].forEach(([id, name, f], k) => {
	const x = GX + k * 2 * CW;
	add('even', id, range(1, 36).filter(f), name, x + CW, GRID_H + DH * 1.5, { x, y: GRID_H + DH, w: 2 * CW, h: DH }, 0);
});

// splits across (same row) and up/down (same column)
for (let c = 0; c < 11; c++)
	for (let r = 0; r < 3; r++) {
		const a = numAt(c, r), b = numAt(c + 1, r), cx = GX + (c + 1) * CW, cy = r * CH + CH / 2;
		add('split', `s${a}-${b}`, [a, b], `Split ${a}/${b}`, cx, cy, rc(cx, cy, S, CH), 1);
	}
for (let c = 0; c < 12; c++)
	for (let r = 0; r < 2; r++) {
		const a = numAt(c, r + 1), b = numAt(c, r), cx = GX + c * CW + CW / 2, cy = (r + 1) * CH;
		add('split', `s${a}-${b}`, [a, b], `Split ${a}/${b}`, cx, cy, rc(cx, cy, CW, S), 1);
	}
// streets sit on the line between the bottom row and the dozens
for (let c = 0; c < 12; c++) {
	const a = 3 * c + 1, cx = GX + c * CW + CW / 2;
	add('street', 'st' + a, [a, a + 1, a + 2], `Street ${a}–${a + 2}`, cx, GRID_H, rc(cx, GRID_H, CW, S), 1);
}
// the zeros
add('split', 's0-00', [0, DZ], 'Split 0/00', ZW / 2, GRID_H / 2, { x: CHEV, y: GRID_H / 2 - S / 2, w: ZW - CHEV, h: S }, 1);
add('split', 's00-3', [DZ, 3], 'Split 00/3', ZW, CH / 2, rc(ZW, CH / 2, S, CH), 1);
add('split', 's00-2', [DZ, 2], 'Split 00/2', ZW, CH * 1.25, rc(ZW, CH * 1.25, S, CH / 2), 1);
add('split', 's0-2', [0, 2], 'Split 0/2', ZW, CH * 1.75, rc(ZW, CH * 1.75, S, CH / 2), 1);
add('split', 's0-1', [0, 1], 'Split 0/1', ZW, CH * 2.5, rc(ZW, CH * 2.5, S, CH), 1);
// corners, six lines, trios, top line
for (let c = 0; c < 11; c++)
	for (let r = 0; r < 2; r++) {
		const nums = [numAt(c, r), numAt(c + 1, r), numAt(c, r + 1), numAt(c + 1, r + 1)].sort((a, b) => a - b);
		const cx = GX + (c + 1) * CW, cy = (r + 1) * CH;
		add('corner', 'c' + nums.join('-'), nums, 'Corner ' + nums.join('/'), cx, cy, rc(cx, cy, K, K), 2);
	}
for (let c = 0; c < 11; c++) {
	const a = 3 * c + 1, cx = GX + (c + 1) * CW;
	add('line', 'l' + a, range(a, a + 5), `Six line ${a}–${a + 5}`, cx, GRID_H, rc(cx, GRID_H, K, K), 2);
}
add('trio', 't00-2-3', [DZ, 2, 3], 'Trio 00/2/3', ZW, CH, rc(ZW, CH, K, K), 2);
add('trio', 't0-00-2', [0, DZ, 2], 'Trio 0/00/2', ZW, CH * 1.5, rc(ZW, CH * 1.5, K, K), 2);
add('trio', 't0-1-2', [0, 1, 2], 'Trio 0/1/2', ZW, CH * 2, rc(ZW, CH * 2, K, K), 2);
add('five', 'five', [0, DZ, 1, 2, 3], 'Top line 0/00/1/2/3', ZW, GRID_H, rc(ZW, GRID_H, K, K), 2);

export const DRAW = BETS.slice().sort((a, b) => a.z - b.z); // chips drawn bottom → top
export const HIT = DRAW.slice().reverse(); // taps tested top → bottom

/** [big line, small line] for a winning number */
export function describe(n) {
	if (n === 0 || n === DZ) return ['GREEN', 'Every outside bet loses'];
	return [
		[RED.has(n) ? 'RED' : 'BLACK', n % 2 ? 'ODD' : 'EVEN', n <= 18 ? '1–18' : '19–36'].join(' · '),
		['1st', '2nd', '3rd'][Math.floor((n - 1) / 12)] + ' 12 · Column ' + ['1–34', '2–35', '3–36'][(n - 1) % 3]
	];
}
