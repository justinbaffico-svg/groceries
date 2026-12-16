// Writes dist-demo/_headers for the static demo on Cloudflare Workers.
// The service worker only caches files marked with X-Groceries-App (the Node
// server adds the same header), so the static host has to send it too.
// Headers from every matching rule are combined, so /assets/* only swaps the
// cache policy; repeating X-Groceries-App there would send "1, 1".

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = join(import.meta.dirname, '..', 'dist-demo', '_headers');
writeFileSync(
  out,
  `/*
  X-Groceries-App: 1
  Cache-Control: no-cache

/assets/*
  ! Cache-Control
  Cache-Control: public, max-age=31536000, immutable
`,
);
console.log('wrote dist-demo/_headers');
