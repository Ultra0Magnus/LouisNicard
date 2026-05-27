# Louis Nicard Portfolio Website

Static bilingual (EN/FR) portfolio website built with HTML + Tailwind CDN.

## Structure

- `index.html`: English homepage
- `index_fr.html`: French homepage
- `research.html`: CAV research project page
- `methodology_en.html`: Bangladesh project page
- `assets/styles.css`: Shared site styles
- `assets/site.js`: Shared behavior (year, analytics events, deferred embeds)

## Run locally

From `/tmp/workspace/Ultra0Magnus/LouisNicard`:

```bash
python -m http.server 8080
```

Then open `http://localhost:8080`.

## Analytics hook

Pages include a lightweight tracking hook via `assets/site.js`.
Set the `meta[name="analytics-endpoint"]` value in each page to your endpoint to receive events.
