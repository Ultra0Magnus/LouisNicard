# Louis Nicard Portfolio Website

Static multilingual (EN/FR/NB/SV) portfolio website built with HTML + Tailwind CDN.

## Structure

- `index.html`: English homepage
- `index_fr.html`: French homepage
- `index_no.html`: Norwegian (Bokmål) homepage
- `index_sv.html`: Swedish homepage
- `research.html`: CAV research project page
- `methodology_en.html`: Bangladesh project page
- `data/portfolio.json`: Editable content (experience, skills, projects) — one multilingual data file for all languages
- `assets/render.js`: Renders the data-driven sections (experience, skills, projects) on each homepage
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

The experience timeline, skill pills, and project cards on all four homepages
are rendered at page load by `assets/render.js` from `data/portfolio.json`.
Each text field is an object keyed by language code (`en`, `fr`, `nb`, `sv`)
matching the page's `<html lang="...">`. The Profile, Education, and Contact
sections remain hardcoded in each HTML file and are not part of the JSON.

## Admin content editor

`admin.html` is a self-contained, in-browser CRUD tool for editing
`data/portfolio.json` — add/edit/delete/reorder experiences, skills, and
projects, filling all four languages side by side, then publish directly to
the live site.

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

Every 4-language field in the editor (experience, skills, project text,
tech pills) has a **Traduire** button. Click it after typing text in any one
language — it detects which field you filled in and calls Claude (Anthropic)
to translate into whichever of the other three are still empty, preserving
proper nouns and technical terms (SUMO, ArcGIS, Kotlin, etc.). It never
overwrites a field that already has text; clear a field first if you want to
regenerate it.

This requires pasting an **Anthropic API key** into the second field at the
top of `admin.html` (get one at `console.anthropic.com` → API Keys). Same
security model as the GitHub token: held only in `sessionStorage`, sent only
to `api.anthropic.com`, never written to the repo. It is optional — without
it, everything else in the editor works normally and only the Traduire
button shows an error when clicked.

## Analytics hook

Pages include a lightweight tracking hook via `assets/site.js`.
Set the `meta[name="analytics-endpoint"]` value in each page to your endpoint to receive events.
