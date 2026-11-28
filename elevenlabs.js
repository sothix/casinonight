// ElevenLabs text-to-speech, shared by scripts/announcer.js (the announcer's pack) and server.js (each
// player's name clips). Plain fetch, no SDK. The key never leaves this computer except to ElevenLabs.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './env.js';

export const BASE = () => (process.env.ELEVENLABS_BASE_URL || 'https://api.elevenlabs.io').replace(/\/$/, '');
export const KEY = () => process.env.ELEVENLABS_API_KEY || '';
const MODELS = () => [process.env.ELEVENLABS_MODEL, 'eleven_v4', 'eleven_v3', 'eleven_multilingual_v2'].filter((m, i, a) => m && a.indexOf(m) === i);
// livelier than the defaults: less stability = more expression
const SETTINGS = { stability: 0.35, similarity_boost: 0.8, style: 0.65, use_speaker_boost: true, speed: 1.05 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function eleven(p, init = {}) {
	const res = await fetch(BASE() + p, { ...init, headers: { 'xi-api-key': KEY(), ...(init.headers || {}) }, signal: AbortSignal.timeout(60000) });
	if (!res.ok) {
		let msg = await res.text();
		try {
			const j = JSON.parse(msg);
			msg = j.detail?.message || j.detail || j.message || msg;
		} catch {
			/* not JSON */
		}
		throw Object.assign(new Error(`ElevenLabs said ${res.status}: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`), { status: res.status });
	}
	return res;
}
export async function listVoices() {
	return (await (await eleven('/v2/voices?page_size=100')).json()).voices || [];
}
export const describeVoice = (v) => [v.category, v.description, ...Object.values(v.labels || {})].filter(Boolean).join(' · ');

/** a voice by id or name ("Charlie" finds "Charlie - Deep, Confident, Energetic"), else the most announcer-like */
export async function findVoice(want) {
	want = (want || '').trim();
	const list = await listVoices();
	if (want) {
		const w = want.toLowerCase(), first = (name) => name.toLowerCase().split(/\s+-\s+|\s+/)[0];
		const v = list.find((x) => x.voice_id === want || x.name.toLowerCase() === w || first(x.name) === w);
		if (v) return v;
		if (/^[A-Za-z0-9]{16,}$/.test(want)) return { voice_id: want, name: want }; // e.g. a Voice Library voice
		throw new Error(`No voice called "${want}" on your account — run npm run announcer -- --list to see them`);
	}
	if (!list.length) throw new Error('Your ElevenLabs account has no voices to use');
	const hype = /energetic|excit|hype|announcer|upbeat|enthusias|lively|host|sports|broadcast/gi;
	const score = (v) => (`${v.name} ${describeVoice(v)}`.match(hype) || []).length;
	return list.reduce((best, v) => (score(v) > score(best) ? v : best), list[0]);
}

/**
 * speak(text) -> MP3 bytes in one voice. The first call finds out what the account accepts: a model it
 * doesn't have falls back to the next one, and settings it refuses fall back to the voice's own.
 */
export function createSpeaker(voiceId, model) {
	const state = { models: model ? [model, ...MODELS().filter((m) => m !== model)] : MODELS(), settings: true, proven: false };
	async function speak(text) {
		for (let attempt = 0; ; attempt++) {
			try {
				const body = { text, model_id: state.models[0] };
				if (state.settings) body.voice_settings = SETTINGS;
				const res = await eleven(`/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
					body: JSON.stringify(body)
				});
				state.proven = true;
				return Buffer.from(await res.arrayBuffer());
			} catch (e) {
				if (e.status === 429 && attempt < 4) {
					await sleep(2000 * (attempt + 1)); // busy: wait and try again
					continue;
				}
				if (!state.proven && (e.status === 400 || e.status === 422)) {
					if (/model/i.test(e.message) && state.models.length > 1) {
						state.models.shift();
						speak.onNote?.(`that model isn't available — trying ${state.models[0]}`);
						continue;
					}
					if (state.settings) {
						state.settings = false;
						speak.onNote?.("trying again with the voice's own settings");
						continue;
					}
				}
				throw e;
			}
		}
	}
	speak.model = () => state.models[0];
	return speak;
}

/** the announcer pack's voice (public/voice/manifest.json), so names are said in the same voice */
export function packVoice() {
	try {
		const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'public', 'voice', 'manifest.json'), 'utf8'));
		return { voiceId: m.voice_id || null, name: m.voice || null, model: m.model || null };
	} catch {
		return { voiceId: null, name: null, model: null };
	}
}
