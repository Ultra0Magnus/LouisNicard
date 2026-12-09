// Consistency check for the static site (run by .github/workflows/check-site.yml
// on every push to dev, or locally with `node scripts/check-site.mjs`).
// No dependencies. Exits 1 and prints every problem found.
//
// It catches the classic ways the site can drift: invalid JSON, a sentinel
// comment deleted or duplicated by a hand edit, SEO/theme values in the HTML
// that no longer match data/site.json (e.g. site.json edited directly on
// GitHub instead of through admin.html), and links to files that don't exist.
import { readFileSync, existsSync } from 'node:fs';
import { ASSET_REF, assetVersion, htmlFiles } from './stamp-assets.mjs';

const PAGES = [
  { key: 'index', path: 'index.html', lang: 'en', jsonld: true },
  { key: 'index_fr', path: 'index_fr.html', lang: 'fr', jsonld: true },
  { key: 'index_no', path: 'index_no.html', lang: 'nb', jsonld: true },
  { key: 'index_sv', path: 'index_sv.html', lang: 'sv', jsonld: true },
  { key: 'research', path: 'research.html', lang: 'en', project: 'research' },
  { key: 'research_fr', path: 'research_fr.html', lang: 'fr', project: 'research' },
  { key: 'research_no', path: 'research_no.html', lang: 'nb', project: 'research' },
  { key: 'research_sv', path: 'research_sv.html', lang: 'sv', project: 'research' },
  { key: 'methodology', path: 'methodology_en.html', lang: 'en', project: 'methodology' },
  { key: 'methodology_fr', path: 'methodology_fr.html', lang: 'fr', project: 'methodology' },
  { key: 'methodology_no', path: 'methodology_no.html', lang: 'nb', project: 'methodology' },
  { key: 'methodology_sv', path: 'methodology_sv.html', lang: 'sv', project: 'methodology' },
  { key: 'mountaineering', path: 'mountaineering.html', lang: 'en', mountain: true },
  { key: 'mountaineering_fr', path: 'mountaineering_fr.html', lang: 'fr', mountain: true },
  { key: 'mountaineering_no', path: 'mountaineering_no.html', lang: 'nb', mountain: true },
  { key: 'mountaineering_sv', path: 'mountaineering_sv.html', lang: 'sv', mountain: true }
];
const problems = [];
const fail = (msg) => problems.push(msg);

function readJson(path) {
  try { return JSON.parse(readFileSync(path, 'utf8')); }
  catch (e) { fail(`${path}: JSON invalide (${e.message})`); return null; }
}
const decode = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/&nbsp;/g, '\u00a0').replace(/&amp;/g, '&');
function between(html, name) {
  const re = new RegExp(`<!-- ${name} -->([\\s\\S]*?)<!-- /${name} -->`, 'g');
  return [...html.matchAll(re)].map((m) => m[1]);
}
const oneLine = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
const pick = (field, lang) => (field && typeof field === 'object') ? (field[lang] || field.en || '') : (field || '');

const data = readJson('data/portfolio.json');
const site = readJson('data/site.json');

for (const page of PAGES) {
  if (!existsSync(page.path)) { fail(`${page.path}: fichier manquant`); continue; }
  const html = readFileSync(page.path, 'utf8');
  const required = ['SEO:title', 'SEO:description', 'SEO:og-title', 'SEO:og-description', 'SEO:og-image', 'THEME:vars', 'PAGE:body']
    .concat(page.jsonld ? ['SEO:jsonld'] : []);
  for (const name of required) {
    const n = between(html, name).length;
    if (n !== 1) fail(`${page.path}: le repère « ${name} » apparaît ${n} fois (attendu : 1)`);
  }
  if (!site) continue;

  const seo = (site.seo || {})[page.key] || {};
  const title = (between(html, 'SEO:title')[0] || '').match(/<title>([\s\S]*?)<\/title>/);
  if (!title || decode(title[1]) !== oneLine(seo.title)) {
    fail(`${page.path}: <title> ≠ site.json seo.${page.key}.title`);
  }
  for (const [name, attr, key] of [
    ['SEO:description', 'name="description"', 'description'],
    ['SEO:og-title', 'property="og:title"', 'ogTitle'],
    ['SEO:og-description', 'property="og:description"', 'ogDescription']
  ]) {
    const m = (between(html, name)[0] || '').match(new RegExp(`<meta ${attr} content="([^"]*)">`));
    const expected = seo[key] || (key === 'ogTitle' ? seo.title : key === 'ogDescription' ? seo.description : '') || '';
    if (!m || decode(m[1]) !== oneLine(expected)) fail(`${page.path}: ${attr} ≠ site.json seo.${page.key}.${key}`);
  }

  const theme = site.theme || {};
  const block = between(html, 'THEME:vars')[0] || '';
  for (const [key, css] of [['navy', '--navy'], ['navy2', '--navy2'], ['text', '--text'], ['muted', '--muted'],
    ['bg', '--bg'], ['bgAlt', '--bg-alt'], ['border', '--border']]) {
    if (theme[key] && !block.includes(`${css}:${theme[key]};`)) fail(`${page.path}: couleur ${css} ≠ site.json theme.${key}`);
  }
  for (const font of [theme.fontBody, theme.fontHeading]) {
    if (font && !block.includes(`'${font}'`)) fail(`${page.path}: police « ${font} » absente du bloc THEME`);
  }

  // Static content generated at publish: spot-check it matches the JSON.
  const body = decode(between(html, 'PAGE:body')[0] || '');
  if (data && page.key.startsWith('index')) {
    for (const exp of data.experience || []) {
      if (exp.org && !body.includes(exp.org)) fail(`${page.path}: expérience « ${exp.org} » absente du HTML (republier depuis l'admin)`);
    }
    for (const proj of data.projects || []) {
      const t = pick(proj.title, page.lang);
      if (t && !body.includes(t)) fail(`${page.path}: projet « ${t} » absent du HTML (republier depuis l'admin)`);
    }
    const profileTitle = pick((site.profile || {}).title, page.lang);
    if (profileTitle && !body.includes(profileTitle)) fail(`${page.path}: titre du profil ≠ site.json (republier depuis l'admin)`);
  }
  if (site && page.project) {
    const texts = ((site.projectPages || {})[page.project]) || {};
    const heading = pick(texts.heading, page.lang);
    if (heading && !body.includes(heading)) fail(`${page.path}: titre de la page projet ≠ site.json (republier depuis l'admin)`);
  }
  if (site && page.mountain) {
    const heading = pick((site.mountaineeringPage || {}).heading, page.lang);
    if (heading && !body.includes(heading)) fail(`${page.path}: titre de la page Montagne ≠ site.json (republier depuis l'admin)`);
    for (const outing of (data && data.outings) || []) {
      // Reports not translated yet are shown in English.
      const title = (outing.title || {})[page.lang] || pick(outing.title, 'en');
      if (title && !body.includes(title)) fail(`${page.path}: récit « ${title} » absent du HTML (republier depuis l'admin)`);
    }
  }
  if (page.key.startsWith('index') && !/id="nav-mountaineering"/.test(html)) {
    fail(`${page.path}: lien « Mountaineering » absent du menu`);
  }
  const htmlLang = (html.match(/<html lang="([^"]+)"/) || [])[1];
  if (htmlLang !== page.lang) fail(`${page.path}: <html lang="${htmlLang}"> au lieu de "${page.lang}"`);

  // Local link targets must exist.
  for (const m of html.matchAll(/\b(?:href|src)="([^"#?]+)(?:[#?][^"]*)?"/g)) {
    const target = m[1];
    if (/^(https?:|mailto:|tel:|\/\/|data:)/.test(target) || target === '') continue;
    if (!existsSync(target.replace(/^\.?\//, ''))) fail(`${page.path}: lien vers « ${target} » introuvable`);
  }
}

// Links to assets/* must carry the current version tag (see stamp-assets.mjs),
// otherwise browsers may run an old cached render.js on a new page.
for (const file of htmlFiles()) {
  const html = readFileSync(file, 'utf8');
  for (const m of html.matchAll(ASSET_REF)) {
    const name = m[2];
    if (!existsSync('assets/' + name)) continue;   // reported by the link check
    const tag = (m[0].match(/\?v=([0-9a-f]*)"/) || [])[1];
    if (tag !== assetVersion(name)) fail(`${file}: assets/${name} sans la bonne version (lancer node scripts/stamp-assets.mjs)`);
  }
}

// Every outing has 4 pages of its own, generated by the admin at publish.
const OUTING_SUFFIX = { en: '', fr: '_fr', nb: '_no', sv: '_sv' };
const sitemap = existsSync('sitemap.xml') ? readFileSync('sitemap.xml', 'utf8') : '';
for (const outing of (data && data.outings) || []) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(outing.slug || '')) { fail(`data/portfolio.json: sortie « ${pick(outing.title, 'en')} » sans slug valide`); continue; }
  for (const [lang, suffix] of Object.entries(OUTING_SUFFIX)) {
    const file = `outing-${outing.slug}${suffix}.html`;
    if (!existsSync(file)) { fail(`${file}: page de sortie manquante (republier depuis l'admin)`); continue; }
    const html = readFileSync(file, 'utf8');
    for (const name of ['SEO:title', 'SEO:description', 'SEO:og-title', 'SEO:og-description', 'SEO:og-image', 'THEME:vars', 'PAGE:body']) {
      const n = between(html, name).length;
      if (n !== 1) fail(`${file}: le repère « ${name} » apparaît ${n} fois (attendu : 1)`);
    }
    const title = (outing.title || {})[lang] || pick(outing.title, 'en');
    const t = (between(html, 'SEO:title')[0] || '').match(/<title>([\s\S]*?)<\/title>/);
    if (!t || decode(t[1]) !== oneLine(title) + ' | Louis Nicard') fail(`${file}: <title> ≠ titre de la sortie (republier depuis l'admin)`);
    if (!html.includes(`data-outing="${outing.id}"`)) fail(`${file}: ne correspond pas à la sortie ${outing.id}`);
    if ((html.match(/<html lang="([^"]+)"/) || [])[1] !== lang) fail(`${file}: <html lang> au lieu de "${lang}"`);
    if (sitemap && !sitemap.includes(`/${file}</loc>`)) fail(`sitemap.xml: ${file} absent (republier depuis l'admin)`);
    for (const m of html.matchAll(/\b(?:href|src)="([^"#?]+)(?:[#?][^"]*)?"/g)) {
      const target = m[1];
      if (/^(https?:|mailto:|tel:|\/\/|data:)/.test(target)) continue;
      if (!existsSync(target.replace(/^\.?\//, ''))) fail(`${file}: lien vers « ${target} » introuvable`);
    }
  }
}

if (site) {
  for (const link of site.footerLinks || []) {
    if (link.type !== 'external' && link.href && !existsSync(link.href.split('#')[0])) {
      fail(`data/site.json: lien de pied de page « ${link.href} » introuvable`);
    }
  }
}
if (data) {
  for (const outing of data.outings || []) {
    for (const photo of outing.photos || []) {
      for (const file of [photo.file, photo.thumb]) {
        if (file && !existsSync(file)) fail(`data/portfolio.json: photo « ${file} » introuvable`);
      }
    }
  }
  for (const proj of data.projects || []) {
    const href = proj.link && proj.link.type === 'internal' ? proj.link.href : null;
    if (href && !existsSync(href.split('#')[0])) fail(`data/portfolio.json: lien du projet « ${href} » introuvable`);
  }
}

if (problems.length) {
  console.error(`✗ ${problems.length} problème(s) trouvé(s) :\n- ` + problems.join('\n- '));
  process.exit(1);
}
console.log('✓ Site cohérent : JSON valides, repères présents, SEO/thème/contenu alignés sur data/*.json, liens OK.');
