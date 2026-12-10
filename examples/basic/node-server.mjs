// The built example on plain node:http (SDD-81 criterion 41): `vite build`, then `node node-server.mjs`.
import { createServer as listen } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createServer } from '@fudic/server';
import { diskSpool, nodeApp, staticPages } from '@fudic/server/node';
import { config, createApp } from './.fudic/edge/server.mjs';

const dist = fileURLToPath(new URL('./dist', import.meta.url));
const options = { ...config, spool: diskSpool, secureCookies: process.env.FUDIC_SECURE_COOKIES !== 'false', secret: process.env.FUDIC_SECRET };
const server = listen(nodeApp(createServer(createApp({ prerendered: staticPages(dist) }), options), dist));
server.listen(Number(process.env.PORT ?? 3000), () => console.log(`listening on ${server.address().port}`));
