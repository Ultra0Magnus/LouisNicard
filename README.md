# Louis Nicard Portfolio Website

Static multilingual (EN/FR/NB/SV) portfolio website built with HTML + Tailwind CDN.

## Structure

- `index.html`: English homepage
- `index_fr.html`: French homepage
- `index_no.html`: Norwegian (Bokmål) homepage
- `index_sv.html`: Swedish homepage
- `research.html`: CAV research project page
- `methodology_en.html`: Bangladesh project page
- `data/portfolio.json`: Editable list content (experience, education, skills, projects) — one multilingual data file for all languages
- `data/site.json`: Editable singleton content (hero profile, contact info, footer links)
- `assets/render.js`: Renders the data-driven sections (profile, contact, footer links, experience, education, skills, projects) on each homepage
- `assets/styles.css`: Shared site styles
- `assets/site.js`: Shared behavior (year, analytics events, deferred embeds)
- `admin.html` + `assets/admin.js` + `assets/admin.css`: In-browser content editor (see below)

## Run locally

From the project root directory:

```bash
python -m http.server 8080
```

Then open `http://localhost:8080`.

## Content model

All text-driven sections on the four homepages are rendered at page load by
`assets/render.js`, from two JSON files. Each translated field is an object
keyed by language code (`en`, `fr`, `nb`, `sv`) matching the page's
`<html lang="...">`.

- **`data/portfolio.json`** — list content: `experience`, `education`,
  `skills.{software,languages}`, `projects`. Education entries have an
  `institution` field that is a plain string like `org` on experience
  entries (a proper noun, identical across languages) plus a `country`
  field that IS translated (e.g. "UK" / "Royaume-Uni" / "Storbritannia" /
  "Storbritannien").
- **`data/site.json`** — singleton content: `profile` (hero title,
  description, CTA button labels), `contact` (intro text, email, phone,
  LinkedIn URL, and their accessibility labels — note email/phone/LinkedIn
  values themselves are plain strings, not translated; only the
  `aria-label`s are), `footerLinks` (the reorderable list of footer
  links/downloads), `projectPages` (English-only text for `research.html`/
  `methodology_en.html`), `seo` (see below), and `theme` (see below).

If `data/site.json` fails to load, the hardcoded text already in each HTML
file (identical to the JSON's English defaults) stays visible instead of
going blank — the profile/contact markup is never emptied up front, only
overwritten on a successful fetch.

## Admin content editor

`admin.html` is a self-contained, in-browser CRUD tool for editing
`data/portfolio.json` and `data/site.json` — add/edit/delete/reorder
experiences, education, skills, projects, and footer links, plus direct
fields for the profile and contact info, filling all four languages side by
side, then publish directly to the live site. The publish button commits
whichever of the two files actually changed (independently, so an edit to
just one doesn't create a no-op commit on the other).

It commits straight to the `dev` branch through the GitHub REST Contents API
— **`dev` is the branch GitHub Pages actually deploys** (check Settings →
Pages if this ever changes), so a published change appears on the live site
within about a minute. The target branch can be overridden for testing via
a `?branch=xxx` URL parameter on `admin.html`; it defaults to `dev`.

### Authentication

There is no backend. To write to the repo you paste a **GitHub fine-grained
personal access token** into the page each session:

1. Open `https://github.com/settings/personal-access-tokens/new`
2. Token name: e.g. "LouisNicard admin" · Expiration: keep it short (7–30 days)
3. Repository access → **Only select repositories** → `Ultra0Magnus/LouisNicard`
4. Permissions → Repository permissions → **Contents: Read and write** (the only
   permission needed)
5. Generate the token, copy it, and paste it into the token field on `admin.html`,
   then click **Tester la connexion**.

The token is held only in the browser tab's `sessionStorage` — it is never
written to any file in the repo, never logged, and is discarded when the tab is
closed. It is sent only in the `Authorization` header of requests to
`api.github.com`.

### Security note

`admin.html` does not need to be hidden. The GitHub Contents API enforces real
repository permissions server-side: a visitor who opens `admin.html` cannot
write anything unless they supply a token with push access to this specific
private repo. Publishing goes directly to `dev` (the live branch) with no
review step, so double-check entries before clicking **Publier les
modifications**.

### Auto-translation

Every 4-language field in the editor (profile, contact, footer links,
experience, education, skills, project text, tech pills) has a **Traduire**
button. Click it after typing text in any one
language — it detects which field you filled in and translates into
whichever of the other three are still empty. It never overwrites a field
that already has text; clear a field first if you want to regenerate it.

**Works with zero configuration**, via [MyMemory](https://mymemory.translated.net/)
— free, no signup, no key. Quality is variable and it has no way to be told
to leave proper nouns or technical terms untranslated, so double-check the
result.

For better quality (preserves proper nouns/technical terms like SUMO,
ArcGIS, Kotlin), optionally paste a free **Gemini API key** (Google AI
Studio, `aistudio.google.com` → Get API key — no credit card) into the
second field at the top of `admin.html`. Same security model as the GitHub
token: held only in `sessionStorage`, sent only to
`generativelanguage.googleapis.com`, never written to the repo. If the
Gemini call fails for any reason — including the real possibility that
Google's API rejects direct browser requests, since their docs warn against
client-side keys and don't confirm CORS support the way Anthropic's does —
the button automatically falls back to MyMemory; the status message under
each field says which service actually produced the result.

### SEO tags

Each page's `<title>`, meta description, and `og:title`/`og:description`/
`og:image` (homepages only) are editable from the **SEO** tab. Unlike every
other field in the admin, these are **not** rendered by `assets/render.js` at
page load — a crawler or a social-media link preview never runs JavaScript,
so injecting them client-side would make them invisible to exactly the
audience they're for. Instead, `data/site.json`'s `seo` object is the source
of truth, and publishing an SEO edit rewrites the real tag directly inside
the target HTML file (via GitHub Contents API) between a pair of sentinel
comments already present in each `<head>`, e.g.:

```html
<!-- SEO:title -->
<title>Louis Nicard | Transport &amp; Civil Engineer</title>
<!-- /SEO:title -->
```

Publishing therefore commits `data/site.json` *and* every HTML page whose
SEO you touched, independently. `canonical`, `hreflang` alternates,
`og:type`, `og:url`, `twitter:card`, and the JSON-LD block are structural
(derived from the filename/page) and stay hardcoded — out of scope here.

**GitHub Pages serves every page (not just `data/*.json`) with
`cache-control: max-age=600`.** A plain reload within ~10 minutes of
publishing an SEO change can still show the previous cached page — this is
normal, the file on GitHub is already correct (verify with `curl`, or just
wait it out). Use a hard reload (Ctrl/Cmd+Shift+R) or a private window to
see it immediately. After a successful SEO publish, the admin's status
banner also shows a **"Vérifier … →"** link per republished page, with a
cache-busting query string appended — clicking it opens the live page in a
new tab guaranteed to bypass the browser cache, no manual hard reload
needed.

### Media (photo, background, PDFs)

The **Médias** tab replaces the four fixed media files in place:
`photo_louis.jpg` (profile photo), `background.jpg` (hero background),
`CID06025197-Research-Paper-Quddus.pdf` (CAV report), and
`project-report.pdf` (Bangladesh report). Because the filename never
changes, every reference to a file (image `src`, `og:image`, footer
download links, and the deferred-iframe allowlist in `assets/site.js`)
keeps working with no edit needed.

Each card shows the current file, lets you pick a replacement, and uploads
it. Constraints: **max 5 MB**, **JPEG only** for the two image slots (keeps
the `.jpg` content-type correct) and **PDF only** for the two report slots.
Unlike text edits, a media upload **commits immediately** — it does its own
GitHub API write on the **Remplacer** click and is independent of the
**Publier les modifications** button. The same 10-minute page/CDN cache
applies, so after a successful upload the card shows a cache-busting
**"Vérifier … →"** link to confirm the new file right away.

### Theme (colors & fonts)

The **Thème** tab edits the site's 7 color variables (navy/navy2/text/
muted/bg/bg-alt/border — the same custom properties `assets/styles.css`
already defines under `:root`) plus the body and heading fonts, picked from
a small closed list of Google Fonts that are always preloaded (so switching
never needs a new font request and can't reference an unknown family). A
**Réinitialiser** button restores the shipped defaults. The corner radius
(`--radius: 0`, i.e. sharp corners) is intentionally not exposed here — it's
a fixed design decision, not a themeable color.

Like SEO, theme values are **not** applied by JavaScript at render time —
publishing writes a `<style>:root{…}</style>` block directly into every
page's `<head>` between `<!-- THEME:vars -->` sentinels, right after the
`assets/styles.css` `<link>` so it wins the cascade. Because it's static
HTML rather than a runtime injection, there's no flash of the old colors
before the new ones apply. Publishing a theme change touches all six pages
at once (index × 4 languages + the two project pages) and shows the usual
cache-busting verification links.

## Analytics hook

Pages include a lightweight tracking hook via `assets/site.js`.
Set the `meta[name="analytics-endpoint"]` value in each page to your endpoint to receive events.
