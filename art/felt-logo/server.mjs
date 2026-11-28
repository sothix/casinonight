// A tiny local server for making the logo: serves this folder on 127.0.0.1:8094 and saves what the page
// POSTs to /save?name=file.png (into this folder only).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const DIR = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const TYPES = { '.html': 'text/html', '.png': 'image/png', '.ttf': 'font/ttf', '.js': 'text/javascript' };
http
	.createServer((req, res) => {
		const url = new URL(req.url, 'http://x');
		if (req.method === 'POST' && url.pathname === '/save') {
			const name = path.basename(url.searchParams.get('name') || 'out.png');
			const chunks = [];
			req.on('data', (c) => chunks.push(c));
			req.on('end', () => {
				fs.writeFileSync(path.join(DIR, name), Buffer.concat(chunks));
				res.end('saved ' + name);
				console.log('saved', name, Buffer.concat(chunks).length, 'bytes');
			});
			return;
		}
		const file = path.join(DIR, path.basename(url.pathname) || 'make.html');
		if (!fs.existsSync(file)) return res.writeHead(404).end();
		res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
		res.end(fs.readFileSync(file));
	})
	.listen(8094, '127.0.0.1', () => console.log('logo server on 8094, folder', DIR));
