# Louis Nicard - portfolio website

Static, multilingual (EN / FR / NB / SV) portfolio, hosted on **GitHub Pages
from the `dev` branch**: <https://ultra0magnus.github.io/LouisNicard/>.
No server, no build step at deploy time - every file in the repo is served as is.

All content, media, SEO and colors are edited from the in-browser editor
**`admin.html`** (in French), which publishes straight to `dev`.

## Structure

| Path | Role |
| --- | --- |
| `index.html`, `index_fr.html`, `index_no.html` (`lang="nb"`), `index_sv.html` | Homepages, one per language |
| `research.html`, `research_fr.html`, `research_no.html`, `research_sv.html` | CAV research project page, one per language |
| `methodology_en.html`, `methodology_fr.html`, `methodology_no.html`, `methodology_sv.html` | Bangladesh solar study project page, one per language |
| `mountaineering.html`, `mountaineering_fr.html`, `mountaineering_no.html`, `mountaineering_sv.html` | Mountaineering reports, one per language (linked from the homepage menu) |
| `mountaineering/` | Report photos, added from the admin (`<name>.jpg` + `<name>-sm.jpg` thumbnail) |
| `data/portfolio.json` | Lists: experience, education, skills, projects, mountaineering reports (`outings`) |
| `data/site.json` | Everything else: profile, contact, footer links, project-page and mountaineering-page texts, SEO per page, structured data (`person`), theme |
| `assets/render.js` | Renders the JSON into the pages - in the browser **and** in the admin at publish time (same code) |
| `assets/site.js` | Deferred PDF / map iframes on project pages |
| `assets/tailwind.css` | Tailwind utilities, compiled once (see below) |
| `assets/styles.css` | Site styles and design tokens (CSS variables) |
| `admin.html`, `assets/admin.js`, `assets/admin.css` | The editor |
| `photo_louis.jpg`, `background.jpg`, `cav-paris-ring-road-report.pdf`, `project-report.pdf` | Media, replaceable from the admin (fixed names) |
| `404.html`, `sitemap.xml`, `favicon.svg`, `apple-touch-icon.png`, `.nojekyll` | Site plumbing |
| `scripts/check-site.mjs`, `.github/workflows/check-site.yml` | Automatic consistency check after each push |
| `scripts/stamp-assets.mjs` | Adds the version tag to links to `assets/*` (run after changing a file there) |

Translated fields are objects keyed by language code - `{"en": …, "fr": …, "nb": …, "sv": …}`
(Norwegian is `nb`, never `no`; the files still end in `_no.html`).

Internal links follow the page language: on `index_fr.html`, a project card or
footer link written as `research.html` is rendered as `research_fr.html`
(`localizeHref` in `render.js`). Always enter the **English** file name in the
admin; the other languages are derived. Each project page has an EN | FR | NO | SV
switcher and a back link to the homepage in the same language. The PDF reports
and the ArcGIS map exist in English only.

## How the content reaches the pages

Each page contains **sentinel comments** that mark the parts the admin rewrites:

| Sentinel | Where | Content |
| --- | --- | --- |
| `<!-- SEO:title -->`, `SEO:description`, `SEO:og-title`, `SEO:og-description`, `SEO:og-image` | `<head>` of all 16 pages | Tags from `site.json → seo.<page>` |
| `<!-- SEO:jsonld -->` | `<head>` of the 4 homepages | Person structured data from `site.json → person` |
| `<!-- THEME:vars -->` | `<head>` of all 16 pages | Google Fonts link + `:root{…}` color/font variables from `site.json → theme` |
| `<!-- PAGE:body -->` … `<!-- /PAGE:body -->` | `<body>` of all 16 pages | The whole visible page, re-rendered with `render.js` |

At publish time the admin downloads each page, renders the JSON into it with
`render.js` (on a parsed copy), and writes the result back. So the **HTML files
always contain the real content**: search engines, link previews and visitors
without JavaScript see it, and there is no flash on load. On page load,
`render.js` re-renders from the JSON as a safety net (same output).

Never delete or duplicate a sentinel when editing HTML by hand: the admin
refuses to publish a page with a missing sentinel (nothing is written), and the
consistency check flags it.

## The editor (`admin.html`)

Open `https://ultra0magnus.github.io/LouisNicard/admin.html`, paste a token,
click **Tester la connexion**. Tabs: Site (profile, contact, footer links,
project pages), Expériences, Formation, Compétences, Projets, Montagne, Médias, SEO, Thème.

- **Publier les modifications** writes every changed file (JSON + the pages
  that depend on it) in **one commit**, through the Git Data API (blobs → tree →
  commit → fast-forward of `dev`). Either everything lands or nothing does. The
  editor is locked while it runs.
- **Aperçu** opens the chosen page with the unpublished changes in a new tab.
- **Abandonner mes modifications** reloads the published version.
- **Resynchroniser les pages** rebuilds every page from the published JSON
  (after a JSON file was edited directly on GitHub); it writes nothing if the
  pages are already up to date.
- If `data/*.json` changed on GitHub since the editor was opened (another tab,
  another device), publishing stops and offers: overwrite with my version,
  reload the published version, or export my changes to a file.
- Closing the tab with unpublished changes asks for confirmation.
- **Médias**: replaces the photo, background image or a PDF in place (same file
  name, so every link keeps working); images are resized and their metadata
  (camera, GPS) stripped in the browser; 5 MB max; one commit per upload.
- **Montagne**: mountaineering reports (date, title, summit + altitude, area,
  elevation gain, duration, difficulty, Camptocamp link, story, photos with captions) and the
  page's own texts. See below.
- **SEO**: title/description/share preview per page with length counters, plus
  the job title / employer / schools used in the structured data.
- **Thème**: 7 colors and 2 fonts (closed lists), with a live preview. Corners
  stay sharp (`--radius: 0` is not editable).

### Mountaineering reports

- Shown newest first on `mountaineering*.html`, each as a collapsible block
  (`<details>`): closed, it shows the date, title and a one-line summary
  (summit, elevation gain, grade); a link to `#outing-…` opens that report.
  The homepage menu links to the page in its own language.
- Written in English for now: a language left empty falls back to English, and
  the element is marked `lang="en"` (a report is shown entirely in English,
  dates included, until its title is translated). Translating later only means
  filling the other languages in the admin.
- Photos are resized in the browser (1800 px box + 720 px thumbnail, JPEG, GPS
  and camera metadata dropped), kept in memory, and committed together with
  the JSON and pages by **Publier les modifications**. Removing a photo or a
  report deletes its files in that same commit. Max 20 photos per report.
  HEIC files from iPhones must be exported as JPEG first.

### Token

1. <https://github.com/settings/personal-access-tokens/new>
2. Expiration: short (7–30 days)
3. Repository access → **Only select repositories** → `Ultra0Magnus/LouisNicard`
4. Repository permissions → **Contents: Read and write** (the only permission needed)

"Public repositories" access gives a read-only token: it connects, but GitHub
refuses every write ("Resource not accessible by personal access token").
**Tester la connexion** therefore checks write access for real, by creating an
unreferenced git blob (invisible, garbage-collected by GitHub).

The token stays in the tab's `sessionStorage` (gone when the tab closes), is
only sent to `api.github.com`, and is never written to the repo. When it
expires mid-session, paste a new one and click **Tester la connexion**:
unpublished changes are kept. `admin.html` has a strict Content-Security-Policy
(scripts from the site only, network only to GitHub and the translation
services). It doesn't need to be hidden: without a token with write access to
this repo, nobody can publish.

### Translation (“Traduire”)

Fills the empty languages of a field from the last language you typed in (or
offers to replace the others if all are filled). Works without configuration
through MyMemory (free, daily quota, ~500 characters per request - longer texts
are split automatically; its error messages are never inserted as
translations). An optional free **Gemini** key (Google AI Studio) gives better
results (keeps proper nouns and technical terms); on any Gemini failure the
button falls back to MyMemory and says why. The text is sent to the chosen
service. Always proofread.

### Timing and cache

After a publish, GitHub Pages rebuilds the site in about **1 to 5 minutes**.
Then every page and file is served with `cache-control: max-age=600`, so a
browser that already had the page can show the old version for up to
**10 minutes**. The admin's **Voir … →** links add a cache-busting parameter to
check immediately; otherwise use a private window or Ctrl/Cmd+Shift+R.

## Undoing a bad edit

GitHub has no “Revert” button for a direct commit, but every publish is one
commit, so going back is simple:

- **Text content, SEO, theme** - redo the change in the admin (the old values
  are visible on GitHub: `data/site.json` or `data/portfolio.json` → History →
  pick the commit → view the file). Publishing from the admin rewrites the JSON
  and every page consistently.
- **Do not** restore `data/site.json` alone on GitHub: the pages would no longer
  match it. If you really edit a JSON file on GitHub, open the admin afterwards
  and click **Resynchroniser les pages** to rebuild them from the JSON; the
  consistency check e-mails you until that's done.
- **A media file** - download the old version from its History on GitHub and
  upload it again in the Médias tab.

## Consistency check

`.github/workflows/check-site.yml` runs `node scripts/check-site.mjs` on every
push to `dev`: valid JSON, each sentinel present exactly once, SEO and theme in
the HTML identical to `site.json`, homepages containing the current experience,
project titles and profile title, and every local link target existing. A
failure sends GitHub's usual e-mail; it never blocks or reverts anything. Run
it locally with `node scripts/check-site.mjs`.

### Asset versions

Pages link to `assets/render.js?v=1a2b3c4d` (and the same for every CSS/JS
file), the tag being derived from the file's content. GitHub Pages lets
browsers keep files for 10 minutes; without the tag a browser could run its old
cached `render.js` on a newly published page and redraw it the old way. After
changing anything in `assets/`, run `node scripts/stamp-assets.mjs`; the
consistency check fails if a tag is out of date. The admin only rewrites the
parts between sentinels, so it keeps the tags as they are.

## Local development

```bash
python3 -m http.server 8080   # then open http://localhost:8080
```

`assets/tailwind.css` is compiled from the utility classes used in the HTML and
`render.js`. After adding new Tailwind classes, rebuild it once:

```bash
npx -y tailwindcss@3.4.17 -c tailwind.config.js -i <(printf '@tailwind base;@tailwind components;@tailwind utilities;') -o assets/tailwind.css --minify
```

## Branches

`dev` is the live branch (GitHub Pages source) and the admin's default target
(`?branch=xxx` on `admin.html` overrides it for tests - the live-site links are
then hidden). Keep the repository's default branch on `dev` too, so edits made
on github.com land on the live branch.
