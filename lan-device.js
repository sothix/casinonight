// The Wi-Fi device behind a phone's address on this network, so a phone that opens the game in another
// browser (a QR scanner's own viewer, then Safari or Chrome) is still known (server.js: /api/rejoin).
// A web page never sends its MAC address, but this laptop is on the same network as the phones, so its
// neighbour table (ARP) has it: the laptop had to look it up to answer the phone at all.
// Phones use a private MAC for each Wi-Fi network - usually the same one every time on yours.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const MAC = /\b[0-9a-f]{1,2}([:-])[0-9a-f]{1,2}(\1[0-9a-f]{1,2}){4}\b/i;

const run = (cmd, args) =>
	new Promise((done) => execFile(cmd, args, { timeout: 2000, windowsHide: true }, (err, out) => done(err ? '' : String(out))));

/** "A-B-0C-..." / "a:b:c:..." -> "0a:0b:0c:..." (macOS leaves out leading zeros) */
const tidy = (m) => m.split(/[:-]/).map((x) => x.padStart(2, '0').toLowerCase()).join(':');

/** what the neighbour table says for this IP: the line that has it, or '' */
async function tableLine(ip) {
	if (process.platform === 'linux') {
		// IP address  HW type  Flags  HW address  Mask  Device (flags 0x0: not found yet)
		const text = await fs.readFile('/proc/net/arp', 'utf8').catch(() => '');
		return text.split('\n').find((l) => l.split(/\s+/)[0] === ip && !/\s0x0\s/.test(l)) || '';
	}
	const out = process.platform === 'win32' ? await run('arp', ['-a', ip]) : await run('arp', ['-n', ip]);
	// Windows "  192.168.0.23   aa-bb-cc-dd-ee-ff   dynamic"; macOS "? (192.168.0.23) at a:b:c:d:e:f on en0 ..."
	return out.split(/\r?\n/).find((l) => l.split(/[\s()]+/).includes(ip)) || '';
}

/** the MAC address this laptop sees for a phone's IPv4 address, or null (not on this network, or unknown) */
export async function macOf(address) {
	const ip = String(address || '').replace(/^::ffff:/i, '');
	if (!IPV4.test(ip) || ip.startsWith('127.')) return null;
	const m = MAC.exec(await tableLine(ip));
	if (!m) return null;
	const mac = tidy(m[0]);
	// not a real device: all zeros, broadcast, or a multicast address
	if (mac === '00:00:00:00:00:00' || mac === 'ff:ff:ff:ff:ff:ff' || parseInt(mac.slice(0, 2), 16) & 1) return null;
	return mac;
}
