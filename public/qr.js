// A small QR code maker for the TV's "scan to join" code - no outside code, works offline.
// Byte mode, error correction level M, versions 1-6 (up to 106 characters: plenty for a web address).
// Follows the QR standard (ISO/IEC 18004): data + Reed-Solomon error correction, then the patterns,
// the zigzag placement and the mask that scores best.

const ECC_PER_BLOCK = [0, 10, 16, 26, 18, 24, 16]; // level M, by version
const BLOCKS = [0, 1, 1, 1, 2, 2, 4];
const MAX_VERSION = 6;

function rawModules(ver) {
	let n = (16 * ver + 128) * ver + 64;
	if (ver >= 2) {
		const a = Math.floor(ver / 7) + 2;
		n -= (25 * a - 10) * a - 55;
	}
	return n; // (version 7+ would also lose 36 for the version info)
}
const dataCodewords = (ver) => Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[ver] * BLOCKS[ver];

// ---------------------------------------------------------------- Reed-Solomon over GF(256), x^8+x^4+x^3+x^2+1
function gfMul(x, y) {
	let z = 0;
	for (let i = 7; i >= 0; i--) {
		z = (z << 1) ^ ((z >>> 7) * 0x11d);
		z ^= ((y >>> i) & 1) * x;
	}
	return z;
}
function rsDivisor(degree) {
	const r = new Array(degree).fill(0);
	r[degree - 1] = 1;
	let root = 1;
	for (let i = 0; i < degree; i++) {
		for (let j = 0; j < r.length; j++) {
			r[j] = gfMul(r[j], root);
			if (j + 1 < r.length) r[j] ^= r[j + 1];
		}
		root = gfMul(root, 2);
	}
	return r;
}
function rsRemainder(data, divisor) {
	const r = divisor.map(() => 0);
	for (const b of data) {
		const f = b ^ r.shift();
		r.push(0);
		divisor.forEach((c, i) => (r[i] ^= gfMul(c, f)));
	}
	return r;
}

// ---------------------------------------------------------------- the codewords
function codewords(text) {
	const bytes = [...new TextEncoder().encode(text)];
	let ver = 1;
	while (ver <= MAX_VERSION && 4 + 8 + bytes.length * 8 > dataCodewords(ver) * 8) ver++;
	if (ver > MAX_VERSION) throw new Error('Too long for this QR maker');
	const bits = [];
	const put = (v, n) => {
		for (let i = n - 1; i >= 0; i--) bits.push((v >>> i) & 1);
	};
	put(0b0100, 4); // byte mode
	put(bytes.length, 8); // character count (8 bits up to version 9)
	for (const b of bytes) put(b, 8);
	const cap = dataCodewords(ver) * 8;
	put(0, Math.min(4, cap - bits.length)); // terminator
	while (bits.length % 8) bits.push(0);
	for (let pad = 0xec; bits.length < cap; pad ^= 0xec ^ 0x11) put(pad, 8);
	const data = [];
	for (let i = 0; i < bits.length; i += 8) data.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));

	// split into blocks, add error correction to each, then interleave
	const nBlocks = BLOCKS[ver], eccLen = ECC_PER_BLOCK[ver], raw = Math.floor(rawModules(ver) / 8);
	const nShort = nBlocks - (raw % nBlocks), shortLen = Math.floor(raw / nBlocks), div = rsDivisor(eccLen);
	const blocks = [];
	for (let i = 0, k = 0; i < nBlocks; i++) {
		const dat = data.slice(k, k + shortLen - eccLen + (i < nShort ? 0 : 1));
		k += dat.length;
		const ecc = rsRemainder(dat, div);
		if (i < nShort) dat.push(0);
		blocks.push(dat.concat(ecc));
	}
	const out = [];
	for (let i = 0; i < blocks[0].length; i++) blocks.forEach((b, j) => (i !== shortLen - eccLen || j >= nShort) && out.push(b[i]));
	return { ver, out };
}

// ---------------------------------------------------------------- the matrix
const MASKS = [
	(x, y) => (x + y) % 2 === 0,
	(x, y) => y % 2 === 0,
	(x, y) => x % 3 === 0,
	(x, y) => (x + y) % 3 === 0,
	(x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
	(x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
	(x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
	(x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0
];

/** the QR code for `text` as rows of true (dark) / false (light) */
export function qrMatrix(text) {
	const { ver, out } = codewords(text);
	const size = ver * 4 + 17;
	const m = Array.from({ length: size }, () => new Array(size).fill(false));
	const fn = Array.from({ length: size }, () => new Array(size).fill(false));
	const set = (x, y, dark) => {
		m[y][x] = dark;
		fn[y][x] = true;
	};
	// timing lines, finders (with their light separators), alignment patterns
	for (let i = 0; i < size; i++) {
		set(6, i, i % 2 === 0);
		set(i, 6, i % 2 === 0);
	}
	for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]])
		for (let dy = -4; dy <= 4; dy++)
			for (let dx = -4; dx <= 4; dx++) {
				const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
				if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
			}
	if (ver >= 2) {
		const n = Math.floor(ver / 7) + 2, step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2, pos = [6];
		for (let p = size - 7; pos.length < n; p -= step) pos.splice(1, 0, p);
		for (let i = 0; i < n; i++)
			for (let j = 0; j < n; j++) {
				if ((i === 0 && j === 0) || (i === 0 && j === n - 1) || (i === n - 1 && j === 0)) continue;
				for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
			}
	}
	const formatBits = (mask) => {
		const data = (0b00 << 3) | mask; // level M = 00
		let rem = data;
		for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
		const bits = ((data << 10) | rem) ^ 0x5412, bit = (i) => ((bits >>> i) & 1) === 1;
		for (let i = 0; i <= 5; i++) set(8, i, bit(i));
		set(8, 7, bit(6));
		set(8, 8, bit(7));
		set(7, 8, bit(8));
		for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
		for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
		for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
		set(8, size - 8, true); // the always-dark module
	};
	formatBits(0); // reserve the format areas before placing data
	// the data, in two-column zigzags from the bottom right
	let i = 0;
	for (let right = size - 1; right >= 1; right -= 2) {
		if (right === 6) right = 5;
		for (let v = 0; v < size; v++)
			for (let j = 0; j < 2; j++) {
				const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
				if (!fn[y][x] && i < out.length * 8) {
					m[y][x] = ((out[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
					i++;
				}
			}
	}
	// try every mask, keep the one with the lowest penalty
	let best = null;
	for (let k = 0; k < 8; k++) {
		const t = m.map((row, y) => row.map((d, x) => (fn[y][x] ? d : d !== MASKS[k](x, y))));
		const keep = m.map((r) => r.slice());
		for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) m[y][x] = t[y][x];
		formatBits(k);
		const score = penalty(m);
		if (!best || score < best.score) best = { score, grid: m.map((r) => r.slice()) };
		for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) m[y][x] = keep[y][x];
	}
	return best.grid;
}
// the standard's penalty rules 1, 2 and 4 (enough to avoid a hard-to-read mask)
function penalty(m) {
	const n = m.length;
	let s = 0, dark = 0;
	for (let a = 0; a < n; a++)
		for (const line of [m[a], m.map((r) => r[a])]) {
			let run = 1;
			for (let b = 1; b <= n; b++) {
				if (b < n && line[b] === line[b - 1]) run++;
				else {
					if (run >= 5) s += run - 2;
					run = 1;
				}
			}
		}
	for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) s += 3;
	for (const r of m) for (const d of r) dark += d;
	return s + Math.floor(Math.abs(dark * 20 - n * n * 10) / (n * n)) * 10;
}

/** an <svg> of the QR code, with the white quiet zone round it */
export function qrSVG(text, { dark = '#000', light = '#fff' } = {}) {
	const g = qrMatrix(text), n = g.length, q = 4;
	let d = '';
	g.forEach((row, y) => row.forEach((on, x) => on && (d += `M${x + q} ${y + q}h1v1h-1z`)));
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + q * 2} ${n + q * 2}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="${light}"/><path d="${d}" fill="${dark}"/></svg>`;
}
