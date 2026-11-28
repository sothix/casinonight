// CasinoNight - drawing for the pages: the felt (landscape on the TV, upright on a phone like the real
// felt), the chips, the winning-number marker and the wheel. The bets themselves are in bets.js.
import { DZ, lbl, colorOf, round2, ZW, CW, CH, DH, GX, G12, GRID_H, BOARD_W, BOARD_H, CHEV, numAt, BET, DRAW, HIT, WHEEL, cellRect } from './bets.js';
export * from './bets.js';

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const money = (cur, v) => (v < 0 ? '-' : '') + cur + Math.abs(round2(v)).toLocaleString(undefined, { maximumFractionDigits: 2 });
/** perceived brightness 0..1 of a #rrggbb colour */
export function lum(hex) {
	const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
	if (!m) return 0;
	const v = parseInt(m[1], 16);
	return (0.299 * ((v >> 16) & 255) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255;
}
export const chipVars = (c) => {
	const light = lum(c) > 0.6;
	return `--pc:${c};--pe:${light ? 'rgba(0,0,0,.5)' : 'rgba(255,255,255,.92)'};--pi:${light ? '#151515' : '#fff'}`;
};
const trimNum = (v) => String(round2(v));
export const chipLabel = (v) => (v >= 1e6 ? trimNum(v / 1e6) + 'M' : v >= 1000 ? trimNum(v / 1000) + 'K' : trimNum(v));
const pts = (a) => a.map((p) => p.join(',')).join(' ');

// ================================================================ chips
export const CHIP_R = 23;
const STRIPE_P = (2 * Math.PI * (CHIP_R - 4.5)) / 8;
/** `turn` keeps the label upright on the phone's turned board */
export function chipSVG(x, y, color, label, cls = '', turn = '') {
	const light = lum(color) > 0.6;
	const stripe = light ? 'rgba(0,0,0,.5)' : 'rgba(255,255,255,.92)';
	const ink = light ? '#151515' : '#fff';
	const fs = label.length <= 2 ? 18 : label.length === 3 ? 15 : 12;
	return `<g class="chip ${cls}" transform="translate(${x},${y})${turn}">
		<circle r="${CHIP_R}" fill="${color}" stroke="rgba(0,0,0,.6)" stroke-width="1.5" filter="url(#shadow)"/>
		<circle r="${CHIP_R - 4.5}" fill="none" stroke="${stripe}" stroke-width="6" stroke-dasharray="${(STRIPE_P * 0.45).toFixed(2)} ${(STRIPE_P * 0.55).toFixed(2)}"/>
		<circle r="${CHIP_R - 9}" fill="${color}" stroke="${stripe}" stroke-width="1.2"/>
		<text dy=".35em" style="font-size:${fs}px" fill="${ink}">${esc(label)}</text>
	</g>`;
}

let noise = null;
function noiseURL() {
	if (noise) return noise;
	const N = 180, c = document.createElement('canvas');
	c.width = c.height = N;
	const g = c.getContext('2d'), img = g.createImageData(N, N), d = img.data;
	for (let i = 0; i < d.length; i += 4) {
		const v = Math.random() < 0.5 ? 0 : 255;
		d[i] = d[i + 1] = d[i + 2] = v;
		d[i + 3] = Math.random() * 20;
	}
	g.putImageData(img, 0, 0);
	return (noise = c.toDataURL('image/png'));
}

// ================================================================ the felt
const rectSVG = (r, cls) => `<rect class="${cls}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/>`;
export function shapeOf(n, cls) {
	if (n === DZ) return `<polygon class="${cls}" points="${pts([[0, 0], [ZW, 0], [ZW, GRID_H / 2], [CHEV, GRID_H / 2]])}"/>`;
	if (n === 0) return `<polygon class="${cls}" points="${pts([[CHEV, GRID_H / 2], [ZW, GRID_H / 2], [ZW, GRID_H], [0, GRID_H]])}"/>`;
	return rectSVG(cellRect(n), cls);
}
function dollySVG(cx, cy) {
	return `<g transform="translate(${cx},${cy})"><g class="dolly">
		<circle r="46" fill="url(#dollyGrad)" stroke="#fff" stroke-width="4" filter="url(#shadow)"/>
		<circle r="40" fill="none" stroke="#ffd54a" stroke-width="2.5" stroke-dasharray="5 5"/>
	</g></g>`;
}

/** upAt(x, y) turns a label back upright on the phone */
function feltArt(upAt) {
	const P = [];
	P.push(`<polygon class="ln thin" points="${pts([[-10, -10], [BOARD_W + 10, -10], [BOARD_W + 10, GRID_H + 10], [G12 + 10, GRID_H + 10], [G12 + 10, BOARD_H + 10], [GX - 10, BOARD_H + 10], [GX - 10, GRID_H + 10], [-10, GRID_H + 10], [CHEV - 10, GRID_H / 2]])}"/>`);
	const L = [];
	for (let i = 0; i <= 12; i++) L.push(`M${GX + i * CW} 0V${GRID_H}`);
	L.push(`M${GX} ${CH}H${BOARD_W}`, `M${GX} ${2 * CH}H${BOARD_W}`, `M${CHEV} ${GRID_H / 2}H${GX}`);
	L.push(`M${GX} ${GRID_H}H${G12}`, `M${GX} ${GRID_H + DH}H${G12}`);
	L.push(`M${GX + 4 * CW} ${GRID_H}V${GRID_H + DH}`, `M${GX + 8 * CW} ${GRID_H}V${GRID_H + DH}`);
	for (let k = 1; k < 6; k++) L.push(`M${GX + 2 * k * CW} ${GRID_H + DH}V${BOARD_H}`);
	P.push(`<path class="ln" d="${L.join('')}"/>`);
	P.push(`<polygon class="ln" points="${pts([[0, 0], [BOARD_W, 0], [BOARD_W, GRID_H], [G12, GRID_H], [G12, BOARD_H], [GX, BOARD_H], [GX, GRID_H], [0, GRID_H], [CHEV, GRID_H / 2]])}"/>`);
	for (let c = 0; c < 12; c++)
		for (let r = 0; r < 3; r++) {
			const n = numAt(c, r), cx = GX + c * CW + CW / 2, cy = r * CH + CH / 2;
			P.push(`<circle class="nc ${colorOf(n)}" cx="${cx}" cy="${cy}" r="37"/>`);
			P.push(`<text class="num${n > 9 ? ' dd' : ''}" x="${cx}" y="${cy}" dy=".35em"${upAt(cx, cy)}>${n}</text>`);
		}
	const zx = ZW / 2, z00 = GRID_H / 4, z0 = (GRID_H * 3) / 4;
	P.push(`<circle class="zc" cx="${zx}" cy="${z00}" r="37"/><text class="num" x="${zx}" y="${z00}" dy=".35em" style="font-size:38px;letter-spacing:-1px"${upAt(zx, z00)}>00</text>`);
	P.push(`<circle class="zc" cx="${zx}" cy="${z0}" r="37"/><text class="num" x="${zx}" y="${z0}" dy=".35em"${upAt(zx, z0)}>0</text>`);
	for (let r = 0; r < 3; r++) {
		const x = G12 + CW / 2, y = r * CH + CH / 2;
		P.push(`<text class="lab" x="${x}" y="${y}" dy=".35em" style="font-size:32px"${upAt(x, y)}>2<tspan font-size="19" dx="5">to</tspan><tspan dx="5">1</tspan></text>`);
	}
	// the dozens and even-money labels run along their boxes, as on the felt
	['st', 'nd', 'rd'].forEach((suf, d) =>
		P.push(`<text class="lab" x="${GX + d * 4 * CW + 2 * CW}" y="${GRID_H + DH / 2}" dy=".35em">${d + 1}<tspan font-size="22" dy="-14">${suf}</tspan><tspan dy="14" dx="10">12</tspan></text>`)
	);
	const ey = GRID_H + DH * 1.5, ex = (k) => GX + k * 2 * CW + CW;
	const dia = (cx, cls) => `<polygon class="dia ${cls}" points="${pts([[cx - 64, ey], [cx, ey - 30], [cx + 64, ey], [cx, ey + 30]])}"/>`;
	P.push(`<text class="lab" x="${ex(0)}" y="${ey}" dy=".35em">1<tspan font-size="20" dx="7">to</tspan><tspan dx="7">18</tspan></text>`);
	P.push(`<text class="lab w" x="${ex(1)}" y="${ey}" dy=".35em">EVEN</text>`);
	P.push(dia(ex(2), 'red'), dia(ex(3), 'black'));
	P.push(`<text class="lab w" x="${ex(4)}" y="${ey}" dy=".35em">ODD</text>`);
	P.push(`<text class="lab" x="${ex(5)}" y="${ey}" dy=".35em">19<tspan font-size="20" dx="7">to</tspan><tspan dx="7">36</tspan></text>`);
	return P.join('');
}

/**
 * Draws the felt into an <svg>. portrait = the phone: the board turned a quarter turn, 0 / 00 at the top,
 * 1-2-3 across, the dozens and even-money bets down the left - like the felt on the table.
 */
export function createBoard(svg, { portrait = false } = {}) {
	const vbW = portrait ? BOARD_H + 44 : BOARD_W + 100;
	const vbH = portrait ? BOARD_W + 58 : BOARD_H + 80;
	const rootT = portrait ? `translate(${BOARD_H + 22},36) rotate(90)` : 'translate(50,38)';
	const turn = portrait ? ' rotate(-90)' : '';
	const upAt = (x, y) => (portrait ? ` transform="rotate(-90 ${x} ${y})"` : '');
	const fr = `x="4" y="4" width="${vbW - 8}" height="${vbH - 8}" rx="${portrait ? 56 : 80}"`;
	svg.setAttribute('viewBox', `0 0 ${vbW} ${vbH}`);
	svg.classList.add('felt');
	svg.innerHTML = `
		<defs>
			<radialGradient id="feltGrad" cx="50%" cy="42%" r="75%">
				<stop offset="0" stop-color="#17864c"/><stop offset=".65" stop-color="#0f6b3a"/><stop offset="1" stop-color="#0a4e2b"/>
			</radialGradient>
			<pattern id="feltNoise" width="180" height="180" patternUnits="userSpaceOnUse"><image href="${noiseURL()}" width="180" height="180"/></pattern>
			<linearGradient id="goldGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff2b0"/><stop offset=".45" stop-color="#f6d055"/><stop offset="1" stop-color="#d9a92a"/></linearGradient>
			<radialGradient id="dollyGrad"><stop offset=".55" stop-color="#fff" stop-opacity=".06"/><stop offset=".86" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity=".92"/></radialGradient>
			<filter id="shadow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="1.5" dy="3" stdDeviation="2.2" flood-color="#000" flood-opacity=".55"/></filter>
			<filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
		</defs>
		<rect ${fr} fill="url(#feltGrad)" stroke="#05301a" stroke-width="6"/>
		<rect ${fr} fill="url(#feltNoise)"/>
		<g class="root" transform="${rootT}">
			<g class="gWin"></g><g class="gFlash"></g>
			${feltArt(upAt)}
			<g class="gHints"></g><g class="gMarker"></g><g class="gChips"></g>
		</g>`;
	const $ = (c) => svg.querySelector('.' + c);
	const root = $('root'), gWin = $('gWin'), gFlash = $('gFlash'), gHints = $('gHints'), gMarker = $('gMarker'), gChips = $('gChips');
	let chipHits = [], winKey = '', flashT = 0;

	return {
		/** a pointer event -> board units */
		toBoard(e) {
			const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(root.getScreenCTM().inverse());
			return { x: p.x, y: p.y };
		},
		/** the bet under a point: a chip first, then the smallest spot */
		hitBet(pt) {
			for (let i = chipHits.length - 1; i >= 0; i--) {
				const h = chipHits[i];
				if ((pt.x - h.x) ** 2 + (pt.y - h.y) ** 2 <= CHIP_R * CHIP_R) return h.id;
			}
			for (const b of HIT) {
				const r = b.hot;
				if (pt.x >= r.x && pt.x < r.x + r.w && pt.y >= r.y && pt.y < r.y + r.h) return b.id;
			}
			return null;
		},
		/** bets: betId -> { playerId: amount }; players in seat order; only = show one player's chips */
		renderChips(bets, players, { marker = null, dim = true, only = null } = {}) {
			const seat = new Map(players.map((p, i) => [p.id, i])), color = new Map(players.map((p) => [p.id, p.color]));
			chipHits = [];
			let halos = '', chips = '';
			for (const b of DRAW) {
				const st = bets[b.id];
				if (!st) continue;
				const ps = Object.keys(st)
					.filter((pid) => st[pid] > 0 && color.has(pid) && (!only || pid === only))
					.sort((a, c) => seat.get(a) - seat.get(c));
				if (!ps.length) continue;
				const win = marker != null && b.nums.includes(marker), lose = marker != null && !win, k = ps.length - 1;
				if (win) halos += `<circle class="halo pulse" cx="${b.cx + k * 3}" cy="${b.cy - k * 3}" r="${CHIP_R + 6 + k * 3}"/>`;
				ps.forEach((pid, i) => {
					const x = b.cx + i * 6, y = b.cy - i * 6;
					chips += chipSVG(x, y, color.get(pid), chipLabel(st[pid]), lose && dim ? 'lose' : '', turn);
					chipHits.push({ x, y, id: b.id });
				});
				if (lose) chips += `<g class="xmark" transform="translate(${b.cx + k * 6 + 17},${b.cy - k * 6 - 17})"><circle r="9"/><path d="M-3.8-3.8L3.8 3.8M3.8-3.8L-3.8 3.8"/></g>`;
			}
			gChips.innerHTML = `<g>${halos}</g>${chips}`;
		},
		/** the marker on the winning number, the winning areas lit */
		renderWin(marker, { hints = true } = {}) {
			const key = `${marker}|${hints}`;
			if (key === winKey) return; // re-drawing would replay the marker's drop
			winKey = key;
			let w = '', h = '', mk = '';
			if (marker != null) {
				for (const b of DRAW) if (b.outside && b.nums.includes(marker)) w += rectSVG(b.hot, 'winfill');
				w += shapeOf(marker, 'wincell');
				if (hints) for (const b of DRAW) if (!b.outside && b.type !== 'straight' && b.nums.includes(marker)) h += `<circle class="hint" cx="${b.cx}" cy="${b.cy}" r="11"/>`;
				const sb = BET['n' + lbl(marker)];
				mk = shapeOf(marker, 'winframe pulse') + dollySVG(sb.cx, sb.cy);
			}
			gWin.innerHTML = w;
			gHints.innerHTML = h;
			gMarker.innerHTML = mk;
		},
		/** a quick light-up of the numbers a bet covers (tap feedback) */
		flash(id) {
			const b = BET[id];
			if (!b) return;
			let s = '';
			for (const n of b.nums) s += shapeOf(n, 'hl');
			if (b.outside) s += rectSVG(b.hot, 'hl');
			gFlash.innerHTML = s;
			clearTimeout(flashT);
			flashT = setTimeout(() => (gFlash.innerHTML = ''), 450);
		}
	};
}

// ================================================================ the wheel
const STEP = 360 / WHEEL.length;
const TRACK = 217, POCKET = 137; // where the ball runs, where it comes to rest
const f2 = (v) => v.toFixed(2);
const clamp01 = (v) => Math.min(Math.max(v, 0), 1);
/** angle 0 = top, clockwise */
const polar = (r, a) => [r * Math.sin((a * Math.PI) / 180), -r * Math.cos((a * Math.PI) / 180)];
const easeOutCubic = (u) => 1 - (1 - u) ** 3;
const easeOutQuart = (u) => 1 - (1 - u) ** 4;
function easeOutBounce(u) {
	const n = 7.5625, d = 2.75;
	if (u < 1 / d) return n * u * u;
	if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75;
	if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375;
	return n * (u -= 2.625 / d) * u + 0.984375;
}
function annulus(r0, r1, a0, a1) {
	const [x0, y0] = polar(r1, a0), [x1, y1] = polar(r1, a1), [x2, y2] = polar(r0, a1), [x3, y3] = polar(r0, a0);
	return `M${f2(x0)} ${f2(y0)}A${r1} ${r1} 0 0 1 ${f2(x1)} ${f2(y1)}L${f2(x2)} ${f2(y2)}A${r0} ${r0} 0 0 0 ${f2(x3)} ${f2(y3)}Z`;
}
/**
 * Where the wheel and ball are `t` ms into a spin. A pure function of the spin the server drew, so every
 * screen shows the same spin, and a screen opened half way through joins in at the right moment.
 * The ball moves RELATIVE to the wheel and slows to a stop in its pocket, so once it drops in it's carried
 * round smoothly.
 */
/** how long into a spin the ball settles in its pocket (ms) */
export const landAfter = (spin) => spin.duration * 0.75;
export function wheelPose(spin, t) {
	const D = spin.duration, Tb = landAfter(spin), target = spin.idx * STEP, { relStart, wf } = spin.seed;
	const laps = Math.max(3, Math.round(D / 1100));
	const R = 360 * laps + ((((relStart - target) % 360) + 360) % 360);
	const w = wf * (180 + D * 0.1) * easeOutCubic(clamp01(t / D));
	const u = clamp01(t / Tb);
	const rel = relStart - R * easeOutQuart(u);
	const drop = clamp01((u - 0.5) / 0.5);
	// rel / drop are for the sounds: the ball crossing frets, its bounces as it drops in
	return { w, ball: w + rel, rel, drop, r: TRACK - (TRACK - POCKET) * easeOutBounce(drop), landed: u >= 1, done: t >= D };
}
/** draws the wheel into an <svg viewBox="-250 -250 500 500">; returns draw(spin, t) */
export function createWheel(svg) {
	const FILL = { red: ['#c8102e', '#8e0b20'], black: ['#171717', '#0b0b0b'], green: ['#0c8a45', '#06582b'] };
	svg.setAttribute('viewBox', '-250 -250 500 500');
	let s = `<defs>
		<radialGradient id="wWood"><stop offset=".86" stop-color="#4a2410"/><stop offset=".94" stop-color="#8b4a1e"/><stop offset="1" stop-color="#2e1406"/></radialGradient>
		<radialGradient id="wTrack"><stop offset=".82" stop-color="#1a0f08"/><stop offset=".93" stop-color="#3b2616"/><stop offset="1" stop-color="#20140b"/></radialGradient>
		<radialGradient id="wCone" cx="45%" cy="40%" r="60%"><stop offset="0" stop-color="#8a5a2b"/><stop offset=".7" stop-color="#4a2a12"/><stop offset="1" stop-color="#2a170a"/></radialGradient>
		<linearGradient id="wGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff0b0"/><stop offset=".5" stop-color="#d9a92a"/><stop offset="1" stop-color="#8a6414"/></linearGradient>
		<radialGradient id="wGloss" cx="35%" cy="25%" r="75%"><stop offset="0" stop-color="#fff" stop-opacity=".16"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></radialGradient>
		<radialGradient id="wBallGrad" cx="35%" cy="30%" r="70%"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#ececec"/><stop offset="1" stop-color="#8f8f8f"/></radialGradient>
	</defs>`;
	s += '<circle r="249" fill="url(#wWood)"/><circle r="236" fill="url(#wTrack)" stroke="#d4af37" stroke-width="2"/>';
	for (let k = 0; k < 8; k++) {
		const a = k * 45 + 22.5, [x, y] = polar(205, a);
		s += `<path transform="translate(${f2(x)},${f2(y)}) rotate(${a})" d="M0 -8L4 0L0 8L-4 0Z" fill="url(#wGold)" stroke="#6b4c10" stroke-width="1"/>`;
	}
	s += '<g class="wRot">';
	WHEEL.forEach((n, i) => {
		const [c, dark] = FILL[colorOf(n)], a0 = (i - 0.5) * STEP, a1 = (i + 0.5) * STEP;
		s += `<path d="${annulus(158, 200, a0, a1)}" fill="${c}"/><path d="${annulus(116, 158, a0, a1)}" fill="${dark}"/>`;
		s += `<text class="wnum" transform="rotate(${f2(i * STEP)})" y="-179" dy=".35em">${lbl(n)}</text>`;
	});
	let frets = '';
	for (let i = 0; i < WHEEL.length; i++) {
		const a = (i + 0.5) * STEP, [x0, y0] = polar(116, a), [x1, y1] = polar(200, a);
		frets += `M${f2(x0)} ${f2(y0)}L${f2(x1)} ${f2(y1)}`;
	}
	s += `<path d="${frets}" stroke="#d4af37" stroke-width="1.6"/>`;
	s += '<circle r="200" fill="none" stroke="#d4af37" stroke-width="2.5"/><circle r="158" fill="none" stroke="#d4af37" stroke-width="2"/>';
	s += '<circle r="116" fill="url(#wCone)" stroke="#d4af37" stroke-width="3"/><circle r="80" fill="none" stroke="rgba(255,240,190,.3)" stroke-width="2"/>';
	for (let k = 0; k < 4; k++)
		s += `<g transform="rotate(${k * 90})"><rect x="-5" y="-92" width="10" height="72" rx="5" fill="url(#wGold)" stroke="#5a3d0a" stroke-width="1.5"/><circle cy="-94" r="10" fill="url(#wGold)" stroke="#5a3d0a" stroke-width="1.5"/></g>`;
	s += '<circle r="24" fill="url(#wGold)" stroke="#5a3d0a" stroke-width="2"/><circle r="9" fill="#fff3c0"/></g>';
	s += '<circle r="236" fill="url(#wGloss)"/><circle class="wBall" r="8" fill="url(#wBallGrad)" stroke="rgba(0,0,0,.45)" stroke-width="1"/>';
	svg.innerHTML = s;
	const rot = svg.querySelector('.wRot'), ball = svg.querySelector('.wBall');
	return function draw(spin, t) {
		const p = wheelPose(spin, t);
		rot.setAttribute('transform', `rotate(${f2(p.w)})`);
		const [x, y] = polar(p.r, p.ball);
		ball.setAttribute('cx', f2(x));
		ball.setAttribute('cy', f2(y));
		return p;
	};
}

// ================================================================ the leaderboard, times
/** players best first: worth = balance + chips on the table; equal worth = the same place */
export function ranked(players) {
	const list = players.map((p) => ({ ...p, total: round2(p.balance + (p.onTable || 0)) })).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
	list.forEach((p, i) => (p.rank = i > 0 && list[i - 1].total === p.total ? list[i - 1].rank : i + 1));
	return list;
}
/** 🥇🥈🥉 for the top three - but not while everyone is level (e.g. the start of a round) */
export function medalFor(p, list) {
	return p.total > 0 && p.rank <= 3 && list.some((q) => q.total !== p.total) ? ['🥇', '🥈', '🥉'][p.rank - 1] : '';
}
export function ordinal(n) {
	const s = ['th', 'st', 'nd', 'rd'], v = n % 100;
	return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
export const clockTime = (ts) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
/** 1:05:09 / 4:07 */
export function timeLeft(ms) {
	const t = Math.max(0, Math.ceil(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
	return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

// ================================================================ talking to the server
/** POST JSON; resolves with the reply, or throws an Error with the server's message */
export async function api(path, body = {}) {
	let res;
	try {
		res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	} catch {
		throw new Error('Can\'t reach the server');
	}
	const data = await res.json().catch(() => ({}));
	if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong'), { status: res.status });
	return data;
}
/**
 * The live state from the server. onState(state) runs on every change; clock() is the server's time
 * (so countdowns agree on every screen); reconnect() re-opens it (after logging in, so the new cookie counts).
 */
export function connect(as, onState, onConnection = () => {}) {
	let es = null, offset = 0;
	function open() {
		if (es) es.close();
		es = new EventSource('/api/stream' + (as ? '?as=' + as : ''));
		es.onopen = () => onConnection(true);
		es.onerror = () => onConnection(false);
		es.onmessage = (e) => {
			const s = JSON.parse(e.data);
			offset = s.now - Date.now();
			onConnection(true);
			onState(s);
		};
	}
	open();
	return { clock: () => Date.now() + offset, reconnect: open };
}
