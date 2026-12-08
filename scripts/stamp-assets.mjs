// Adds a version tag to every link to assets/* in the HTML pages
// (assets/render.js → assets/render.js?v=1a2b3c4d), from the file's content.
//
// Why: GitHub Pages lets browsers keep files for 10 minutes. Without a tag, a
// browser can combine a freshly published page with its old copy of
// render.js, which then redraws the page the old way. With the tag, a changed
// file has a new address, so it is always fetched fresh.
//
// Run after changing anything in assets/:   node scripts/stamp-assets.mjs
// scripts/check-site.mjs fails (on every push to dev) if a tag is out of date.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';

export const ASSET_REF = /((?:href|src)="(?:\/LouisNicard\/)?assets\/)([A-Za-z0-9_.-]+\.(?:js|css))(?:\?v=[0-9a-f]*)?"/g;

const hashes = {};
export function assetVersion(name) {
  if (!hashes[name]) hashes[name] = createHash('sha1').update(readFileSync('assets/' + name)).digest('hex').slice(0, 8);
  return hashes[name];
}

export function htmlFiles() {
  return readdirSync('.').filter((f) => f.endsWith('.html')).sort();
}

export function stamp(html) {
  return html.replace(ASSET_REF, (all, prefix, name) => `${prefix}${name}?v=${assetVersion(name)}"`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  let changed = 0;
  for (const file of htmlFiles()) {
    const html = readFileSync(file, 'utf8');
    const out = stamp(html);
    if (out !== html) { writeFileSync(file, out); changed++; }
  }
  console.log(`${changed} page(s) updated.`);
}
