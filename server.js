// CasinoNight server: the TV screen (/tv), the phones (/), the admin page (/admin).
// No packages - only Node's own http, crypto and fs. Start it with `npm start` (or `node server.js`).
//
// The server decides everything: balances, which bets are allowed, and the spin. A phone only ever asks
// "put this chip on this spot", and the server checks the round is open and the player can afford it.
import http from 'node:http';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { BET, WHEEL, round2, isPocket, lbl } from './public/bets.js';
import { ROOT, loadEnv } from './env.js';
import { JOIN_WORDS } from './join-words.js';
import { macOf } from './lan-device.js';
import { createBlackjack, newBj } from './blackjack.js';
import { createPoker, newPk } from './poker.js';

loadEnv(); // .env: ADMIN_PASSWORD, PORT, ELEVENLABS_API_KEY, WIFI_PASSWORD
const { KEY: ELEVEN_KEY, createSpeaker, findVoice, packVoice } = await import('./elevenlabs.js');

const PUBLIC = path.join(ROOT, 'public');
// players' name clips ("Chloe wins!"), kept by their words and voice so a name used again - tonight or
// at the next party - comes back without recording it again. Not in data/: a fresh night keeps them.
const NAME_CLIPS = process.env.CASINONIGHT_NAME_CLIPS ? path.resolve(process.env.CASINONIGHT_NAME_CLIPS) : path.join(ROOT, 'voice-names');
const ENV_PASSWORD = process.env.ADMIN_PASSWORD || ''; // when set, this IS the admin password
const WIFI_PASSWORD = process.env.WIFI_PASSWORD || ''; // the Wi-Fi's: only ever in the TV's "join the Wi-Fi" QR (wifiQr)
const PORT = Number(process.env.PORT) || 8080;
const DATA_DIR = process.env.CASINONIGHT_DATA ? path.resolve(process.env.CASINONIGHT_DATA) : path.join(ROOT, 'data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const MAX_PLAYERS = 60; // only a sanity limit: the TV's leaderboard fits a crowd
// chip colours for new players (then made-up ones); the admin can pick any colour
const PALETTE = ['#e53935', '#1e88e5', '#fdd835', '#8e24aa', '#fb8c00', '#ec6fa9', '#f5f5f5', '#26272b', '#00bcd4', '#8d6e63', '#3949ab', '#c0ca33', '#d81b60', '#80deea', '#ffb74d', '#5e35b1', '#ff8a80', '#90a4ae', '#ffee58', '#0d47a1', '#b39ddb', '#795548', '#bcaaa4', '#e040fb'];
function nextColor() {
	const used = new Set(state.players.map((p) => p.color));
	const free = PALETTE.find((c) => !used.has(c));
	if (free) return free;
	const h = (state.players.length * 137.5) % 360, s = 70, l = 55, a = (s * Math.min(l, 100 - l)) / 10000;
	const f = (n) => {
		const k = (n + h / 30) % 12;
		return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
	};
	return `#${f(0)}${f(8)}${f(4)}`;
}
const ADMIN_HOURS = 12; // an admin login lasts this long
const PHONE_DAYS = 7; // a phone stays joined this long (or until the admin signs it out / gives a new code)
const CODE_MINUTES = 10; // a join code works once, within this time
const CODE_ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0, 1 (for the generated admin password)
// join codes are short words (join-words.js), so guessing is limited for the whole room too, not just per
// phone: this many wrong codes in this long pauses joining for a while (one cheat with several phones)
const ROOM_WRONG_MAX = 15, ROOM_WRONG_WINDOW = 10 * 60e3, ROOM_PAUSE_MS = 2 * 60e3;
const CLOSING_MS = 2500; // "NO MORE BETS" shows this long before the wheel spins
const COOKIE = { admin: 'rn_admin', player: 'rn_player' };

// ================================================================ state (data/state.json)
const DEFAULT_SETTINGS = { spinSeconds: 8, auto: false, countdownSeconds: 60, resultSeconds: 12, denoms: [1, 5, 10, 25, 100], currency: '$', showJoin: false, wifiName: '', ballSound: 'real', bjBetSeconds: 20, bjTurnSeconds: 30, bjResultSeconds: 8, pkBetSeconds: 20, pkTurnSeconds: 20, pkResultSeconds: 8 };
// Words: a ROUND (state.game) is one game of the night - everyone starts with the same cash, it ends at the
// admin's end time, and whoever has the most wins the prize. Each SPIN of the wheel has its own betting
// (state.round, shown as "Spin 12").
const newRound = (no) => ({ no, phase: 'betting', bets: {}, actions: {}, closesAt: null, spinAt: null, spin: null, result: null, payouts: null, resolvedAt: null });
const newGame = (no, startCash) => ({ no, startedAt: Date.now(), endsAt: null, startCash, closing: false, ended: false, endedAt: null, standings: null, biggestWin: null, bestStreak: null });
const freshState = () => ({
	admin: null, // { salt, hash } of the admin password
	settings: { ...DEFAULT_SETTINGS },
	players: [], // { id, name, color, balance } - balance is what they can still bet: chips on the table are already taken off
	sessions: {}, // sha256(cookie token) -> { role: 'admin' | 'player', playerId, created }
	round: newRound(1), // this spin. bets: betId -> { playerId: amount }; actions: playerId -> [[betId, amount]] (for Undo)
	game: newGame(1, 100), // this round of the night (closing = time is up, the last spin is playing out)
	pastGames: [], // newest first: { no, startedAt, endedAt, startCash, standings: [{ id, name, color, balance }] }
	history: [], // spins, newest first: { no, n, at, paid }
	lastBets: {}, // playerId -> { betId: amount } of the last round they played (for Repeat)
	bj: newBj(1), // this blackjack hand (blackjack.js)
	bjShoe: null, // the blackjack shoe: { cards, pos } (never sent to any screen)
	bjLast: {}, // playerId -> their last blackjack bet (for Repeat)
	pk: newPk(1), // this Three Card Poker hand (poker.js)
	pkLast: {}, // playerId -> { ante, pair } of their last poker hand (for Repeat)
	log: [], // newest first: { at, text }
	nextId: 1
});

function loadState() {
	let s;
	try {
		s = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
	} catch (e) {
		if (e.code === 'ENOENT') return freshState();
		// never start over on top of a file we can't read: it holds everyone's balances
		console.error(`\nCould not read ${STATE_FILE}: ${e.message}\nFix or move that file, then start again.\n`);
		process.exit(1);
	}
	const d = freshState();
	return { ...d, ...s, settings: { ...d.settings, ...s.settings }, game: { ...d.game, ...s.game } };
}
let state = loadState();

let saveTimer = null, saveFailing = false;
const save = () => (saveTimer ??= setTimeout(saveNow, 150));
function saveNow() {
	clearTimeout(saveTimer);
	saveTimer = null;
	const tmp = STATE_FILE + '.tmp', text = JSON.stringify(state);
	try {
		fs.mkdirSync(DATA_DIR, { recursive: true });
		try {
			fs.writeFileSync(tmp, text);
			fs.renameSync(tmp, STATE_FILE); // a crash mid-write can't leave half a file
		} catch {
			fs.writeFileSync(STATE_FILE, text); // e.g. a virus scanner holding the file on Windows
		}
		if (saveFailing) console.log('  Saving works again');
		saveFailing = false;
	} catch (e) {
		// never stop the night over a save (this runs on a timer, where an error would end the server): say so
		// once, and try again shortly - everything is still in memory
		if (!saveFailing) console.error(`\n  ! Couldn't save ${STATE_FILE}: ${e.message}\n    Trying again every few seconds…\n`);
		saveFailing = true;
		saveTimer = setTimeout(saveNow, 3000);
	}
}

const money = (v) => state.settings.currency + round2(v).toLocaleString('en', { maximumFractionDigits: 2 });
const playerById = (id) => state.players.find((p) => p.id === id);
const stakeOf = (pid) => round2(Object.values(state.round.bets).reduce((t, st) => t + (st[pid] || 0), 0));
function log(text) {
	state.log.unshift({ at: Date.now(), text });
	if (state.log.length > 300) state.log.length = 300;
}
function fail(status, message) {
	const e = new Error(message);
	e.status = status;
	return e;
}
// the blackjack table (blackjack.js): its hands run alongside the roulette spins, on the same balances
const bj = createBlackjack({ state: () => state, player: playerById, money, log, fail, free: freeOf, heldNote, changed: () => changed(), onSettled: () => maybeFinish() });
// and the Three Card Poker table (poker.js)
const pk = createPoker({ state: () => state, player: playerById, money, log, fail, changed: () => changed(), onSettled: () => maybeFinish() });
// what a player can still spend at roulette and blackjack: their balance less the money a poker Ante keeps
// back for its Play bet (poker.js heldBack)
function freeOf(pid) {
	const p = playerById(pid);
	return p ? round2(p.balance - pk.heldBack(pid)) : 0;
}
/** " ($50 is kept back to Play your poker hand)", or nothing */
function heldNote(pid) {
	const h = pk.heldBack(pid);
	return h > 0 ? ` (${money(h)} is kept back to Play your poker hand)` : '';
}

// ================================================================ admin password, sessions, join codes
const randomWord = (n) => Array.from({ length: n }, () => CODE_ALPHA[crypto.randomInt(CODE_ALPHA.length)]).join('');
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const hashPassword = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
function setAdminPassword(pw) {
	const salt = crypto.randomBytes(16).toString('hex');
	state.admin = { salt, hash: hashPassword(pw, salt) };
}
function checkAdminPassword(pw) {
	if (!state.admin || typeof pw !== 'string' || !pw || pw.length > 200) return false;
	const a = Buffer.from(hashPassword(pw, state.admin.salt), 'hex'), b = Buffer.from(state.admin.hash, 'hex');
	return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function parseCookies(header = '') {
	const out = {};
	for (const part of header.split(';')) {
		const i = part.indexOf('=');
		if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
	}
	return out;
}
/** the signed-in admin / player behind a request, or null */
function sessionOf(req, role) {
	const t = parseCookies(req.headers.cookie)[COOKIE[role]];
	if (!t || t.length > 100) return null;
	const key = sha(t), s = state.sessions[key];
	if (!s || s.role !== role || expired(s)) return null;
	if (role === 'player' && !playerById(s.playerId)) return null;
	return { key, ...s };
}
const expired = (s) => Date.now() - s.created > (s.role === 'admin' ? ADMIN_HOURS * 3600e3 : PHONE_DAYS * 86400e3);
function startSession(res, role, playerId = null) {
	const t = crypto.randomBytes(32).toString('base64url');
	const s = (state.sessions[sha(t)] = { role, playerId, created: Date.now() });
	const maxAge = role === 'admin' ? ADMIN_HOURS * 3600 : PHONE_DAYS * 86400;
	res.setHeader('Set-Cookie', `${COOKIE[role]}=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}`);
	return s;
}
function endSessions(test) {
	for (const [k, s] of Object.entries(state.sessions)) if (test(s)) delete state.sessions[k];
}
const phoneSignedIn = (pid) => Object.values(state.sessions).some((s) => s.role === 'player' && s.playerId === pid && !expired(s));

// A phone's cookie lives in one browser: open the game in another one on the same phone (a QR scanner's own
// viewer, then Safari or Chrome) and it has none. So a phone's login also remembers its Wi-Fi device: its MAC
// address and its IP on this network (lan-device.js), kept only as a hash. Both must match, so two phones
// behind a Wi-Fi extender that shows them with one MAC are still told apart by their IPs.
async function deviceOf(req) {
	const ip = String(req.socket.remoteAddress || '').replace(/^::ffff:/i, '');
	let mac = await macOf(ip);
	// tests (on this laptop, where there's no MAC): a made-up one, or the one a test asks for
	if (process.env.CASINONIGHT_TEST_HOOKS === '1') mac = String(req.headers['x-test-mac'] || '').slice(0, 40) || (ip.startsWith('127.') ? 'test-loopback' : mac);
	return mac ? sha(`device|${mac}|${ip}`) : null;
}
const rejoinAt = new Map(); // ip -> when it last asked (a try every second or two, not a stream of lookups)
/** a phone with a working login opened the game: note its Wi-Fi device if it's new to this login (it joined
 * before the server noted devices, or its address on the network changed), so another browser knows it too */
async function rememberDevice(req, key) {
	const device = await deviceOf(req), s = state.sessions[key];
	if (!device || !s || s.device === device) return;
	for (const x of Object.values(state.sessions)) if (x.device === device) delete x.device; // this phone is this player now
	s.device = device;
	save();
}

// join codes only live in memory: a restart just means the admin makes a new one
const joinCodes = new Map(); // code -> { playerId, expiresAt }
function makeCode(pid) {
	for (const [c, v] of joinCodes) if (v.playerId === pid) joinCodes.delete(c);
	let code;
	do code = JOIN_WORDS[crypto.randomInt(JOIN_WORDS.length)];
	while (joinCodes.has(code));
	joinCodes.set(code, { playerId: pid, expiresAt: Date.now() + CODE_MINUTES * 60e3 });
	return code;
}
function codeFor(pid) {
	for (const [code, v] of joinCodes)
		if (v.playerId === pid) {
			if (v.expiresAt > Date.now()) return { code, expiresAt: v.expiresAt };
			joinCodes.delete(code);
		}
	return null;
}

// wrong join codes / admin passwords: 5 tries, then a lock-out that doubles each time (30s, 1m, 2m … 15m)
const failures = new Map(); // ip -> { n, until }
const tvProblemAt = new Map(), tvHelloAt = new Map(); // ip -> when a TV last said it could not start (so a looping TV does not flood the log)
function lockedFor(ip) {
	const f = failures.get(ip);
	return f && f.until > Date.now() ? Math.ceil((f.until - Date.now()) / 1000) : 0;
}
function failedTry(ip) {
	const f = failures.get(ip) || { n: 0, until: 0 };
	f.n++;
	if (f.n >= 5) f.until = Date.now() + Math.min(30e3 * 2 ** (f.n - 5), 15 * 60e3);
	failures.set(ip, f);
}
let roomWrong = [], joinPausedUntil = 0;
const joinPausedFor = () => (joinPausedUntil > Date.now() ? Math.ceil((joinPausedUntil - Date.now()) / 1000) : 0);
function wrongJoinCode() {
	const now = Date.now();
	roomWrong = roomWrong.filter((t) => now - t < ROOM_WRONG_WINDOW);
	roomWrong.push(now);
	if (roomWrong.length >= ROOM_WRONG_MAX) {
		roomWrong = [];
		joinPausedUntil = now + ROOM_PAUSE_MS;
		log(`⚠️ ${ROOM_WRONG_MAX} wrong join codes — someone may be guessing. Joining paused for ${ROOM_PAUSE_MS / 60e3} minutes`);
	}
}

// ================================================================ a spin
// betting -> closed ("no more bets") -> spinning (the virtual wheel) -> result -> next spin (betting)
// A real wheel skips "spinning": the admin types the number in. In Auto mode the countdown starts with the
// first bet, and every step after that happens by itself.
let timer = null;
function schedule() {
	clearTimeout(timer);
	timer = null;
	const r = state.round, s = state.settings, g = state.game;
	let at = null, run = null;
	if (r.phase === 'betting' && r.closesAt) [at, run] = [r.closesAt, countdownEnded];
	else if (r.phase === 'closed' && r.spinAt) [at, run] = [r.spinAt, startSpin];
	else if (r.phase === 'spinning') [at, run] = [r.spin.startedAt + r.spin.duration, () => resolve(r.spin.result)];
	else if (r.phase === 'result' && s.auto && !g.ended && !g.closing) [at, run] = [r.resolvedAt + s.resultSeconds * 1000, nextRound];
	if (run) timer = setTimeout(run, Math.max(0, at - Date.now()));
}
function startCountdown() {
	const r = state.round, g = state.game;
	if (state.settings.auto && r.phase === 'betting' && !r.closesAt && Object.keys(r.bets).length) {
		r.closesAt = Date.now() + state.settings.countdownSeconds * 1000;
		if (g.endsAt && r.closesAt > g.endsAt) r.closesAt = Math.max(g.endsAt, Date.now() + 3000); // the round's end comes first
		schedule();
	}
}
/** why nobody can bet right now, or null */
function bettingShut() {
	if (state.game.ended) return 'The round is over — wait for the next one';
	if (state.game.closing) return 'Time\'s up — no more bets';
	if (state.round.phase !== 'betting') return 'No more bets';
	return null;
}

// ================================================================ a round of the night (state.game)
// At the end time: no more bets. If chips are on the table there's one last spin (Auto spins it; with a
// real wheel the admin does), then the round is over and the best balance wins.
let gameTimer = null;
function scheduleGame() {
	clearTimeout(gameTimer);
	gameTimer = null;
	const g = state.game;
	if (g.endsAt && !g.closing && !g.ended) gameTimer = setTimeout(timeUp, Math.min(Math.max(0, g.endsAt - Date.now()), 2 ** 31 - 1));
}
function timeUp() {
	const g = state.game, r = state.round;
	if (g.ended || g.closing) return;
	if (g.endsAt && g.endsAt > Date.now() + 1000) return scheduleGame(); // a very long wait comes back here
	g.closing = true;
	bj.timeUp(); // a blackjack hand with bets down is dealt (or plays out); no new hands after it
	pk.timeUp(); // the same for poker
	if (!rouletteIdle()) {
		log(`Round ${g.no}: time's up — last spin`);
		if (r.phase === 'betting') closeBets(state.settings.auto); // with a real wheel, the admin spins it
	} else if (!bj.idle() || !pk.idle()) log(`Round ${g.no}: time's up — the last hand plays out`);
	maybeFinish();
	changed();
}
/** the roulette table has nothing waiting to be paid */
function rouletteIdle() {
	const r = state.round;
	return r.phase === 'result' || (r.phase === 'betting' && !Object.keys(r.bets).length);
}
/** time is up: the round of the night is over once both tables have paid out */
function maybeFinish() {
	const g = state.game;
	if (g.closing && !g.ended && rouletteIdle() && bj.idle() && pk.idle()) finishGame();
}
function finishGame() {
	const g = state.game;
	const standings = state.players.map((p) => ({ id: p.id, name: p.name, color: p.color, balance: p.balance })).sort((a, b) => b.balance - a.balance);
	Object.assign(g, { closing: false, ended: true, endedAt: Date.now(), standings });
	clearTimeout(gameTimer);
	state.pastGames.unshift({ no: g.no, startedAt: g.startedAt, endedAt: g.endedAt, startCash: g.startCash, standings: standings.slice(0, 10) });
	if (state.pastGames.length > 50) state.pastGames.length = 50;
	const top = standings[0]?.balance ?? 0, winners = standings.filter((s) => s.balance === top && top > 0);
	log(winners.length ? `Round ${g.no} over: ${winners.map((w) => w.name).join(' & ')} won with ${money(top)}` : `Round ${g.no} over`);
	schedule();
	changed();
}
function startNewGame(body) {
	const cash = cleanMoney(body.startCash ?? state.game.startCash, 'The starting cash');
	// a spin that hasn't paid out is simply dropped: everyone's balance is reset anyway
	for (const p of state.players) {
		p.balance = cash;
		p.streak = 0;
		p.last = null;
	}
	state.lastBets = {};
	state.game = newGame(state.game.no + 1, cash);
	state.round = newRound(state.round.no + 1);
	state.bjLast = {};
	state.pkLast = {};
	bj.reset(); // a blackjack or poker hand that hadn't paid out is dropped too
	pk.reset();
	log(`Round ${state.game.no} started: everyone has ${money(cash)}`);
	schedule();
	scheduleGame();
}
function setEndTime(body) {
	const g = state.game, r = state.round;
	if (g.ended) throw fail(409, 'This round is over — start a new one first');
	if (g.closing) throw fail(409, 'Time is already up for this round');
	if (body.time == null || body.time === '') {
		g.endsAt = null;
		log(`Round ${g.no}: no end time`);
	} else {
		const m = /^(\d{1,2}):(\d{2})$/.exec(String(body.time));
		if (!m || +m[1] > 23 || +m[2] > 59) throw fail(400, 'Pick a time');
		const d = new Date();
		d.setHours(+m[1], +m[2], 0, 0);
		if (d.getTime() <= Date.now() + 1000) d.setDate(d.getDate() + 1); // 1:00 typed at 11pm = tonight, after midnight
		g.endsAt = d.getTime();
		log(`Round ${g.no} ends at ${d.toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' })}`);
	}
	if (r.closesAt && g.endsAt && r.closesAt > g.endsAt) r.closesAt = Math.max(g.endsAt, Date.now() + 3000);
	schedule();
	scheduleGame();
}
function countdownEnded() {
	const r = state.round;
	if (r.phase !== 'betting') return;
	if (!Object.keys(r.bets).length) {
		r.closesAt = null; // everyone took their chips back: wait for the next first bet
		return changed();
	}
	closeBets(true);
}
function closeBets(thenSpin) {
	const r = state.round;
	if (r.phase !== 'betting') return;
	r.phase = 'closed';
	r.closesAt = null;
	r.closedAt = Date.now();
	r.spinAt = thenSpin ? Date.now() + CLOSING_MS : null;
	schedule();
	changed();
}
function startSpin() {
	const r = state.round;
	if (r.phase !== 'closed') return;
	// the number is drawn only now, when nobody can bet any more
	const idx = crypto.randomInt(WHEEL.length);
	r.phase = 'spinning';
	r.spinAt = null;
	r.spin = {
		idx,
		result: WHEEL[idx],
		startedAt: Date.now(),
		duration: state.settings.spinSeconds * 1000,
		seed: { relStart: Math.random() * 360, wf: 0.8 + Math.random() * 0.4 } // so every screen shows the same spin
	};
	schedule();
	changed();
}
function resolve(n) {
	const r = state.round;
	const pays = {};
	for (const [betId, st] of Object.entries(r.bets)) {
		const b = BET[betId];
		for (const [pid, amt] of Object.entries(st)) {
			const x = (pays[pid] ??= { staked: 0, win: 0, back: 0, lost: 0 });
			x.staked = round2(x.staked + amt);
			if (b.nums.includes(n)) {
				x.win = round2(x.win + amt * b.odds);
				x.back = round2(x.back + amt);
			} else x.lost = round2(x.lost + amt);
		}
	}
	let paid = 0;
	const g = state.game;
	for (const [pid, x] of Object.entries(pays)) {
		const p = playerById(pid);
		if (!p) continue;
		p.balance = round2(p.balance + x.win + x.back); // a winning bet comes back with its winnings
		p.last = { game: 'roulette', net: round2(x.win - x.lost), at: Date.now() }; // shown on their phone
		paid += x.win;
		state.lastBets[pid] = {};
		if (x.win > (g.biggestWin?.amount || 0)) g.biggestWin = { id: p.id, name: p.name, amount: x.win, n };
		// winning streaks: a spin that pays back more than went down adds one, any other spin they played ends it
		const before = p.streak || 0;
		p.streak = x.win + x.back > x.staked + 1e-9 ? before + 1 : 0;
		x.streak = p.streak;
		if (!p.streak && before >= 2) x.streakEnded = before;
		if (p.streak >= 2 && p.streak > (g.bestStreak?.n || 0)) g.bestStreak = { id: p.id, name: p.name, n: p.streak };
	}
	for (const [betId, st] of Object.entries(r.bets)) for (const [pid, amt] of Object.entries(st)) if (state.lastBets[pid]) state.lastBets[pid][betId] = amt;
	Object.assign(r, { phase: 'result', result: n, payouts: pays, resolvedAt: Date.now(), closesAt: null, spinAt: null });
	state.history.unshift({ no: r.no, n, at: r.resolvedAt, paid: round2(paid) });
	if (state.history.length > 1000) state.history.length = 1000;
	log(`Spin ${r.no}: ${lbl(n)} · ${money(paid)} won`);
	if (g.closing) maybeFinish(); // that was the last spin of the round (once blackjack is done too)
	schedule();
	changed();
}
function nextRound() {
	if (state.round.phase !== 'result' || state.game.ended || state.game.closing) return;
	state.round = newRound(state.round.no + 1);
	schedule();
	changed();
}
function voidRound() {
	const r = state.round;
	if (r.phase === 'result') throw fail(409, 'This spin is already paid out');
	for (const [betId, st] of Object.entries(r.bets)) for (const pid of Object.keys(st)) takeBack(pid, betId, null);
	log(`Spin ${r.no} cancelled: every bet went back`);
	state.round = newRound(r.no + 1);
	if (state.game.closing) maybeFinish();
	schedule();
}

// ---------------------------------------------------------------- a player's chips
function placeBet(pid, betId, amount) {
	const r = state.round, p = playerById(pid), shut = bettingShut();
	if (shut) throw fail(409, shut);
	if (!Object.hasOwn(BET, betId)) throw fail(400, 'Unknown bet');
	if (!state.settings.denoms.includes(amount)) throw fail(400, 'Pick one of the chip values');
	if (amount > freeOf(pid) + 1e-9) throw fail(409, `Not enough left: ${money(freeOf(pid))}${heldNote(pid)}`);
	p.balance = round2(p.balance - amount);
	const st = (r.bets[betId] ??= {});
	st[pid] = round2((st[pid] || 0) + amount);
	(r.actions[pid] ??= []).push([betId, amount]);
	startCountdown();
}
/** give a stake back (amount null = all of it); returns what went back */
function takeBack(pid, betId, amount) {
	const st = state.round.bets[betId];
	if (!st || !(st[pid] > 0)) return 0;
	const back = amount == null ? st[pid] : Math.min(amount, st[pid]);
	st[pid] = round2(st[pid] - back);
	if (!(st[pid] > 0)) delete st[pid];
	if (!Object.keys(st).length) delete state.round.bets[betId];
	const p = playerById(pid);
	if (p) p.balance = round2(p.balance + back);
	return back;
}
function mustBet() {
	const shut = bettingShut();
	if (shut) throw fail(409, shut);
}
function playAction(pid, action, body) {
	const r = state.round;
	if (action.startsWith('bj/')) return bj.play(pid, action.slice(3), body); // blackjack
	if (action.startsWith('pk/')) return pk.play(pid, action.slice(3), body); // Three Card Poker
	if (action === 'bet') return placeBet(pid, String(body.bet), Number(body.amount));
	mustBet();
	if (action === 'remove') {
		const betId = String(body.bet);
		if (!Object.hasOwn(BET, betId)) throw fail(400, 'Unknown bet');
		if (!takeBack(pid, betId, null)) throw fail(409, 'You have no chips there');
		r.actions[pid] = (r.actions[pid] || []).filter(([b]) => b !== betId);
	} else if (action === 'undo') {
		const last = (r.actions[pid] || []).pop();
		if (!last) throw fail(409, 'Nothing to undo');
		takeBack(pid, last[0], last[1]);
	} else if (action === 'clear') {
		for (const betId of Object.keys(r.bets)) takeBack(pid, betId, null);
		r.actions[pid] = [];
	} else if (action === 'repeat') {
		const last = state.lastBets[pid];
		if (!last || !Object.keys(last).length) throw fail(409, 'No bets to repeat yet');
		const total = round2(Object.values(last).reduce((t, a) => t + a, 0)), p = playerById(pid);
		if (total > freeOf(pid) + 1e-9) throw fail(409, `Repeating needs ${money(total)} — you have ${money(freeOf(pid))}${heldNote(pid)}`);
		for (const [betId, amt] of Object.entries(last)) {
			if (!Object.hasOwn(BET, betId)) continue;
			p.balance = round2(p.balance - amt);
			const st = (r.bets[betId] ??= {});
			st[pid] = round2((st[pid] || 0) + amt);
			(r.actions[pid] ??= []).push([betId, amt]);
		}
		startCountdown();
	} else throw fail(404, 'Not found');
}

// ---------------------------------------------------------------- players' names in the announcer's voice
// Three clips per player, made in the background by ElevenLabs in the same voice as the announcer's pack.
// p.voice = { status: 'making' | 'ready' | 'failed' | 'off', clips: { win, lead, round } (file names), voiceId, error }
const NAME_LINES = {
	win: (n) => `${n} wins!`,
	lead: (n) => `${n} takes the lead!`,
	round: (n) => `${n} wins the round!`,
	big: (n) => `${n} is going big!`, // the TV's bet feed: a big bet
	allin: (n) => `${n} is all in!`, // ... and everything on the table
	fire: (n) => `${n} is on fire!`, // three or more wins in a row
	bj: (n) => `${n} has blackjack!` // the blackjack table
};
/** the name as it's read out: "alex" / "ALEX" -> "Alex" (as typed if it has its own capitals, e.g. "DJ Mike") */
function spokenName(p) {
	const s = (p.say || p.name).trim().replace(/\s+/g, ' ');
	return s === s.toLowerCase() || s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : s;
}
/** names are saved without caring about capitals or spaces: "Alex", "alex" and " ALEX " share their clips */
const clipName = (voiceId, text) => crypto.createHash('sha1').update(`${voiceId}|${text.toLowerCase()}`).digest('hex') + '.mp3';
// voice-names/index.json: whose name each set of clips is, for the admin page's "Names already recorded"
// key = voiceId|spoken name -> { name, say, spoken, voiceId, clips, made }
const INDEX_FILE = path.join(NAME_CLIPS, 'index.json');
let nameIndex = (() => {
	try {
		return JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
	} catch {
		return {};
	}
})();
const indexKey = (voiceId, spoken) => `${voiceId}|${spoken.toLowerCase()}`;
function saveIndex() {
	fs.mkdirSync(NAME_CLIPS, { recursive: true });
	fs.writeFileSync(INDEX_FILE, JSON.stringify(nameIndex, null, 1));
}
/** the recorded names in the announcer's current voice, and whether someone at the table has that name now */
function savedNames() {
	const voice = packVoice().voiceId || speaker?.voiceId;
	return Object.values(nameIndex)
		.filter((e) => !voice || e.voiceId === voice)
		.map((e) => ({ name: e.name, say: e.say || '', spoken: e.spoken, win: e.clips.win, inUse: state.players.some((p) => spokenName(p).toLowerCase() === e.spoken.toLowerCase()) }))
		.sort((a, b) => a.name.localeCompare(b.name));
}
function forgetName(spoken) {
	const voice = packVoice().voiceId || speaker?.voiceId;
	const key = Object.keys(nameIndex).find((k) => nameIndex[k].spoken.toLowerCase() === String(spoken).toLowerCase() && (!voice || nameIndex[k].voiceId === voice));
	if (!key) throw fail(404, 'That name isn\'t recorded');
	const e = nameIndex[key];
	if (state.players.some((p) => spokenName(p).toLowerCase() === e.spoken.toLowerCase())) throw fail(409, `${e.name} is at the table — remove them first`);
	for (const f of Object.values(e.clips)) fs.rmSync(path.join(NAME_CLIPS, f), { force: true });
	delete nameIndex[key];
	saveIndex();
	log(`Voice: forgot "${e.spoken}"`);
}
let voiceQueue = Promise.resolve(), speaker = null, speakerFor = null;
async function announcerSpeaker() {
	const pack = packVoice(), want = pack.voiceId || process.env.ELEVENLABS_VOICE || '';
	if (!speaker || speakerFor !== want) {
		const v = await findVoice(want);
		speaker = createSpeaker(v.voice_id, pack.model);
		speaker.voiceId = v.voice_id;
		speakerFor = want;
	}
	return speaker;
}
function queueVoice(p, remake = false) {
	if (!ELEVEN_KEY()) {
		p.voice = { status: 'off' };
		return;
	}
	p.voice = { ...(p.voice || {}), status: 'making', error: null };
	const id = p.id;
	voiceQueue = voiceQueue.then(() => makeVoice(id, remake)).catch(() => {});
}
async function makeVoice(id, remake) {
	const p = playerById(id);
	if (!p) return;
	const say = spokenName(p);
	try {
		const speak = await announcerSpeaker();
		const clips = {};
		let made = 0;
		fs.mkdirSync(NAME_CLIPS, { recursive: true });
		for (const [kind, line] of Object.entries(NAME_LINES)) {
			const text = line(say), name = clipName(speak.voiceId, text);
			const file = path.join(NAME_CLIPS, name);
			if (remake || !fs.existsSync(file)) {
				fs.writeFileSync(file, await speak(text));
				made++;
			}
			clips[kind] = name;
		}
		const q = playerById(id);
		if (!q || spokenName(q).toLowerCase() !== say.toLowerCase()) return; // renamed meanwhile: the newer job does it
		q.voice = { status: 'ready', clips, voiceId: speak.voiceId, error: null };
		nameIndex[indexKey(speak.voiceId, say)] = { name: q.name, say: q.say || '', spoken: say, voiceId: speak.voiceId, clips, made: Date.now() };
		saveIndex();
		log(made ? `Voice: recorded "${say}"` : `Voice: "${say}" was already recorded`);
	} catch (e) {
		const q = playerById(id);
		if (q) q.voice = { status: 'failed', error: String(e.message).slice(0, 200) };
		console.error(`Couldn't record "${say}": ${e.message}`);
	}
	changed();
}
/** at start: a voice that was being made when the server stopped, in an older announcer voice, or missing a
 *  line added since (only the missing clips are recorded) */
function checkVoices() {
	if (!ELEVEN_KEY()) return;
	const current = packVoice().voiceId;
	for (const p of state.players) {
		const v = p.voice;
		if (!v || v.status !== 'ready' || (current && v.voiceId !== current) || Object.keys(NAME_LINES).some((k) => !v.clips?.[k])) queueVoice(p);
	}
}

// ---------------------------------------------------------------- the admin's players and settings
const cleanName = (v) => String(v ?? '').replace(/[\u0000-\u001f<>"&]/g, '').trim().slice(0, 20);
function cleanMoney(v, what) {
	const n = Number(v);
	if (!Number.isFinite(n) || n < 0 || n > 1e9) throw fail(400, `${what} must be a number of 0 or more`);
	return round2(n);
}
const cleanColor = (v) => (/^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null);
function addPlayer(body) {
	const name = cleanName(body.name);
	if (!name) throw fail(400, 'Type a name');
	if (state.players.length >= MAX_PLAYERS) throw fail(409, `That's ${MAX_PLAYERS} players — the most there can be`);
	// two people with the same name (two Robins): add an initial - "Robin B" - so the board can tell them apart
	if (state.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) throw fail(409, `There is already a player called ${name} — add an initial, e.g. ${name} ${name === 'B' ? 'C' : 'B'}`);
	const balance = cleanMoney(body.balance ?? state.game.startCash, 'The balance');
	const color = cleanColor(body.color) || nextColor();
	const p = { id: 'p' + state.nextId++, name, color, balance };
	const say = cleanName(body.say || ''); // e.g. added from "Names already recorded" with its own spelling
	if (say) p.say = say;
	state.players.push(p);
	log(`${name} added with ${money(balance)}`);
	queueVoice(p);
	return p;
}
function updatePlayer(body) {
	const p = playerById(String(body.id));
	if (!p) throw fail(404, 'No such player');
	if ('name' in body) {
		const name = cleanName(body.name);
		if (!name) throw fail(400, 'Type a name');
		if (state.players.some((q) => q !== p && q.name.toLowerCase() === name.toLowerCase())) throw fail(409, `There is already a player called ${name}`);
		if (name !== p.name) {
			const before = spokenName(p).toLowerCase();
			log(`${p.name} renamed to ${name}`);
			p.name = name;
			if (!p.say && spokenName(p).toLowerCase() !== before) queueVoice(p); // their name clips say the new name
		}
	}
	if ('color' in body) p.color = cleanColor(body.color) || p.color;
	if ('balance' in body || 'adjust' in body) {
		const before = p.balance;
		const after = 'balance' in body ? cleanMoney(body.balance, 'The balance') : round2(before + Number(body.adjust));
		if (!Number.isFinite(after) || after < 0) throw fail(400, 'A balance can\'t go below 0');
		p.balance = after;
		if (after !== before) log(`Balance: ${p.name} ${money(before)} → ${money(after)} (admin)`);
	}
}
/** the same top-up for every player there is now (e.g. a bonus for the second half of the night) */
function addToEveryone(body) {
	const amount = cleanMoney(body.amount, 'The amount');
	if (!amount) throw fail(400, 'Type an amount of more than 0');
	if (!state.players.length) throw fail(409, 'There are no players yet');
	for (const p of state.players) p.balance = round2(p.balance + amount);
	log(`Balance: ${money(amount)} added to all ${state.players.length} players (admin)`);
	return state.players.length;
}
function removePlayer(id) {
	const p = playerById(id);
	if (!p) throw fail(404, 'No such player');
	for (const betId of Object.keys(state.round.bets)) takeBack(id, betId, null);
	bj.removePlayer(id); // their blackjack and poker chips go back too
	pk.removePlayer(id);
	delete state.round.actions[id];
	delete state.lastBets[id];
	endSessions((s) => s.playerId === id);
	for (const [c, v] of joinCodes) if (v.playerId === id) joinCodes.delete(c);
	state.players = state.players.filter((q) => q !== p);
	log(`${p.name} removed (balance was ${money(p.balance)})`);
}
function updateSettings(body) {
	// every value is checked into a copy first, so one bad value changes nothing
	const s = { ...state.settings }, r = state.round;
	const whole = (v, lo, hi, what) => {
		const n = Math.round(Number(v));
		if (!Number.isFinite(n) || n < lo || n > hi) throw fail(400, `${what} must be ${lo}–${hi}`);
		return n;
	};
	if ('spinSeconds' in body) s.spinSeconds = whole(body.spinSeconds, 3, 30, 'Spin time');
	if ('countdownSeconds' in body) s.countdownSeconds = whole(body.countdownSeconds, 5, 600, 'The countdown');
	if ('resultSeconds' in body) s.resultSeconds = whole(body.resultSeconds, 3, 120, 'Result time');
	if ('currency' in body) s.currency = String(body.currency).replace(/[<>"&]/g, '').slice(0, 3);
	if ('denoms' in body) {
		const list = [...new Set((Array.isArray(body.denoms) ? body.denoms : []).map(Number).filter((v) => v > 0 && v <= 1e6).map(round2))].sort((a, b) => a - b);
		if (!list.length || list.length > 8) throw fail(400, 'Give 1 to 8 chip values');
		s.denoms = list;
	}
	if ('showJoin' in body) s.showJoin = !!body.showJoin; // the big "scan to join" QR on the TV
	if ('wifiName' in body) s.wifiName = String(body.wifiName ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 32); // the network phones join, shown on that card (a Wi-Fi name is at most 32 characters)
	if ('bjBetSeconds' in body) s.bjBetSeconds = whole(body.bjBetSeconds, 5, 300, 'The blackjack betting time');
	if ('bjTurnSeconds' in body) s.bjTurnSeconds = whole(body.bjTurnSeconds, 10, 300, 'The time to play a hand');
	if ('bjResultSeconds' in body) s.bjResultSeconds = whole(body.bjResultSeconds, 3, 60, 'The blackjack result time');
	if ('pkBetSeconds' in body) s.pkBetSeconds = whole(body.pkBetSeconds, 5, 300, 'The poker betting time');
	if ('pkTurnSeconds' in body) s.pkTurnSeconds = whole(body.pkTurnSeconds, 5, 300, 'The time to decide');
	if ('pkResultSeconds' in body) s.pkResultSeconds = whole(body.pkResultSeconds, 3, 60, 'The poker result time');
	if ('ballSound' in body) s.ballSound = ['synth', 'eleven'].includes(body.ballSound) ? body.ballSound : 'real'; // a recording, the made one, or the browser's
	if ('ballTiming' in body) {
		// a recording's timing, set on the admin page: when in it the ball lands, and where to cut it off
		const t = body.ballTiming || {}, file = String(t.file || '');
		if (!/^spin-\d{1,2}\.mp3$/.test(file)) throw fail(400, 'Which recording?');
		const time = (v, what) => {
			if (v == null || v === '') return null;
			const n = Math.round(Number(v) * 1000) / 1000;
			if (!Number.isFinite(n) || n < 0 || n > 600) throw fail(400, `${what} must be a time in the recording`);
			return n;
		};
		const land = time(t.land, 'The landing'), end = time(t.end, 'The cut');
		if (land != null && end != null && end <= land) throw fail(400, 'The cut has to come after the ball lands');
		s.ballTiming = { ...(s.ballTiming || {}) };
		if (land == null && end == null) delete s.ballTiming[file];
		else s.ballTiming[file] = { land, end };
	}
	if ('auto' in body) s.auto = !!body.auto;
	Object.assign(state.settings, s); // all good: now they count
	if ('auto' in body) {
		if (!s.auto) r.closesAt = null; // a countdown that's running stops
		startCountdown();
	}
	schedule();
}
function roundAction(action, body) {
	const r = state.round;
	if (state.game.ended) throw fail(409, 'This round is over — start a new one');
	if (action === 'close') {
		if (r.phase !== 'betting') throw fail(409, 'Bets are already closed');
		closeBets(false);
	} else if (action === 'spin') {
		if (r.phase === 'betting') closeBets(true);
		else if (r.phase === 'closed') startSpin();
		else throw fail(409, r.phase === 'spinning' ? 'The wheel is already spinning' : 'Start the next spin first');
	} else if (action === 'result') {
		const n = Number(body.n);
		if (!isPocket(n)) throw fail(400, 'Pick a number');
		if (r.phase !== 'betting' && r.phase !== 'closed') throw fail(409, r.phase === 'spinning' ? 'The wheel is spinning' : 'Start the next spin first');
		r.spin = null;
		log(`Spin ${r.no}: ${lbl(n)} was typed in by the admin (real wheel)`);
		resolve(n);
	} else if (action === 'next') {
		if (r.phase !== 'result') throw fail(409, 'The spin has no result yet');
		nextRound();
	} else if (action === 'void') voidRound();
	else throw fail(404, 'Not found');
}

// ================================================================ what each screen is sent (server-sent events)
const clients = new Set(); // { res, playerKey, adminKey }
function onlinePlayers() {
	const on = new Set();
	for (const c of clients) {
		const s = c.playerKey && state.sessions[c.playerKey];
		if (s && !expired(s)) on.add(s.playerId);
	}
	return on;
}
function lanAddresses() {
	const score = (a) => (a.startsWith('192.168.') ? 3 : a.startsWith('10.') || /^172\.(1[6-9]|2\d|3[01])\./.test(a) ? 2 : a.startsWith('169.254.') ? 0 : 1);
	const out = [];
	for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
	return out.sort((a, b) => score(b) - score(a));
}
const withPort = (host) => host + (PORT === 80 ? '' : ':' + PORT);
function publicState(online) {
	const r = state.round, s = state.settings;
	return {
		now: Date.now(),
		settings: { spinSeconds: s.spinSeconds, auto: s.auto, countdownSeconds: s.countdownSeconds, resultSeconds: s.resultSeconds, denoms: s.denoms, currency: s.currency, showJoin: s.showJoin, wifiName: s.wifiName || '', ballSound: s.ballSound || 'real', ballTiming: s.ballTiming || {}, bjBetSeconds: s.bjBetSeconds, bjTurnSeconds: s.bjTurnSeconds, bjResultSeconds: s.bjResultSeconds, pkBetSeconds: s.pkBetSeconds, pkTurnSeconds: s.pkTurnSeconds, pkResultSeconds: s.pkResultSeconds },
		// once a round is paid, its chips are back in the balances (they stay on the felt only to be seen)
		players: state.players.map((p) => ({
			id: p.id,
			name: p.name,
			color: p.color,
			balance: p.balance,
			onTable: round2((r.phase === 'result' ? 0 : stakeOf(p.id)) + bj.stakeOf(p.id) + pk.stakeOf(p.id)), // roulette + blackjack + poker
			online: online.has(p.id),
			streak: p.streak || 0, // wins in a row
			voice: p.voice?.status === 'ready' ? p.voice.clips : null // their name clips: { win, lead, round }
		})),
		round: {
			no: r.no,
			phase: r.phase,
			bets: r.bets,
			closesAt: r.closesAt,
			closedAt: r.closedAt ?? null,
			spinAt: r.spinAt,
			spin: r.spin, // the number is in here from the moment it spins - bets are closed by then
			result: r.result,
			payouts: r.payouts,
			resolvedAt: r.resolvedAt
		},
		bj: bj.view(), // the blackjack table (the dealer's face-down card and the shoe stay secret)
		pk: pk.view(), // the poker table (the dealer's cards stay secret until everyone has decided)
		history: state.history.slice(0, 40).map((h) => ({ no: h.no, n: h.n })),
		game: (({ no, startedAt, endsAt, startCash, closing, ended, endedAt, standings, biggestWin, bestStreak }) => ({ no, startedAt, endsAt, startCash, closing, ended, endedAt, standings: ended ? standings : null, biggestWin, bestStreak: bestStreak || null }))(state.game),
		pastGames: state.pastGames.slice(0, 6).map((x) => ({ no: x.no, endedAt: x.endedAt, top: x.standings.slice(0, 3) })),
		join: withPort(lanAddresses()[0] || 'localhost')
	};
}
// the "join the Wi-Fi" QR on the TV's big card: the admin page's Wi-Fi name and WIFI_PASSWORD from .env, in
// the form phone cameras read. Only the TV's stream carries it: the phones are on the Wi-Fi already.
function wifiQr() {
	const name = state.settings.wifiName;
	if (!name || !WIFI_PASSWORD) return null;
	const esc = (t) => t.replace(/[\\;,:"]/g, '\\$&'); // the format's special characters
	const text = `WIFI:T:WPA;S:${esc(name)};P:${esc(WIFI_PASSWORD)};;`;
	return Buffer.byteLength(text) <= 106 ? text : null; // what the TV's QR maker (public/qr.js) holds
}
const wifiQrState = () => (!WIFI_PASSWORD ? 'off' : !state.settings.wifiName ? 'noname' : wifiQr() ? 'on' : 'long');
function messageFor(c, base, online) {
	const msg = { ...base };
	if (c.tv) msg.wifiQr = wifiQr();
	if (c.playerKey !== undefined) {
		const s = c.playerKey && state.sessions[c.playerKey], p = s && !expired(s) && playerById(s.playerId);
		msg.me = p
			? { id: p.id, name: p.name, color: p.color, balance: p.balance, canUndo: !!state.round.actions[p.id]?.length, canRepeat: !!Object.keys(state.lastBets[p.id] || {}).length, bj: bj.meFor(p.id), pk: pk.meFor(p.id), last: p.last || null }
			: { signedOut: !!c.playerKey };
	}
	if (c.adminKey !== undefined) {
		const s = c.adminKey && state.sessions[c.adminKey];
		msg.admin =
			s && !expired(s)
				? {
						players: state.players.map((p) => ({
							id: p.id,
							phone: { online: online.has(p.id), signedIn: phoneSignedIn(p.id) },
							code: codeFor(p.id),
							voice: { status: p.voice?.status || (ELEVEN_KEY() ? 'making' : 'off'), say: p.say || '', error: p.voice?.error || null }
						})),
						addresses: lanAddresses().map(withPort),
						passwordInEnv: !!ENV_PASSWORD,
						wifiQr: wifiQrState(), // on / off (no WIFI_PASSWORD) / noname / long: never the password itself
						nextColor: nextColor(),
						savedNames: savedNames(),
						joinPausedUntil: joinPausedFor() ? joinPausedUntil : null,
						log: state.log.slice(0, 120),
						history: state.history.slice(0, 60)
					}
				: { signedOut: !!c.adminKey };
	}
	return 'data: ' + JSON.stringify(msg) + '\n\n';
}
let sendQueued = false;
function changed() {
	save();
	if (sendQueued) return;
	sendQueued = true;
	setTimeout(() => {
		sendQueued = false;
		const online = onlinePlayers(), base = publicState(online);
		for (const c of clients) c.res.write(messageFor(c, base, online));
	}, 25);
}
function openStream(req, res, url) {
	// who's watching: ?as=play sends "me", ?as=admin sends the admin's extras (only with the right cookie),
	// ?as=tv the Wi-Fi QR (anyone who can reach this is on the Wi-Fi or the laptop already)
	// a cookie that no longer works (signed out, expired) shows as "signed out" rather than a fresh visitor
	const as = url.searchParams.get('as'), cookies = parseCookies(req.headers.cookie);
	const keyFor = (role) => sessionOf(req, role)?.key ?? (cookies[COOKIE[role]] ? 'stale' : null);
	const c = { res, tv: as === 'tv' };
	if (as === 'play') c.playerKey = keyFor('player');
	if (c.playerKey && c.playerKey !== 'stale') rememberDevice(req, c.playerKey).catch(() => {}); // never stops the stream
	if (as === 'admin') c.adminKey = keyFor('admin');
	res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/event-stream', Connection: 'keep-alive' });
	res.write('retry: 2000\n\n');
	clients.add(c);
	const ping = setInterval(() => res.write(': ping\n\n'), 20e3);
	req.on('close', () => {
		clearInterval(ping);
		clients.delete(c);
		changed();
	});
	changed();
}

// ================================================================ HTTP
const HEADERS = {
	'X-Content-Type-Options': 'nosniff',
	'Referrer-Policy': 'no-referrer',
	'X-Frame-Options': 'DENY',
	'Cache-Control': 'no-store',
	'Content-Security-Policy': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"
};
const FILES = {
	'/': ['play.html', 'text/html'],
	'/tv': ['tv.html', 'text/html'],
	'/admin': ['admin.html', 'text/html'],
	'/bets.js': ['bets.js', 'text/javascript'],
	'/board.js': ['board.js', 'text/javascript'],
	'/fx.js': ['fx.js', 'text/javascript'],
	'/qr.js': ['qr.js', 'text/javascript'],
	'/cards.js': ['cards.js', 'text/javascript'],
	'/logo-felt.png': ['logo-felt.png', 'image/png'], // the logo printed on the card tables' felt
	'/felt-blackjack.png': ['felt-blackjack.png', 'image/png'], // and the games' names
	'/felt-poker.png': ['felt-poker.png', 'image/png'],
	'/common.css': ['common.css', 'text/css'],
	'/offline': ['../index.html', 'text/html'] // the stand-alone board, for a night without Wi-Fi
};
function sendJson(res, status, obj) {
	res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8' });
	res.end(JSON.stringify(obj));
}
async function readJson(req) {
	if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw fail(415, 'Send JSON');
	const chunks = [];
	let size = 0;
	for await (const chunk of req) {
		size += chunk.length;
		if (size > 16384) throw fail(413, 'Too big');
		chunks.push(chunk);
	}
	try {
		const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
		if (v && typeof v === 'object' && !Array.isArray(v)) return v;
	} catch {
		/* falls through */
	}
	throw fail(400, 'Bad JSON');
}
// a POST from another site's page (with this browser's cookies) is refused; SameSite=Strict cookies also stop it
function sameOrigin(req) {
	const o = req.headers.origin;
	if (!o) return true;
	try {
		return new URL(o).host === req.headers.host;
	} catch {
		return false;
	}
}

async function handlePost(req, res, pathname) {
	if (!sameOrigin(req)) throw fail(403, 'Wrong origin');
	const body = await readJson(req);
	const ip = req.socket.remoteAddress || '?';

	if (pathname === '/api/tv-hello') {
		// a TV screen opened: how many pixels its browser really draws (a TV stick often draws less than the TV has)
		const n = (v) => Math.round(Number(v) || 0), dpr = Math.round((Number(body.dpr) || 1) * 100) / 100;
		const seen = `${ip}|${n(body.w)}x${n(body.h)}|${!!body.full}`; // the same screen again within a minute isn't news
		if (Date.now() - (tvHelloAt.get(seen) || 0) > 60000) {
			if (tvHelloAt.size > 200) tvHelloAt.clear();
			tvHelloAt.set(seen, Date.now());
			const ua = String(body.ua ?? '').replace(/[^\x20-\x7e]/g, '?').slice(0, 160);
			const scale = Math.round((Number(body.scale) || 1) * 1000) / 1000, sound = String(body.sound || '').replace(/[^a-z ]/gi, '').slice(0, 40);
			console.log(`  TV screen (${ip})${body.full ? ' FULL SCREEN' : ''}: it draws ${n(body.sw * dpr)}x${n(body.sh * dpr)} pixels (screen ${n(body.sw)}x${n(body.sh)} at ${dpr}x); the page is laid out ${n(body.w)}x${n(body.h)}${scale !== 1 ? `, shrunk ${scale}x` : ''}${Number(body.zoom) && Number(body.zoom) !== 1 ? `, shrunk by the page ${Math.round(Number(body.zoom) * 1000) / 1000}x` : ''}${sound ? `; sound ${sound}` : ''}\n    ${ua}`);
		}
		return sendJson(res, 200, { ok: true });
	}
	if (pathname === '/api/tv-problem') {
		// the TV page couldn't start (an old TV browser): say which browser here and in the admin log
		if (Date.now() - (tvProblemAt.get(ip) || 0) > 60000) {
			tvProblemAt.set(ip, Date.now());
			const clean = (s, n) => String(s ?? '').replace(/[^\x20-\x7e]/g, '?').slice(0, n);
			const problems = (Array.isArray(body.problems) ? body.problems : []).slice(0, 5).map((p) => clean(p, 200));
			console.log(`\n  ! The TV page couldn't start (${ip})\n    browser: ${clean(body.ua, 300)}\n    page:    ${clean(body.url, 200)}${problems.map((p) => '\n    ' + p).join('')}\n`);
			log(`The TV page couldn't start on ${ip}: ${clean(body.ua, 160)}`);
		}
		return sendJson(res, 200, { ok: true });
	}
	if (pathname === '/api/join') {
		const paused = joinPausedFor();
		if (paused) throw fail(429, `Joining is paused for ${paused}s after too many wrong codes — ask the host`);
		const wait = lockedFor(ip);
		if (wait) throw fail(429, `Too many wrong codes — try again in ${wait}s`);
		const device = await deviceOf(req); // looked up first: nothing below waits, so a code can't be used twice
		const code = String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
		const j = joinCodes.get(code);
		if (!j || j.expiresAt < Date.now() || !playerById(j.playerId)) {
			failedTry(ip);
			wrongJoinCode();
			changed();
			throw fail(403, 'That code doesn\'t work — ask the host for a new one');
		}
		failures.delete(ip);
		joinCodes.delete(code); // a code works once
		endSessions((s) => s.role === 'player' && s.playerId === j.playerId); // one phone per player
		const s = startSession(res, 'player', j.playerId);
		if (device) {
			// this phone is this player now: an earlier player's login on it keeps working in its own browser,
			// but another browser on this phone gets this player
			for (const x of Object.values(state.sessions)) if (x.device === device) delete x.device;
			s.device = device;
		}
		log(`${playerById(j.playerId).name} joined on a phone`);
		changed();
		return sendJson(res, 200, { ok: true });
	}
	if (pathname === '/api/rejoin') {
		// a phone with no working cookie asks first: if it's the Wi-Fi device a player joined on (and that login
		// still stands - not signed out, not replaced by a new code, not run out), it's let straight back in
		if (Date.now() - (rejoinAt.get(ip) || 0) < 1500) throw fail(429, 'Wait a moment and try again');
		rejoinAt.set(ip, Date.now());
		const device = await deviceOf(req);
		const known = device && Object.values(state.sessions).filter((x) => x.role === 'player' && x.device === device && !expired(x) && playerById(x.playerId));
		const was = known && known.sort((a, b) => b.created - a.created)[0];
		if (!was) throw fail(404, 'This phone isn\'t joined yet — type the word the host gives you');
		const s = startSession(res, 'player', was.playerId);
		s.device = device;
		s.created = was.created; // it runs out when the phone's first login does
		log(`${playerById(was.playerId).name}'s phone came back in another browser (same Wi-Fi device)`);
		changed();
		return sendJson(res, 200, { ok: true });
	}
	if (pathname === '/api/admin/login') {
		const wait = lockedFor(ip);
		if (wait) throw fail(429, `Too many wrong passwords — try again in ${wait}s`);
		if (!checkAdminPassword(body.password)) {
			failedTry(ip);
			throw fail(403, 'Wrong password');
		}
		failures.delete(ip);
		startSession(res, 'admin');
		log('Admin logged in');
		changed();
		return sendJson(res, 200, { ok: true });
	}

	if (pathname.startsWith('/api/play/')) {
		const s = sessionOf(req, 'player');
		if (!s) throw fail(401, 'This phone isn\'t joined — ask the host for a code');
		playAction(s.playerId, pathname.slice('/api/play/'.length), body);
		changed();
		return sendJson(res, 200, { ok: true });
	}

	if ((pathname === '/api/test/bj-stack' || pathname === '/api/test/pk-stack') && process.env.CASINONIGHT_TEST_HOOKS === '1') {
		if (!sessionOf(req, 'admin')) throw fail(401, 'Log in as the admin');
		(pathname === '/api/test/pk-stack' ? pk : bj).stack((Array.isArray(body.cards) ? body.cards : []).map(Number).filter((c) => Number.isInteger(c) && c >= 0 && c < 52));
		return sendJson(res, 200, { ok: true });
	}
	if (pathname.startsWith('/api/admin/')) {
		const s = sessionOf(req, 'admin');
		if (!s) throw fail(401, 'Log in as the admin');
		const action = pathname.slice('/api/admin/'.length);
		let reply = { ok: true };
		if (action === 'logout') {
			delete state.sessions[s.key];
			res.setHeader('Set-Cookie', `${COOKIE.admin}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
		} else if (action === 'password') {
			if (ENV_PASSWORD) throw fail(409, 'The admin password is set in the .env file — change it there and restart the server');
			if (!checkAdminPassword(body.current)) throw fail(403, 'The current password is wrong');
			const next = String(body.next || '');
			if (next.length < 6) throw fail(400, 'Use at least 6 characters');
			setAdminPassword(next);
			endSessions((x) => x.role === 'admin' && x !== state.sessions[s.key]); // other admin logins end
			log('Admin password changed');
		} else if (action === 'player/add') reply.id = addPlayer(body).id;
		else if (action === 'player/update') updatePlayer(body);
		else if (action === 'players/add-all') reply.count = addToEveryone(body);
		else if (action === 'player/remove') removePlayer(String(body.id));
		else if (action === 'player/voice') {
			// how to say the name (blank = the name itself), and/or record it again (a take you didn't like)
			const p = playerById(String(body.id));
			if (!p) throw fail(404, 'No such player');
			if (!ELEVEN_KEY()) throw fail(409, 'Add ELEVENLABS_API_KEY to .env (and restart the server) to give players a voice');
			if ('say' in body) p.say = cleanName(String(body.say).slice(0, 40)) || undefined;
			queueVoice(p, !!body.remake);
		} else if (action === 'voice/forget') forgetName(body.spoken);
		else if (action === 'player/code') {
			const p = playerById(String(body.id));
			if (!p) throw fail(404, 'No such player');
			reply.code = makeCode(p.id);
		} else if (action === 'player/signout') {
			const p = playerById(String(body.id));
			if (!p) throw fail(404, 'No such player');
			endSessions((x) => x.role === 'player' && x.playerId === p.id);
			log(`${p.name}'s phone signed out`);
		} else if (action === 'phones/signout') {
			endSessions((x) => x.role === 'player');
			joinCodes.clear();
			log('Every phone signed out');
		} else if (action === 'settings') updateSettings(body);
		else if (action === 'game/end-time') setEndTime(body);
		else if (action === 'game/end') {
			if (state.game.ended) throw fail(409, 'This round is already over');
			state.game.endsAt = Date.now();
			log(`Round ${state.game.no} ended by the admin`);
			timeUp();
		} else if (action === 'game/new') startNewGame(body);
		else if (action.startsWith('round/')) roundAction(action.slice(6), body);
		else if (action.startsWith('bj/')) bj.admin(action.slice(3)); // deal now, cancel the hand
		else if (action.startsWith('pk/')) pk.admin(action.slice(3));
		else throw fail(404, 'Not found');
		changed();
		return sendJson(res, 200, reply);
	}
	throw fail(404, 'Not found');
}

const server = http.createServer(async (req, res) => {
	try {
		// the path as sent ("//x" is a path here, not another host; "//" alone used to throw)
		const url = new URL('http://x' + (req.url.startsWith('/') ? req.url : '/'));
		if (req.method === 'GET' && url.pathname === '/api/stream') return openStream(req, res, url);
		if (req.method === 'POST' && url.pathname.startsWith('/api/')) return await handlePost(req, res, url.pathname);
		if (req.method === 'GET' && Object.hasOwn(FILES, url.pathname)) {
			const [file, type] = FILES[url.pathname];
			const body = fs.readFileSync(path.join(PUBLIC, file));
			res.writeHead(200, { ...HEADERS, 'Content-Type': type.startsWith('image/') ? type : type + '; charset=utf-8' });
			return res.end(body);
		}
		// the announcer's clips (scripts/announcer.js), the ball sounds (scripts/sounds.js) and players' name
		// clips: plain names only, so nothing else can be asked for
		const voice = /^\/(voice|sounds)\/([a-z0-9-]+\.mp3|manifest\.json)$/.exec(url.pathname), named = /^\/voice\/names\/([0-9a-f]{40}\.mp3)$/.exec(url.pathname);
		if (req.method === 'GET' && (voice || named)) {
			const file = voice ? path.join(PUBLIC, voice[1], voice[2]) : path.join(NAME_CLIPS, named[1]);
			const name = voice ? voice[2] : named[1];
			if (!fs.existsSync(file)) return sendJson(res, 404, { error: 'Not made yet' });
			res.writeHead(200, { ...HEADERS, 'Content-Type': name.endsWith('.mp3') ? 'audio/mpeg' : 'application/json; charset=utf-8' });
			return res.end(fs.readFileSync(file));
		}
		if (req.method === 'GET' && url.pathname === '/favicon.ico') {
			res.writeHead(204, HEADERS);
			return res.end();
		}
		sendJson(res, 404, { error: 'Not found' });
	} catch (e) {
		if (!e.status) console.error(e);
		if (!res.headersSent) sendJson(res, e.status || 500, { error: e.status ? e.message : 'Something went wrong on the server' });
		else res.end();
	}
});

// ================================================================ start
if (ENV_PASSWORD) {
	// .env changed since last time: the new password takes over and old admin logins end
	if (!checkAdminPassword(ENV_PASSWORD)) {
		setAdminPassword(ENV_PASSWORD);
		endSessions((s) => s.role === 'admin');
		log('Admin password set from .env');
		saveNow();
	}
} else if (!state.admin || process.argv.includes('--new-admin-password')) {
	const pw = `${randomWord(4)}-${randomWord(4)}`;
	setAdminPassword(pw);
	endSessions((s) => s.role === 'admin');
	log('A new admin password was made');
	saveNow();
	console.log(`\n  ┌────────────────────────────────────────────┐\n  │  ADMIN PASSWORD:  ${pw.padEnd(25)}│\n  │  (or set ADMIN_PASSWORD in .env)            │\n  └────────────────────────────────────────────┘`);
}
endSessions(expired); // phone and admin logins that ran out since last time
schedule(); // a spin or countdown that was running when the server stopped carries on
bj.schedule(); // and a blackjack hand
pk.schedule(); // and a poker hand
scheduleGame(); // and so does the round's end time (if it passed while stopped, time is up now)
checkVoices(); // and players' name clips that weren't finished
server.listen(PORT, '0.0.0.0', () => {
	const lan = lanAddresses().map(withPort);
	console.log(`\n  CasinoNight is running\n`);
	console.log(`  TV screen   http://localhost:${PORT}/tv`);
	console.log(`  Admin       http://localhost:${PORT}/admin`);
	console.log(`  Phones      ${lan.length ? lan.map((a) => 'http://' + a).join('   or   ') : '(no Wi-Fi address found)'}`);
	console.log(`\n  Saved in ${STATE_FILE}\n  Stop with Ctrl+C\n`);
});
server.on('error', (e) => {
	console.error(e.code === 'EADDRINUSE' ? `\nPort ${PORT} is already in use - is the server already running?\n` : e);
	process.exit(1);
});
for (const sig of ['SIGINT', 'SIGTERM'])
	process.on(sig, () => {
		saveNow();
		process.exit(0);
	});
