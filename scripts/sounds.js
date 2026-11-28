// Makes the wheel's ball sounds with ElevenLabs sound effects, into public/sounds/ (plus manifest.json):
//   roll-N.mp3   the ball rolling round the track (loops smoothly)
//   drop-N.mp3   the ball dropping off the track, clattering over the frets and settling in a pocket
// The TV loops a roll while the ball is on the track, then starts a drop so that its last click lands just
// as the ball on screen settles (it finds that click in the sound itself), so any spin length works.
//
//   npm run sounds                       make the takes that aren't there yet
//   npm run sounds -- --dry              show the descriptions and the cost (no calls)
//   npm run sounds -- --force            make every take again
//   npm run sounds -- --only drop-1      make just these takes again (e.g. one that sounds wrong)
//
// Your own recording of a whole spin (ending with the ball settling) beats these: copy it into
// public/sounds as spin-0.mp3 (spin-1.mp3 … for more) and run `npm run sounds` (nothing left to make
// costs nothing: it just adds the recording to the list).
//
// Sound effects cost about 40 ElevenLabs credits a second: the whole set is about 900 credits.
// Change a description below, then re-make its takes with --only.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, loadEnv } from '../env.js';

loadEnv();
const { KEY, eleven } = await import('../elevenlabs.js');
const OUT = path.join(ROOT, 'public', 'sounds');
const CREDITS_PER_SECOND = 40;

const SOUNDS = {
	roll: {
		takes: 2,
		seconds: 6,
		loop: true,
		model: 'eleven_text_to_sound_v2', // the model made for seamless loops (v3's rolls came out uneven)
		text: 'Seamless loop: a roulette ball rolling continuously around the polished wooden rim of a spinning roulette wheel, a smooth steady whirring roll at constant volume, close-up. No clicks, no bounces, no music, no voices.'
	},
	drop: {
		takes: 3,
		seconds: 3.5,
		loop: false,
		text: 'Close-up studio recording of a roulette ball on a spinning roulette wheel: it drops off the wooden track, hits a metal diamond, bounces and clatters quickly over the metal frets between the pockets, skips across two or three pockets and settles into one pocket with a final click, then silence. Realistic casino sound, no music, no voices, no crowd.'
	}
};

// ---------------------------------------------------------------- run
const args = process.argv.slice(2), flag = (f) => args.includes(f);
const only = (() => {
	const i = args.indexOf('--only');
	return i >= 0 ? new Set(String(args[i + 1] || '').split(',').map((s) => s.trim().replace(/\.mp3$/, '')).filter(Boolean)) : null;
})();
const all = Object.entries(SOUNDS).flatMap(([kind, s]) => Array.from({ length: s.takes }, (_, i) => ({ kind, name: `${kind}-${i}`, ...s })));
if (only) for (const n of only) if (!all.some((x) => x.name === n)) console.log(`  (there's no take called "${n}" — they're ${all.map((x) => x.name).join(', ')})`);
const todo = all.filter((x) => (only ? only.has(x.name) : flag('--force') || !fs.existsSync(path.join(OUT, x.name + '.mp3'))));
const seconds = todo.reduce((t, x) => t + x.seconds, 0);

if (flag('--dry')) {
	for (const [kind, s] of Object.entries(SOUNDS)) console.log(`${kind}  ${s.takes} takes × ${s.seconds}s${s.loop ? ', looping' : ''}\n      ${s.text}\n`);
	console.log(`To make now: ${todo.map((x) => x.name).join(', ') || 'nothing'} — ${seconds}s, about ${Math.round(seconds * CREDITS_PER_SECOND)} credits`);
	process.exit(0);
}
if (!KEY()) {
	console.error('\nPut your ElevenLabs API key in .env first:\n  ELEVENLABS_API_KEY=...\n');
	process.exit(1);
}

let models = [process.env.ELEVENLABS_SFX_MODEL, 'eleven_text_to_sound_v3', 'eleven_text_to_sound_v2'].filter((m, i, a) => m && a.indexOf(m) === i);
let proven = false;
async function make(x) {
	for (let attempt = 0; ; attempt++) {
		try {
			const res = await eleven('/v1/sound-generation?output_format=mp3_44100_128', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
				body: JSON.stringify({ text: x.text, duration_seconds: x.seconds, prompt_influence: 0.7, loop: x.loop, model_id: x.model || models[0] })
			});
			proven = true;
			return Buffer.from(await res.arrayBuffer());
		} catch (e) {
			if (e.status === 429 && attempt < 4) {
				await new Promise((r) => setTimeout(r, 3000 * (attempt + 1)));
				continue;
			}
			if (!proven && !x.model && (e.status === 400 || e.status === 422) && models.length > 1) {
				console.log(`  (${models[0]} said no: ${e.message} — trying ${models[1]})`);
				models.shift();
				continue;
			}
			if (e.status === 401 || e.status === 403)
				e.message += '\n\nYour API key may not be allowed to make sound effects: ElevenLabs > Developers > API keys > edit the key and tick Sound Effects.';
			throw e;
		}
	}
}

try {
	fs.mkdirSync(OUT, { recursive: true });
	console.log(`\nMaking ${todo.length} take${todo.length === 1 ? '' : 's'} (${seconds}s of sound, about ${Math.round(seconds * CREDITS_PER_SECOND)} credits)\n`);
	for (const x of todo) {
		fs.writeFileSync(path.join(OUT, x.name + '.mp3'), await make(x));
		console.log(`  ✓ ${x.name}.mp3`);
	}
	// the TV reads this to know which takes there are
	const have = (kind) => all.filter((x) => x.kind === kind && fs.existsSync(path.join(OUT, x.name + '.mp3'))).map((x) => x.name + '.mp3');
	// spin-N.mp3: recordings of a whole spin you've put in the folder yourself (ending as the ball settles)
	const spin = fs.readdirSync(OUT).filter((f) => /^spin-\d+\.mp3$/.test(f)).sort();
	const manifest = { model: models[0], rollModel: SOUNDS.roll.model, made: new Date().toISOString(), spin, roll: have('roll'), drop: have('drop') };
	fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
	console.log(`\nDone: ${spin.length ? `${spin.length} whole-spin recording${spin.length === 1 ? '' : 's'}, ` : ''}${manifest.roll.length} rolls and ${manifest.drop.length} drops in public/sounds. Reload the TV screen to hear them.\n`);
} catch (e) {
	console.error(`\n${e.message}\n`);
	process.exit(1);
}
