// Reads .env next to this file: KEY=value lines (ADMIN_PASSWORD, PORT, ELEVENLABS_API_KEY, ...).
// A real environment variable wins over the file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.dirname(fileURLToPath(import.meta.url));

export function loadEnv() {
	let text;
	try {
		text = fs.readFileSync(path.join(ROOT, '.env'), 'utf8');
	} catch {
		return;
	}
	for (const line of text.split(/\r?\n/)) {
		const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
		if (!m) continue;
		const v = /^(['"]).*\1$/.test(m[2]) ? m[2].slice(1, -1) : m[2];
		if (process.env[m[1]] === undefined) process.env[m[1]] = v;
	}
}
