// Makes the TV's announcer voice: one short MP3 per line below, recorded once by ElevenLabs into
// public/voice/, plus public/voice/manifest.json. After that the TV plays them with no internet needed.
// (Each player's own name clips - "Chloe wins!" - are made by the server when they're added.)
//
//   npm run announcer               make every clip that isn't there yet
//   npm run announcer -- --dry      show the lines and how many characters they use (no calls)
//   npm run announcer -- --list     the voices your ElevenLabs account can use
//   npm run announcer -- --force    make every clip again (e.g. after changing the voice)
//   npm run announcer -- --only nmb,winner   make just these lines again
//
// .env:  ELEVENLABS_API_KEY=...        (ElevenLabs > Developers > API keys)
//        ELEVENLABS_VOICE=Liam         (optional: a voice name or id from --list)
//        ELEVENLABS_MODEL=eleven_v4    (optional)
//
// Change the wording below as you like, then run with --only <line> to re-make it.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, loadEnv } from '../env.js';
import { RED } from '../public/bets.js';

loadEnv();
const { KEY, listVoices, describeVoice, findVoice, createSpeaker } = await import('../elevenlabs.js');
const OUT = path.join(ROOT, 'public', 'voice');

// ---------------------------------------------------------------- what the announcer says
const WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];
const word = (n) => (n <= 20 ? WORDS[n] : `${n < 30 ? 'Twenty' : 'Thirty'}${n % 10 ? '-' + WORDS[n % 10].toLowerCase() : ''}`);
const LINES = {
	hello: ['Good evening, high rollers! Welcome to roulette night!'],
	place: ['Place your bets!', 'Ladies and gentlemen, place your bets!', 'The table is open. Get those chips down!'],
	nmb: ['No more bets!'],
	final: ["Time's up! This is the final spin of the round!"],
	winner: ['We have a winner!', 'Winner winner!', 'Ka-ching! Pay that player!', 'What a spin!'],
	bigwin: ['Jackpot! What a win!', 'Huge win! Somebody call security!', 'Big money! Big money!'],
	straight: ['Straight up! Right on the number! Thirty-five to one!', 'Bullseye! Thirty-five to one!'],
	house: ['The house wins this one!', 'Ouch! Nobody saw that coming!', 'Not this time, folks!'],
	lead: ['And we have a new leader!', "There's a change at the top of the leaderboard!"],
	bigbet: ['Big bet on the table!', "Whoa! Somebody's going big!"],
	allin: ["Somebody's going all in!"],
	fire: ["Somebody's on fire!"],
	row3: ['Three in a row!'],
	row4: ['Four in a row!'],
	row5: ['Five in a row! Unstoppable!'],
	rowmore: ['This streak is unbelievable!', 'Can anybody stop this streak?'],
	streakover: ['And the streak is over!', 'The hot streak is over!'],
	bjplace: ['The blackjack table is open. Place your bets!'],
	bjinsurance: ['The dealer shows an Ace. Insurance, anyone?'],
	bjblackjack: ['Blackjack!', "Twenty-one! That's blackjack!"],
	bjdealerbj: ['The dealer has blackjack!'],
	bjbust: ['The dealer busts!', 'Dealer goes bust! Pay the table!'],
	pkplace: ['The poker table is open. Place your bets!'],
	pknoqualify: ["The dealer doesn't qualify! Antes win!"],
	pktrips: ['Three of a kind!'],
	pkstraightflush: ['Straight flush! What a hand!'],
	min30: ['Thirty minutes left in the round!'],
	min15: ['Fifteen minutes left! Time to make your move!'],
	min10: ['Only ten minutes left to win the round!'],
	min5: ['Five minutes left! Last chance to climb the leaderboard!'],
	min1: ['One minute left! Get your final bets down!'],
	over: ["That's the round! Let's see who takes home the prize!"],
	newround: ['A brand new round! Everybody is back to even. Good luck!']
};
LINES.n0 = ["Zero! It's green!"];
LINES.n00 = ["Double zero! It's green!"];
for (let n = 1; n <= 36; n++) LINES['n' + n] = [`${word(n)}, ${RED.has(n) ? 'red' : 'black'}!`];

// ---------------------------------------------------------------- run
const args = process.argv.slice(2), flag = (f) => args.includes(f);
const only = (() => {
	const i = args.indexOf('--only');
	return i >= 0 ? new Set(String(args[i + 1] || '').split(',').map((s) => s.trim()).filter(Boolean)) : null;
})();
const files = (key) => LINES[key].map((_, i) => `${key}-${i}.mp3`);
const chars = (keys) => keys.reduce((t, k) => t + LINES[k].reduce((a, s) => a + s.length, 0), 0);
const keys = Object.keys(LINES).filter((k) => !only || only.has(k));
if (only) for (const k of only) if (!LINES[k]) console.log(`  (there's no line called "${k}")`);

if (flag('--dry')) {
	for (const k of keys) console.log(`${k.padEnd(9)} ${LINES[k].join('  |  ')}`);
	console.log(`\n${keys.reduce((t, k) => t + LINES[k].length, 0)} clips, ${chars(keys)} characters (the free plan gives about 10,000 a month)`);
	process.exit(0);
}
if (!KEY()) {
	console.error('\nPut your ElevenLabs API key in .env first:\n  ELEVENLABS_API_KEY=...\n(ElevenLabs > Developers > API keys)\n');
	process.exit(1);
}
try {
	if (flag('--list')) {
		for (const v of await listVoices()) console.log(`${v.name.padEnd(22)} ${v.voice_id}  ${describeVoice(v)}`);
		process.exit(0);
	}
	const voice = await findVoice(process.env.ELEVENLABS_VOICE);
	const speak = createSpeaker(voice.voice_id, process.env.ELEVENLABS_MODEL);
	speak.onNote = (note) => console.log(`  (${note})`);
	fs.mkdirSync(OUT, { recursive: true });
	const todo = keys.flatMap((k) => files(k).map((f, i) => ({ k, f, text: LINES[k][i] }))).filter(({ f }) => flag('--force') || only || !fs.existsSync(path.join(OUT, f)));
	console.log(`\nVoice: ${voice.name}${voice.description ? ` — ${voice.description}` : ''}`);
	console.log(`Making ${todo.length} clip${todo.length === 1 ? '' : 's'} (${todo.reduce((t, x) => t + x.text.length, 0)} characters)\n`);
	for (const { f, text } of todo) {
		fs.writeFileSync(path.join(OUT, f), await speak(text));
		console.log(`  ✓ ${f.padEnd(14)} ${text}`);
	}
	// the TV reads this to know which clips there are; the server reads the voice for players' names
	const clips = {};
	for (const k of Object.keys(LINES)) {
		const have = files(k).filter((f) => fs.existsSync(path.join(OUT, f)));
		if (have.length) clips[k] = have;
	}
	fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ voice: voice.name, voice_id: voice.voice_id, model: speak.model(), made: new Date().toISOString(), clips }, null, 1));
	console.log(`\nDone: ${Object.values(clips).flat().length} clips in public/voice. Reload the TV screen to hear them.\n`);
} catch (e) {
	console.error(`\n${e.message}\n`);
	process.exit(1);
}
