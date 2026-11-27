#!/usr/bin/env node
/** After `vite build`: fold the JS and CSS into one HTML file (dist/app.html) that the Worker serves. */
import { readFileSync, writeFileSync } from 'node:fs';
const html = readFileSync('dist/index.html', 'utf8');
const out = html
  .replace(/<script type="module" crossorigin src="\/(assets\/[^"]+\.js)"><\/script>/g, (_, f) =>
    `<script type="module">${readFileSync('dist/' + f, 'utf8').replace(/<\/script/g, '<\\/script')}</script>`)
  .replace(/<link rel="stylesheet" crossorigin href="\/(assets\/[^"]+\.css)">/g, (_, f) => `<style>${readFileSync('dist/' + f, 'utf8')}</style>`);
if (/src="\/assets\//.test(out) || /href="\/assets\/[^"]+\.css"/.test(out)) throw new Error('Some assets were not inlined');
writeFileSync('dist/app.html', out);
console.log(`dist/app.html ${(out.length / 1024).toFixed(0)} KB`);
