// CasinoNight - sound effects (made by the browser with Web Audio, plus the recorded ball from
// public/sounds), the announcer's voice, and confetti. Browsers only allow sound after the person has clicked or tapped the page, so a page
// calls unlockAudio() from its first click / tap.
import { WHEEL, RED, DZ } from './bets.js';

const STEP = 360 / WHEEL.length;
let ctx = null, out = null, noise = null;
let soundOn = localStorage.getItem('rn.sound') !== 'off';
let voiceOn = localStorage.getItem('rn.voice') !== 'off';

export function unlockAudio() {
	try {
		if (!ctx) {
			ctx = new (window.AudioContext || window.webkitAudioContext)();
			out = ctx.createGain();
			out.gain.value = 0.8;
			out.connect(ctx.destination);
		}
		if (ctx.state === 'suspended') ctx.resume();
	} catch {
		/* no audio on this device */
	}
}
export const audioReady = () => !!ctx && ctx.state === 'running';
export const isSoundOn = () => soundOn;
export const isVoiceOn = () => voiceOn;
export function setSound(on) {
	soundOn = on;
	localStorage.setItem('rn.sound', on ? 'on' : 'off');
	if (on) unlockAudio();
	else if (window.speechSynthesis) window.speechSynthesis.cancel();
}
export function setVoice(on) {
	voiceOn = on;
	localStorage.setItem('rn.voice', on ? 'on' : 'off');
	if (!on && window.speechSynthesis) window.speechSynthesis.cancel();
}
const live = () => soundOn && audioReady();
const at0 = () => ctx.currentTime + 0.01;

function noiseBuffer() {
	if (!noise) {
		noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
		const d = noise.getChannelData(0);
		for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
	}
	return noise;
}
function tone(freq, at, dur, { type = 'sine', gain = 0.2, attack = 0.005, lowpass = 0 } = {}) {
	const o = ctx.createOscillator(), g = ctx.createGain();
	o.type = type;
	o.frequency.value = freq;
	g.gain.setValueAtTime(0, at);
	g.gain.linearRampToValueAtTime(gain, at + attack);
	g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
	let node = o;
	if (lowpass) {
		const f = ctx.createBiquadFilter();
		f.type = 'lowpass';
		f.frequency.value = lowpass;
		node = node.connect(f);
	}
	node.connect(g).connect(out);
	o.start(at);
	o.stop(at + dur + 0.05);
}
function burst(at, dur, { freq = 3000, q = 1, gain = 0.4 } = {}) {
	const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
	s.buffer = noiseBuffer();
	f.type = 'bandpass';
	f.frequency.value = freq;
	f.Q.value = q;
	g.gain.setValueAtTime(gain, at);
	g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
	s.connect(f).connect(g).connect(out);
	s.start(at, Math.random());
	s.stop(at + dur + 0.02);
}
function sparkle(at, n) {
	for (let i = 0; i < n; i++) tone(2200 + Math.random() * 2600, at + i * 0.055 + Math.random() * 0.03, 0.22, { gain: 0.045 });
}
const C5 = 523.25, E5 = 659.25, G5 = 783.99, C6 = 1046.5, E6 = 1318.5, G6 = 1568;

export const sfx = {
	/** a chip put down */
	chip() {
		if (!live()) return;
		const t = at0();
		burst(t, 0.035, { freq: 2600, q: 2.5, gain: 0.45 });
		burst(t + 0.05, 0.03, { freq: 3400, q: 3, gain: 0.3 });
	},
	/** a playing card dealt onto the felt */
	card() {
		if (!live()) return;
		const t = at0();
		burst(t, 0.045, { freq: 1900, q: 0.7, gain: 0.32 });
		burst(t + 0.03, 0.03, { freq: 4800, q: 1.5, gain: 0.18 });
	},
	/** the ball over a fret */
	tick(level = 0.28) {
		if (live()) burst(at0(), 0.014, { freq: 4200, q: 4, gain: level });
	},
	/** the ball hitting a pocket */
	clack(level = 0.7) {
		if (!live()) return;
		const t = at0();
		burst(t, 0.06, { freq: 1700, q: 1.2, gain: level });
		tone(620, t, 0.08, { type: 'triangle', gain: level * 0.15 });
	},
	/** "no more bets" */
	bell() {
		if (!live()) return;
		const t = at0();
		tone(880, t, 1.4, { gain: 0.16 });
		tone(1318.5, t + 0.2, 1.6, { gain: 0.14 });
	},
	/** the last seconds of a countdown */
	beep(high) {
		if (live()) tone(high ? 1320 : 990, at0(), 0.12, { type: 'square', gain: 0.05, lowpass: 3000 });
	},
	win() {
		if (!live()) return;
		const t = at0();
		[C5, E5, G5, C6].forEach((f, i) => tone(f, t + i * 0.1, 0.35, { type: 'triangle', gain: 0.22 }));
		[C6, E6, G6].forEach((f) => tone(f, t + 0.42, 0.9, { type: 'triangle', gain: 0.11 }));
		sparkle(t + 0.4, 8);
	},
	bigWin() {
		if (!live()) return;
		const t = at0();
		[C5, E5, G5, C6, E5, G5, C6, E6].forEach((f, i) => tone(f, t + i * 0.085, 0.3, { type: 'triangle', gain: 0.22 }));
		[C6, E6, G6, 2093].forEach((f) => tone(f, t + 0.72, 1.4, { type: 'triangle', gain: 0.1 }));
		sparkle(t + 0.6, 18);
	},
	lose() {
		if (!live()) return;
		const t = at0();
		[392, 349.23, 293.66].forEach((f, i) => tone(f, t + i * 0.17, 0.32, { type: 'sine', gain: 0.11 }));
	},
	/** the end of a round: a little brass fanfare */
	fanfare() {
		if (!live()) return;
		const t = at0(), b = (f, s, d) => tone(f, t + s, d, { type: 'sawtooth', gain: 0.09, attack: 0.02, lowpass: 2200 });
		b(392, 0, 0.16), b(523.25, 0.18, 0.16), b(659.25, 0.36, 0.16), b(783.99, 0.54, 0.5), b(659.25, 1.06, 0.16), b(783.99, 1.24, 1.2);
		b(523.25, 1.24, 1.2), b(392, 1.24, 1.2);
		sparkle(t + 1.2, 14);
	}
};

// ---------------------------------------------------------------- the ball: recorded sounds
// public/sounds/: spin-N.mp3, a recording of a whole spin that ends with the ball settling (your own), and
// from `npm run sounds` rolling loops and drops that end with the ball's click into a pocket. Loaded once the page has sound; until then (or without them) the ball sound is made by the browser.
let ballRaw = null, ballBufs = null, ballBusy = false;
function ballSounds() {
	if (ballBufs || ballBusy || !ctx) return ballBufs;
	ballBusy = true;
	(async () => {
		if (!ballRaw) {
			const res = await fetch('/sounds/manifest.json', { cache: 'no-store' });
			if (!res.ok) return; // not made: the browser's sound
			const m = await res.json();
			const get = (f) => fetch('/sounds/' + f).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(f))));
			ballRaw = { spinFiles: m.spin || [], spin: await Promise.all((m.spin || []).map(get)), roll: await Promise.all((m.roll || []).map(get)), drop: await Promise.all((m.drop || []).map(get)) };
		}
		const dec = (ab) => ctx.decodeAudioData(ab.slice(0));
		const spin = await Promise.all(ballRaw.spin.map(dec)), roll = await Promise.all(ballRaw.roll.map(dec)), drop = await Promise.all(ballRaw.drop.map(dec));
		if (spin.length || (roll.length && drop.length))
			ballBufs = {
				spin: spin.map((buf, i) => ({ file: ballRaw.spinFiles[i], buf, scale: level(buf, 0.85), settle: settleTime(buf) })),
				roll: roll.map((buf) => ({ buf, scale: level(buf, 0.5) })),
				drop: drop.map((buf) => ({ buf, scale: level(buf, 0.85), settle: settleTime(buf) }))
			};
	})().catch(() => {});
	return null;
}
/** start loading the ball sounds (call once the page has sound) */
export function warmBallSounds() {
	if (audioReady()) ballSounds();
}
/** for checking the sounds: each take's length, loudness and (for drops) when its last click is */
export const ballSoundInfo = () =>
	ballBufs && {
		spin: ballBufs.spin.map((x) => ({ file: x.file, seconds: +x.buf.duration.toFixed(2), scale: +x.scale.toFixed(2), settle: +x.settle.toFixed(2) })),
		roll: ballBufs.roll.map((x) => ({ seconds: +x.buf.duration.toFixed(2), scale: +x.scale.toFixed(2) })),
		drop: ballBufs.drop.map((x) => ({ seconds: +x.buf.duration.toFixed(2), scale: +x.scale.toFixed(2), settle: +x.settle.toFixed(2) }))
	};
function peakOf(buf) {
	let top = 0;
	for (let c = 0; c < buf.numberOfChannels; c++) {
		const d = buf.getChannelData(c);
		for (let i = 0; i < d.length; i++) if (Math.abs(d[i]) > top) top = Math.abs(d[i]);
	}
	return top;
}
/** the gain that brings a take's loudest moment to `target`, so every take plays at the same level */
const level = (buf, target) => Math.min(4, target / (peakOf(buf) || 1));
/**
 * When the ball's last click into the pocket is in a drop sound (seconds from its start): the last sudden
 * peak that's at least a third as loud as the loudest moment (the rattles after it are quieter).
 */
export function settleTime(buf) {
	const d = buf.getChannelData(0), win = Math.max(1, Math.round(buf.sampleRate * 0.01)), env = [];
	for (let i = 0; i + win <= d.length; i += win) {
		let m = 0;
		for (let j = i; j < i + win; j++) if (Math.abs(d[j]) > m) m = Math.abs(d[j]);
		env.push(m);
	}
	let top = 0;
	for (const v of env) if (v > top) top = v;
	for (let k = env.length - 1; k >= 4; k--) {
		const before = (env[k - 1] + env[k - 2] + env[k - 3] + env[k - 4]) / 4;
		if (env[k] >= top * 0.35 && env[k] >= before * 1.8) return (k * win) / buf.sampleRate;
	}
	return buf.duration * 0.7;
}

/**
 * The ball rolling. With the recorded sounds: a rolling loop whose pitch and level follow the ball's speed,
 * then a drop that starts so its last click is the moment the ball settles on screen. Without them: a noise
 * that follows the ball's speed, clicks as it crosses the frets once it has left the track, clacks on each
 * bounce and as it lands. Call frame() every animation frame of a spin: `landAt` is when the ball settles
 * (on the same clock as `t`). `o.kind` is the Ball sound setting: 'real' (a whole-spin recording if there is
 * one), 'eleven' (the made rolls and drops) or 'synth' (the browser's own); `o.timing` the recordings' saved
 * timing ({ 'spin-0.mp3': { land, end } }); `o.file` picks a recording (the admin page's test spin).
 */
export function createSpinSound() {
	let key = null, src = null, filt = null, gain = null, prev = null, landed = false;
	let mode = null, rec = null; // this spin: 'recorded' or 'browser'; the recorded sounds playing
	const BOUNCES = [1 / 2.75, 2 / 2.75, 2.5 / 2.75]; // where the drop's bounce touches down
	function stopRoll() {
		if (!src) return;
		try {
			gain.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
			src.stop(ctx.currentTime + 0.4);
		} catch {
			/* already stopped */
		}
		src = null;
	}
	function stopRec() {
		if (!rec) return;
		const now = ctx.currentTime;
		for (const n of rec.nodes)
			try {
				n.fade.gain.cancelScheduledValues(now);
				n.fade.gain.setTargetAtTime(0, now, 0.08);
				n.src.stop(now + 0.5);
			} catch {
				/* already stopped */
			}
		rec = null;
	}
	function stopAll() {
		stopRoll();
		stopRec();
	}
	function play(take, at, offset, loop) {
		const s = ctx.createBufferSource(), speed = ctx.createGain(), fade = ctx.createGain();
		s.buffer = take.buf;
		s.loop = loop;
		speed.gain.value = take.scale;
		s.connect(speed).connect(fade).connect(out);
		s.start(at, offset % take.buf.duration);
		return { src: s, speed, fade, scale: take.scale };
	}
	function startRec(bufs, t, landAt, o) {
		const now = ctx.currentTime, land = now + (landAt - t) / 1000, k = Math.abs(Math.round(key)) || 0;
		rec = { nodes: [], roll: null };
		if (now > land + 0.6) return; // opened after the ball had landed: nothing to hear
		if (bufs.spin.length && (o.kind !== 'eleven' || !bufs.roll.length)) {
			// a recording of a whole spin: its landing on the ball's landing; a shorter spin skips its start, and
			// it stops where the admin page cut it
			const take = bufs.spin.find((x) => x.file === o.file) || bufs.spin[k % bufs.spin.length];
			const tm = (o.timing || {})[take.file] || {};
			const landIn = tm.land != null ? tm.land : take.settle, cut = Math.min(tm.end != null ? tm.end : take.buf.duration, take.buf.duration);
			const startAt = land - landIn, skip = Math.max(0, now - startAt), endAt = startAt + cut;
			if (endAt <= now + 0.05) return;
			const r = play(take, Math.max(now, startAt), skip, false);
			const fadeIn = skip > 0 ? Math.min(0.4, (endAt - now) / 2) : 0;
			if (fadeIn) {
				r.fade.gain.setValueAtTime(0, now);
				r.fade.gain.linearRampToValueAtTime(1, now + fadeIn);
			}
			if (cut < take.buf.duration) {
				const fadeOut = Math.min(0.25, (endAt - Math.max(now, startAt) - fadeIn) / 2); // a short fade, not a click
				r.fade.gain.setValueAtTime(1, endAt - fadeOut);
				r.fade.gain.linearRampToValueAtTime(0, endAt);
				r.src.stop(endAt + 0.02);
			}
			rec.nodes.push(r);
			rec.clip = { file: take.file, startAt, endAt, landIn };
			return;
		}
		const roll = bufs.roll[k % bufs.roll.length], drop = bufs.drop[Math.floor(k / 7) % bufs.drop.length];
		const dropAt = land - drop.settle;
		if (dropAt - now > 0.6) {
			// on the track: fade in, then out as the drop starts
			const r = play(roll, now, Math.random() * roll.buf.duration, true);
			r.fade.gain.setValueAtTime(0, now);
			r.fade.gain.linearRampToValueAtTime(1, now + 0.3);
			r.fade.gain.setValueAtTime(1, dropAt - 0.25);
			r.fade.gain.linearRampToValueAtTime(0, dropAt + 0.15);
			r.src.stop(dropAt + 0.3);
			rec.roll = r;
			rec.nodes.push(r);
		}
		rec.nodes.push(play(drop, Math.max(now, dropAt), Math.max(0, now - dropAt), false));
	}
	return {
		frame(spinKey, pose, t, landAt, o = {}) {
			o = typeof o === 'string' ? { kind: o } : o;
			if (!live()) return stopAll();
			if (spinKey !== key) {
				stopAll();
				key = spinKey;
				prev = null;
				landed = false;
				mode = null;
			}
			if (!mode) mode = o.kind !== 'synth' && landAt && ballSounds() ? 'recorded' : 'browser';
			if (mode === 'recorded') {
				if (!rec) startRec(ballSounds(), t, landAt, o);
				else if (rec.roll && prev && t > prev.t) {
					// the ball slows: the roll gets lower and quieter
					const s = Math.sqrt(Math.min(Math.abs(pose.ball - prev.ball) / ((t - prev.t) / 1000) / 1400, 1));
					rec.roll.src.playbackRate.setTargetAtTime(0.8 + 0.28 * s, ctx.currentTime, 0.1);
					rec.roll.speed.gain.setTargetAtTime(rec.roll.scale * (0.45 + 0.55 * s), ctx.currentTime, 0.1);
				}
				prev = { t, ball: pose.ball, rel: pose.rel, drop: pose.drop };
				return;
			}
			if (pose.landed) {
				stopRoll();
				if (!landed) {
					landed = true;
					sfx.clack(0.85);
				}
				return;
			}
			if (!src) {
				src = ctx.createBufferSource();
				src.buffer = noiseBuffer();
				src.loop = true;
				filt = ctx.createBiquadFilter();
				filt.type = 'bandpass';
				filt.Q.value = 0.9;
				gain = ctx.createGain();
				gain.gain.value = 0;
				src.connect(filt).connect(gain).connect(out);
				src.start();
			}
			if (prev && t > prev.t) {
				const speed = Math.abs(pose.ball - prev.ball) / ((t - prev.t) / 1000); // degrees a second
				const s = Math.min(speed / 1400, 1), onTrack = pose.drop === 0;
				filt.frequency.setTargetAtTime(350 + s * 2400, ctx.currentTime, 0.06);
				gain.gain.setTargetAtTime(onTrack ? 0.05 + s * 0.2 : 0.03 + s * 0.07, ctx.currentTime, 0.06);
				if (pose.drop > 0 && Math.floor(pose.rel / STEP) !== Math.floor(prev.rel / STEP)) sfx.tick();
				BOUNCES.forEach((p, i) => prev.drop < p && pose.drop >= p && sfx.clack(0.6 - i * 0.17));
			}
			prev = { t, ball: pose.ball, rel: pose.rel, drop: pose.drop };
		},
		stop: stopAll,
		/** the recording playing now: { file, startAt, endAt, landIn } on the audio clock, and that clock */
		clip: () => rec && rec.clip && { ...rec.clip, now: ctx.currentTime }
	};
}

// ---------------------------------------------------------------- the announcer: ElevenLabs clips
// public/voice/ (made by `npm run announcer`). With no clips, the browser's own voice reads the text.
let pack = null;
const decoded = new Map(); // file -> Promise<AudioBuffer>
let waiting = 0, chain = Promise.resolve();
export async function loadAnnouncer() {
	try {
		const res = await fetch('/voice/manifest.json', { cache: 'no-store' });
		pack = res.ok ? await res.json() : null;
	} catch {
		pack = null;
	}
	return pack;
}
export const announcerVoice = () => (pack && pack.voice) || null;
function clip(file) {
	if (!decoded.has(file)) decoded.set(file, fetch('/voice/' + file).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)));
	return decoded.get(file);
}
/** decode every clip ahead of time, so the first call of each isn't late */
export function warmAnnouncer() {
	if (!pack || !audioReady()) return;
	for (const list of Object.values(pack.clips || {})) for (const f of list) clip(f).catch(() => decoded.delete(f));
}
function playClip(file) {
	return clip(file).then(
		(buf) =>
			new Promise((done) => {
				const s = ctx.createBufferSource(), g = ctx.createGain();
				s.buffer = buf;
				g.gain.value = 1.15;
				s.connect(g).connect(out);
				s.onended = done;
				s.start();
				setTimeout(done, buf.duration * 1000 + 300); // in case onended never comes
			})
	);
}
/**
 * Say a line: one of the clips recorded for `key` (picked at random), one after another so lines never
 * talk over each other. Without a clip pack, `fallback` is read by the browser's voice instead.
 */
export function announce(key, fallback) {
	if (!soundOn || !voiceOn) return;
	if (!pack) return fallback && say(fallback);
	const files = (pack.clips || {})[key];
	if (files && files.length) queueClip(files[Math.floor(Math.random() * files.length)]);
}
/**
 * A player's own line ("Chloe wins!"): `voice` is the player's name clips from the server ({ win, lead,
 * round }). Without one (not recorded yet, or no ElevenLabs), the general line `key` is said instead.
 */
export function announcePlayer(voice, kind, key, fallback) {
	if (!soundOn || !voiceOn) return;
	if (pack && voice && voice[kind]) queueClip('names/' + voice[kind]);
	else announce(key, fallback);
}
function queueClip(file) {
	if (!audioReady() || waiting >= 6) return; // a pile-up of lines would only be late
	waiting++;
	chain = chain
		.then(() => playClip(file))
		.catch(() => {})
		.finally(() => waiting--);
}

// ---------------------------------------------------------------- the browser's own voice (no clips)
let voice = null;
function pickVoice() {
	const all = (window.speechSynthesis && window.speechSynthesis.getVoices()) || [];
	return all.find((v) => /^en/i.test(v.lang) && /natural|online|google|aria|guy|jenny|zira|david/i.test(v.name)) || all.find((v) => /^en/i.test(v.lang)) || null;
}
if (window.speechSynthesis && window.speechSynthesis.addEventListener) window.speechSynthesis.addEventListener('voiceschanged', () => (voice = pickVoice()));
export function say(text) {
	if (!soundOn || !voiceOn || !window.speechSynthesis) return;
	const u = new SpeechSynthesisUtterance(text);
	if (!voice) voice = pickVoice();
	if (voice) u.voice = voice;
	u.rate = 1;
	u.pitch = 1.05;
	speechSynthesis.speak(u);
}
export const spokenNumber = (n) => (n === DZ ? 'Double zero' : n === 0 ? 'Zero' : `${n}, ${RED.has(n) ? 'red' : 'black'}`);

// ---------------------------------------------------------------- confetti
export function confetti({ duration = 3600, count = 180 } = {}) {
	const c = document.createElement('canvas');
	c.className = 'confetti';
	document.body.appendChild(c);
	const dpr = window.devicePixelRatio || 1;
	c.width = innerWidth * dpr;
	c.height = innerHeight * dpr;
	const g = c.getContext('2d');
	const colors = ['#ffd54a', '#e53935', '#ffffff', '#1e88e5', '#7ee08a', '#ec6fa9', '#fb8c00'];
	const ps = Array.from({ length: count }, (_, i) => ({
		x: innerWidth * (0.15 + Math.random() * 0.7),
		y: innerHeight * (0.3 + Math.random() * 0.15),
		vx: (Math.random() - 0.5) * 16,
		vy: -6 - Math.random() * 13,
		s: 6 + Math.random() * 9,
		r: Math.random() * 6,
		vr: (Math.random() - 0.5) * 0.35,
		c: colors[i % colors.length]
	}));
	const t0 = performance.now();
	(function frame(t) {
		const k = (t - t0) / duration;
		g.clearRect(0, 0, c.width, c.height);
		g.globalAlpha = Math.max(0, 1 - Math.max(0, k - 0.7) / 0.3);
		for (const p of ps) {
			p.vy += 0.33;
			p.vx *= 0.99;
			p.x += p.vx;
			p.y += p.vy;
			p.r += p.vr;
			g.save();
			g.translate(p.x * dpr, p.y * dpr);
			g.rotate(p.r);
			g.fillStyle = p.c;
			g.fillRect((-p.s * dpr) / 2, (-p.s * dpr) / 4, p.s * dpr, (p.s * dpr) / 2);
			g.restore();
		}
		if (k < 1) requestAnimationFrame(frame);
		else c.remove();
	})(t0);
}
