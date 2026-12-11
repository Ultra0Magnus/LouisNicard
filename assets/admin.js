/*
 * In-browser content editor for the portfolio (admin.html).
 *
 * - Loads data/portfolio.json + data/site.json from GitHub (Contents API).
 * - Edits happen in memory. "Publier" builds every affected file from that
 *   snapshot and writes them all in ONE commit (Git Data API: blobs → tree →
 *   commit → fast-forward the branch). One publish = one commit = one Pages
 *   build, and either everything lands or nothing does.
 * - The 16 HTML pages are regenerated at publish time: SEO tags, JSON-LD and
 *   theme in <head> (between sentinel comments), and the whole body content
 *   (between <!-- PAGE:body --> sentinels) rendered by assets/render.js — the
 *   same code the live pages run — so crawlers and no-JS visitors see it.
 * - All writes go through one queue and the editor is locked while one runs.
 */
(function () {
  'use strict';

  // ─── Config ──────────────────────────────────────────────────
  var OWNER = 'Ultra0Magnus';
  var REPO = 'LouisNicard';
  var LIVE_BRANCH = 'dev';   // the branch GitHub Pages deploys
  var BRANCH = new URLSearchParams(location.search).get('branch') || LIVE_BRANCH;
  var FILE_PATH = 'data/portfolio.json';
  var SITE_FILE_PATH = 'data/site.json';
  var API = 'https://api.github.com';
  var REPO_PATH = '/repos/' + OWNER + '/' + REPO;
  var PAGES_BASE = 'https://ultra0magnus.github.io/LouisNicard/';

  // Every public page. jsonld: has the Person structured-data block.
  var PAGES = [
    { key: 'index', path: 'index.html', lang: 'en', label: 'Accueil EN', jsonld: true },
    { key: 'index_fr', path: 'index_fr.html', lang: 'fr', label: 'Accueil FR', jsonld: true },
    { key: 'index_no', path: 'index_no.html', lang: 'nb', label: 'Accueil NO', jsonld: true },
    { key: 'index_sv', path: 'index_sv.html', lang: 'sv', label: 'Accueil SV', jsonld: true },
    { key: 'research', path: 'research.html', lang: 'en', label: 'Projet CAV EN', jsonld: false },
    { key: 'research_fr', path: 'research_fr.html', lang: 'fr', label: 'Projet CAV FR', jsonld: false },
    { key: 'research_no', path: 'research_no.html', lang: 'nb', label: 'Projet CAV NO', jsonld: false },
    { key: 'research_sv', path: 'research_sv.html', lang: 'sv', label: 'Projet CAV SV', jsonld: false },
    { key: 'methodology', path: 'methodology_en.html', lang: 'en', label: 'Projet Bangladesh EN', jsonld: false },
    { key: 'methodology_fr', path: 'methodology_fr.html', lang: 'fr', label: 'Projet Bangladesh FR', jsonld: false },
    { key: 'methodology_no', path: 'methodology_no.html', lang: 'nb', label: 'Projet Bangladesh NO', jsonld: false },
    { key: 'methodology_sv', path: 'methodology_sv.html', lang: 'sv', label: 'Projet Bangladesh SV', jsonld: false },
    { key: 'mountaineering', path: 'mountaineering.html', lang: 'en', label: 'Montagne EN', jsonld: false },
    { key: 'mountaineering_fr', path: 'mountaineering_fr.html', lang: 'fr', label: 'Montagne FR', jsonld: false },
    { key: 'mountaineering_no', path: 'mountaineering_no.html', lang: 'nb', label: 'Montagne NO', jsonld: false },
    { key: 'mountaineering_sv', path: 'mountaineering_sv.html', lang: 'sv', label: 'Montagne SV', jsonld: false }
  ];
  // Texts of the project pages (one HTML file per language, like the homepages).
  var PROJECT_PAGE_FIELDS = {
    research: [
      ['heading', 'Titre'], ['subheading', 'Sous-titre'], ['backLinkText', 'Texte du lien retour'],
      ['sectionLabel', 'Libellé de section'], ['intro', 'Phrase d’intro'],
      ['deferredText', 'Texte du panneau du rapport'], ['loadButtonText', 'Texte du bouton'],
      ['downloadLinkText', 'Texte du lien de téléchargement']
    ],
    methodology: [
      ['heading', 'Titre'], ['subheading', 'Sous-titre'], ['backLinkText', 'Texte du lien retour'],
      ['reportDeferredText', 'Texte du panneau du rapport'], ['reportLoadButtonText', 'Texte du bouton (rapport)'],
      ['mapDeferredText', 'Texte du panneau de la carte'], ['mapLoadButtonText', 'Texte du bouton (carte)'],
      ['downloadLinkText', 'Texte du lien de téléchargement']
    ]
  };
  var SUMMARY_FIELDS = [
    ['context', 'Résumé — Contexte (paragraphes séparés par une ligne vide)'],
    ['approach', 'Résumé — Approche'],
    ['results', 'Résumé — Résultats clés (un par ligne)'],
    ['tools', 'Résumé — Outils (séparés par des virgules)']
  ];

  // Mountaineering page: its texts (site.json) and the labels of the key facts.
  var MOUNTAIN_PAGE_FIELDS = [
    ['navLabel', 'Libellé du lien dans le menu des pages d’accueil', false],
    ['heading', 'Titre de la page', false],
    ['subheading', 'Sous-titre', false],
    ['intro', 'Phrase d’introduction', true],
    ['emptyText', 'Texte affiché tant qu’il n’y a aucun récit', false],
    ['camptocampLinkText', 'Texte du lien vers Camptocamp (en bas de chaque récit qui en a un)', false],
    ['backLinkText', 'Texte du lien retour', false],
    ['allOutingsLinkText', 'Page d’une sortie : lien retour vers toutes les sorties', false],
    ['prevLabel', 'Page d’une sortie : libellé « sortie précédente »', false],
    ['nextLabel', 'Page d’une sortie : libellé « sortie suivante »', false]
  ];
  var MOUNTAIN_LABEL_FIELDS = [
    ['date', 'Libellé « Date »'], ['summit', 'Libellé « Sommet »'], ['area', 'Libellé « Secteur »'],
    ['elevationGain', 'Libellé « Dénivelé positif »'], ['duration', 'Libellé « Durée »'], ['difficulty', 'Libellé « Difficulté »']
  ];
  // Outing photos: stored under mountaineering/ with a unique name, in two
  // sizes (thumbnail for the page, large one opened on click). Re-encoded in
  // the browser, which also drops metadata such as the GPS position.
  var PHOTO_DIR = 'mountaineering';
  var PHOTO_FULL_BOX = 1800;
  var PHOTO_THUMB_BOX = 720;
  var PHOTO_MAX_PER_OUTING = 20;
  var PHOTO_PATH_RE = /^mountaineering\/[a-z0-9_-]+\.jpg$/i;

  // Replaceable media: fixed filenames, so replacing one keeps every reference
  // (img src, og:image, download links, iframe allowlist) working unchanged.
  // Images are re-encoded in the browser (resized, metadata such as GPS stripped).
  var MEDIA = [
    { key: 'photo', label: 'Photo de profil', path: 'photo_louis.jpg', kind: 'image', accept: 'image/*', maxWidth: 800 },
    { key: 'background', label: 'Image de fond (haut de page)', path: 'background.jpg', kind: 'image', accept: 'image/*', maxWidth: 1920 },
    { key: 'cavPdf', label: 'Rapport CAV (PDF)', path: 'cav-paris-ring-road-report.pdf', kind: 'pdf', accept: 'application/pdf,.pdf' },
    { key: 'bdPdf', label: 'Rapport Bangladesh (PDF)', path: 'project-report.pdf', kind: 'pdf', accept: 'application/pdf,.pdf' }
  ];
  var MEDIA_MAX_BYTES = 5 * 1024 * 1024;

  // Theme: the color custom properties of assets/styles.css (--radius is
  // deliberately absent: sharp corners are a fixed design decision).
  var THEME_COLORS = [
    { key: 'navy', css: '--navy', label: 'Bleu principal' },
    { key: 'navy2', css: '--navy2', label: 'Bleu secondaire (survol)' },
    { key: 'text', css: '--text', label: 'Texte' },
    { key: 'muted', css: '--muted', label: 'Texte atténué' },
    { key: 'bg', css: '--bg', label: 'Fond des cartes' },
    { key: 'bgAlt', css: '--bg-alt', label: 'Fond alterné' },
    { key: 'border', css: '--border', label: 'Bordures' }
  ];
  // Closed font lists: only these families are ever written, with a fixed
  // Google Fonts spec and fallback stack.
  var THEME_FONTS = {
    body: [
      { value: 'Inter', spec: 'Inter:wght@400;500;600;700', stack: "'Inter', system-ui, sans-serif" },
      { value: 'Roboto', spec: 'Roboto:wght@400;500;600;700', stack: "'Roboto', system-ui, sans-serif" },
      { value: 'Work Sans', spec: 'Work+Sans:wght@400;500;600;700', stack: "'Work Sans', system-ui, sans-serif" }
    ],
    heading: [
      { value: 'DM Serif Display', spec: 'DM+Serif+Display', stack: "'DM Serif Display', Georgia, serif" },
      { value: 'Playfair Display', spec: 'Playfair+Display', stack: "'Playfair Display', Georgia, serif" },
      { value: 'Merriweather', spec: 'Merriweather', stack: "'Merriweather', Georgia, serif" }
    ]
  };
  var DEFAULT_THEME = {
    navy: '#1b2d5a', navy2: '#2c4080', text: '#1c1c1c', muted: '#686868',
    bg: '#ffffff', bgAlt: '#f5f4f0', border: '#d6d3cb',
    fontBody: 'Inter', fontHeading: 'DM Serif Display'
  };

  var LANGS = [['en', 'EN'], ['fr', 'FR'], ['nb', 'NB'], ['sv', 'SV']];
  var LANG_NAMES = { en: 'English', fr: 'French', nb: 'Norwegian Bokmål', sv: 'Swedish' };
  var LANG_LABELS_FR = { en: 'l’anglais', fr: 'le français', nb: 'le norvégien', sv: 'le suédois' };
  var SEO_LIMITS = { title: 60, description: 160, ogTitle: 60, ogDescription: 200 };

  // ─── Translation config ────────────────────────────────────────
  // Gemini (optional free key, better quality) with automatic fallback to
  // MyMemory (no key). The text to translate is sent to these services.
  var GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta/interactions';
  var GEMINI_MODEL = 'gemini-3.8-flash';
  var GEMINI_REVISION = '2026-05-20';
  var MYMEMORY_API = 'https://api.mymemory.translated.net/get';
  var MYMEMORY_MAX_CHARS = 450;   // the API rejects queries over 500 chars

  // ─── State ───────────────────────────────────────────────────
  var state = {
    token: '',
    geminiKey: '',
    data: null,            // portfolio.json working copy
    site: null,            // site.json working copy
    baseData: null,        // JSON string of portfolio.json as last loaded/published
    baseSite: null,
    loadedShaPortfolio: null,
    loadedShaSite: null,
    pendingPhotos: {},     // path → base64: photos added but not published yet
    busy: false
  };

  // ─── Tiny helpers ────────────────────────────────────────────
  function byId(id) { return document.getElementById(id); }
  function el(tag, className, text) {
    var n = document.createElement(tag);
    if (className) n.className = className;
    if (text != null) n.textContent = text;
    return n;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  var idSeq = 0;
  function nextId(prefix) { idSeq += 1; return (prefix || 'f') + '-' + idSeq; }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now() + '-' + Math.floor(Math.random() * 1e9);
  }
  function emptyLang() { return { en: '', fr: '', nb: '', sv: '' }; }
  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }
  function stringifyJson(obj) { return JSON.stringify(obj, null, 2) + '\n'; }
  function firstLang(field) {
    if (!field || typeof field !== 'object') return field || '';
    return field.en || field.fr || field.nb || field.sv || '';
  }
  function joinParts(parts) { return parts.filter(Boolean).join(' · '); }

  // A bare domain like "youtube.fr" has no scheme, so a browser treats it as
  // a path relative to the current page. Assume https:// in that case.
  function normalizeExternalHref(href) {
    var v = (href || '').trim();
    if (!v) return v;
    if (/^[a-z][a-z0-9+.-]*:/i.test(v) || v.indexOf('//') === 0) return v;
    return 'https://' + v;
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // ─── UTF-8 base64 + git blob hash ─────────────────────────────
  function decodeBase64(b64) {
    var bin = atob(String(b64 || '').replace(/\s/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder('utf-8').decode(bytes);
  }
  // Same hash GitHub reports as a file's "sha": sha1("blob <len>\0" + bytes).
  function gitBlobSha(text) {
    if (!(window.crypto && crypto.subtle && window.TextEncoder)) return Promise.resolve(null);
    var enc = new TextEncoder();
    var bytes = enc.encode(text);
    var header = enc.encode('blob ' + bytes.length + '\0');
    var all = new Uint8Array(header.length + bytes.length);
    all.set(header, 0);
    all.set(bytes, header.length);
    return crypto.subtle.digest('SHA-1', all).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) {
        return ('0' + b.toString(16)).slice(-2);
      }).join('');
    });
  }

  // ─── GitHub API ──────────────────────────────────────────────
  function gh(path, options) {
    options = options || {};
    var headers = {
      'Authorization': 'Bearer ' + state.token,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28'
    };
    if (options.body) headers['Content-Type'] = 'application/json';
    return fetch(API + path, {
      method: options.method || 'GET',
      headers: headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      cache: 'no-store'
    });
  }

  function tokenExpiredError() {
    var err = new Error('Votre token GitHub a expiré ou a été révoqué. Collez-en un nouveau en haut de la page ' +
      'puis cliquez « Tester la connexion » : vos modifications non publiées sont conservées.');
    err.tokenExpired = true;
    return err;
  }

  // GitHub answers 403 "Resource not accessible by personal access token"
  // when the token may read but not write (or doesn't cover this repository).
  var TOKEN_SCOPE_MSG = 'Votre token GitHub ne peut pas écrire sur le dépôt : il est en lecture seule ou ne donne pas accès ' +
    'à Ultra0Magnus/LouisNicard. Créez-en un nouveau (« Comment créer le token ? » en haut de la page) avec ' +
    '« Only select repositories » → LouisNicard et « Contents: Read and write », collez-le, puis cliquez ' +
    '« Tester la connexion » : vos modifications non publiées sont conservées.';
  function tokenScopeError() {
    var err = new Error(TOKEN_SCOPE_MSG);
    err.status = 403;
    err.tokenScope = true;
    return err;
  }

  // JSON wrapper: parses the body, throws an Error carrying .status on failure.
  function api(path, options) {
    return gh(path, options).then(function (res) {
      if (res.status === 401) throw tokenExpiredError();
      return res.text().then(function (txt) {
        var body = null;
        try { body = txt ? JSON.parse(txt) : null; } catch (e) { body = null; }
        if (res.status === 403 && body && /not accessible by (personal access|integration)/i.test(body.message || '')) {
          throw tokenScopeError();
        }
        if (!res.ok) {
          var err = new Error((body && body.message) || ('Erreur GitHub ' + res.status));
          err.status = res.status;
          throw err;
        }
        return body;
      });
    }, function () {
      throw new Error('Pas de connexion à GitHub (réseau). Vérifiez votre connexion internet puis réessayez.');
    });
  }

  function encodePath(path) { return path.split('/').map(encodeURIComponent).join('/'); }

  // Reads a text file at a given ref. Resolves null if it doesn't exist.
  function readRemoteFile(path, ref) {
    return api(REPO_PATH + '/contents/' + encodePath(path) + '?ref=' + encodeURIComponent(ref))
      .then(function (file) { return { sha: file.sha, text: decodeBase64(file.content) }; })
      .catch(function (err) { if (err.status === 404) return null; throw err; });
  }

  function getHead() {
    return api(REPO_PATH + '/git/ref/heads/' + encodeURIComponent(BRANCH)).then(function (ref) {
      var commitSha = ref.object.sha;
      return api(REPO_PATH + '/git/commits/' + commitSha).then(function (commit) {
        return { commitSha: commitSha, treeSha: commit.tree.sha };
      });
    });
  }

  // Writes several files in ONE commit on BRANCH.
  // prepare(commitSha, progress) → Promise<[{path, text} | {path, base64} | {path, remove: true}]>,
  // computed from the files as they are at that commit (so it can be re-run if
  // the branch moved in the meantime). Resolves { changed, files, commitSha }.
  function commitChanges(prepare, message, progress) {
    var attempt = 0;
    function run() {
      attempt += 1;
      progress('Lecture de la branche ' + BRANCH + '…');
      return getHead().then(function (head) {
        return Promise.resolve(prepare(head.commitSha, progress)).then(function (files) {
          if (!files.length) return { changed: false, files: [] };
          progress('Envoi de ' + files.length + ' fichier' + (files.length > 1 ? 's' : '') + '…');
          return Promise.all(files.map(function (f) {
            if (f.remove) return { path: f.path, mode: '100644', type: 'blob', sha: null };
            if (f.base64 != null) {
              return api(REPO_PATH + '/git/blobs', { method: 'POST', body: { content: f.base64, encoding: 'base64' } })
                .then(function (blob) { return { path: f.path, mode: '100644', type: 'blob', sha: blob.sha }; });
            }
            return { path: f.path, mode: '100644', type: 'blob', content: f.text };
          })).then(function (entries) {
            return api(REPO_PATH + '/git/trees', { method: 'POST', body: { base_tree: head.treeSha, tree: entries } });
          }).then(function (tree) {
            if (tree.sha === head.treeSha) return { changed: false, files: [] };
            progress('Création du commit…');
            return api(REPO_PATH + '/git/commits', {
              method: 'POST',
              body: { message: message, tree: tree.sha, parents: [head.commitSha] }
            }).then(function (commit) {
              progress('Mise en ligne sur ' + BRANCH + '…');
              return api(REPO_PATH + '/git/refs/heads/' + encodeURIComponent(BRANCH), {
                method: 'PATCH',
                body: { sha: commit.sha, force: false }
              }).catch(function (err) {
                // Not a fast-forward: the branch moved since we read it.
                if (err.status === 422 || err.status === 409) err.branchMoved = true;
                throw err;
              }).then(function () {
                return { changed: true, files: files, commitSha: commit.sha };
              });
            });
          });
        });
      }).catch(function (err) {
        if (err.branchMoved && attempt < 3) return run();
        if (err.branchMoved) {
          throw new Error('La branche ' + BRANCH + ' change en ce moment (une autre publication ?). Réessayez dans un instant.');
        }
        throw err;
      });
    }
    return run();
  }

  // One write at a time, across publish and media uploads.
  var writeQueue = Promise.resolve();
  function enqueueWrite(task) {
    var p = writeQueue.then(task);
    writeQueue = p.catch(function () {});
    return p;
  }

  // ─── Status displays ─────────────────────────────────────────
  function fillStatus(node, kind, msg, links) {
    node.className = node.getAttribute('data-base-class') + ' show ' + (kind || '');
    clear(node);
    node.appendChild(document.createTextNode(msg || ''));
    (links || []).forEach(function (link) {
      node.appendChild(document.createTextNode(' '));
      var a = el('a', 'status-link', link.label);
      a.href = link.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      node.appendChild(a);
    });
  }
  function setStatus(kind, msg, links) { fillStatus(byId('conn-status'), kind, msg, links); }
  function setPublishStatus(kind, msg, links) { fillStatus(byId('publish-status'), kind, msg, links); }

  function verifyLinks(paths) {
    if (BRANCH !== LIVE_BRANCH) return [];
    return paths.map(function (path) {
      return { label: 'Voir ' + path + ' →', url: PAGES_BASE + path + '?verif=' + Date.now() };
    });
  }

  // ─── Dirty tracking (computed, not flagged) ──────────────────
  function isDirty() {
    if (!state.data || !state.site) return false;
    return JSON.stringify(state.data) !== state.baseData || JSON.stringify(state.site) !== state.baseSite;
  }
  function updateDirty() {
    var note = byId('dirty-note');
    var dirty = isDirty();
    note.textContent = state.busy ? 'Publication en cours…' : (dirty ? 'Modifications non publiées.' : 'Aucune modification en attente.');
    note.classList.toggle('dirty', dirty && !state.busy);
    byId('publish-btn').disabled = !dirty || state.busy;
    byId('discard-btn').disabled = !dirty || state.busy;
    byId('preview-btn').disabled = state.busy || !state.data;
    byId('resync-btn').disabled = state.busy || !state.data;
  }
  function markDirty() { updateDirty(); }

  // Locks the whole editor while a write runs: no edit can land between the
  // snapshot and the commit, and no second write can start.
  function setBusy(busy) {
    state.busy = busy;
    var editor = byId('editor');
    editor.inert = busy || !state.data;
    editor.classList.toggle('busy', busy);
    byId('connect-btn').disabled = busy;
    byId('forget-btn').disabled = busy;
    updateDirty();
  }

  // ─── Connect / test token ────────────────────────────────────
  function testConnection() {
    if (state.busy) return;   // never interfere with a write in progress
    var token = byId('pat-input').value.trim();
    if (!token) { setStatus('err', 'Veuillez coller un token.'); return; }
    state.token = token;
    setStatus('info', 'Vérification…');
    byId('connect-btn').disabled = true;
    var alreadyLoaded = !!state.data;

    gh(REPO_PATH)
      .then(function (res) {
        if (res.status === 401) throw new Error('Token invalide ou expiré (401).');
        if (res.status === 403) throw new Error('Accès refusé (403) — vérifiez la portée du token.');
        if (res.status === 404) throw new Error('Dépôt introuvable ou token sans accès à ce dépôt.');
        if (!res.ok) throw new Error('Erreur ' + res.status + '.');
        return res.json();
      }, function () { throw new Error('Pas de connexion à GitHub (réseau).'); })
      .then(function (repo) {
        if (!repo.permissions || repo.permissions.push !== true) {
          throw new Error('Token connecté mais sans droit d’écriture — activez « Contents: Read and write ».');
        }
        // repo.permissions describes the account, not the token: a read-only
        // token still reports push: true. Check by really writing something
        // invisible — an unreferenced blob, which changes nothing in the repo
        // and is garbage-collected by GitHub.
        return api(REPO_PATH + '/git/blobs', { method: 'POST', body: { content: 'admin write check', encoding: 'utf-8' } })
          .then(function () { return repo; });
      })
      .then(function () {
        sessionStorage.setItem('gh_pat', token);
        // A new token after expiry must not wipe unpublished work.
        return alreadyLoaded ? null : loadAllData();
      })
      .then(function () {
        setStatus('ok', alreadyLoaded
          ? 'Reconnecté — vos modifications en cours sont conservées.'
          : 'Connecté avec droits d’écriture sur ' + OWNER + '/' + REPO + ' — branche : ' + BRANCH + '.');
        byId('editor').classList.remove('locked');
        byId('publish-bar').hidden = false;
        byId('forget-btn').hidden = false;
        if (!alreadyLoaded) renderAll();
        setBusy(state.busy);
      })
      .catch(function (err) {
        setStatus('err', err.message || 'Échec de la connexion.');
      })
      .then(function () { byId('connect-btn').disabled = state.busy; });
  }

  function forgetToken() {
    if (isDirty() && !window.confirm('Vous avez des modifications non publiées. Oublier le token les fera perdre. Continuer ?')) return;
    sessionStorage.removeItem('gh_pat');
    state.token = '';
    state.data = null;
    state.site = null;
    state.baseData = null;
    state.baseSite = null;
    state.pendingPhotos = {};
    byId('pat-input').value = '';
    byId('editor').classList.add('locked');
    byId('editor').inert = true;
    byId('publish-bar').hidden = true;
    byId('forget-btn').hidden = true;
    setStatus('info', 'Token oublié.');
  }

  // ─── Load + normalize data ───────────────────────────────────
  function loadJsonFile(path) {
    return readRemoteFile(path, BRANCH).then(function (file) {
      if (!file) throw new Error('Impossible de trouver ' + path + ' sur la branche « ' + BRANCH + ' ».');
      return { sha: file.sha, data: JSON.parse(file.text) };
    });
  }

  function normalizeData(d) {
    d = d || {};
    d.experience = d.experience || [];
    d.education = d.education || [];
    d.skills = d.skills || {};
    d.skills.software = d.skills.software || [];
    d.skills.languages = d.skills.languages || [];
    d.projects = d.projects || [];
    d.projects.forEach(function (p) {
      // Leftovers of the removed gradient bar / category colors.
      delete p.gradient;
      delete p.categoryClass;
    });
    d.outings = d.outings || [];
    // Every outing needs a stable slug: it names its pages (outing-<slug>.html).
    d.outings.forEach(function (o) { if (!o.slug) o.slug = uniqueSlug(d.outings, o); });
    d.outings.forEach(function (o) {
      ['title', 'summit', 'area', 'duration', 'story'].forEach(function (k) { o[k] = asLang(o[k]); });
      o.photos = (o.photos || []).filter(function (ph) { return ph && PHOTO_PATH_RE.test(ph.file || ''); });
      o.photos.forEach(function (ph) { ph.caption = asLang(ph.caption); });
    });
    return d;
  }

  // Slug from the English title (or any title, or the date), unique among
  // the outings. Set once: editing the title later doesn't change the URL.
  function uniqueSlug(outings, outing) {
    var t = outing.title || {};
    var base = window.SiteRender.slugify(t.en || firstLang(t) || outing.date || 'outing') || 'outing';
    var taken = {};
    (outings || []).forEach(function (o) { if (o !== outing && o.slug) taken[o.slug] = true; });
    var slug = base, n = 2;
    while (taken[slug]) { slug = base + '-' + n; n += 1; }
    return slug;
  }

  // {en,fr,nb,sv}; an older plain string becomes the English text.
  function asLang(v) {
    if (v && typeof v === 'object') return v;
    var o = emptyLang();
    o.en = v || '';
    return o;
  }

  // Every photo file an outing list points to (large + thumbnail).
  function outingPhotoPaths(outings) {
    var set = {};
    (outings || []).forEach(function (o) {
      (o.photos || []).forEach(function (ph) {
        [ph.file, ph.thumb].forEach(function (path) { if (PHOTO_PATH_RE.test(path || '')) set[path] = true; });
      });
    });
    return set;
  }

  function sanitizeColor(value, fallback) {
    return /^#[0-9a-f]{6}$/i.test(value || '') ? value.toLowerCase() : fallback;
  }
  function findFont(kind, value) {
    var list = THEME_FONTS[kind];
    for (var i = 0; i < list.length; i++) if (list[i].value === value) return list[i];
    return null;
  }
  function sanitizeTheme(t) {
    t = t || {};
    var out = {};
    THEME_COLORS.forEach(function (c) { out[c.key] = sanitizeColor(t[c.key], DEFAULT_THEME[c.key]); });
    out.fontBody = findFont('body', t.fontBody) ? t.fontBody : DEFAULT_THEME.fontBody;
    out.fontHeading = findFont('heading', t.fontHeading) ? t.fontHeading : DEFAULT_THEME.fontHeading;
    return out;
  }

  function normalizeSite(s) {
    s = s || {};
    s.profile = s.profile || {};
    ['headline', 'title', 'description', 'ctaPrimary', 'ctaSecondary'].forEach(function (k) {
      s.profile[k] = s.profile[k] || emptyLang();
    });
    s.contact = s.contact || {};
    ['intro', 'emailLabel', 'phoneLabel', 'linkedinLabel'].forEach(function (k) {
      s.contact[k] = s.contact[k] || emptyLang();
    });
    s.footerLinks = s.footerLinks || [];
    // Project-page texts are {en,fr,nb,sv}; an older plain string becomes the English text.
    s.projectPages = s.projectPages || {};
    Object.keys(PROJECT_PAGE_FIELDS).forEach(function (k) {
      var page = s.projectPages[k] = s.projectPages[k] || {};
      PROJECT_PAGE_FIELDS[k].forEach(function (f) { page[f[0]] = asLang(page[f[0]]); });
      page.summary = page.summary || {};
      SUMMARY_FIELDS.forEach(function (f) { page.summary[f[0]] = asLang(page.summary[f[0]]); });
    });
    var mountain = s.mountaineeringPage = s.mountaineeringPage || {};
    MOUNTAIN_PAGE_FIELDS.forEach(function (f) { mountain[f[0]] = asLang(mountain[f[0]]); });
    mountain.labels = mountain.labels || {};
    MOUNTAIN_LABEL_FIELDS.forEach(function (f) { mountain.labels[f[0]] = asLang(mountain.labels[f[0]]); });
    s.seo = s.seo || {};
    PAGES.forEach(function (p) { s.seo[p.key] = s.seo[p.key] || {}; });
    s.person = s.person || {};
    s.person.name = s.person.name || 'Louis Nicard';
    s.person.jobTitle = s.person.jobTitle || '';
    s.person.worksFor = s.person.worksFor || '';
    s.person.alumniOf = s.person.alumniOf || [];
    s.theme = sanitizeTheme(s.theme);
    return s;
  }

  function loadAllData() {
    return Promise.all([loadJsonFile(FILE_PATH), loadJsonFile(SITE_FILE_PATH)])
      .then(function (results) {
        state.loadedShaPortfolio = results[0].sha;
        state.data = normalizeData(results[0].data);
        state.loadedShaSite = results[1].sha;
        state.site = normalizeSite(results[1].data);
        // Baseline after normalization, so filling in defaults isn't "a change".
        state.baseData = JSON.stringify(state.data);
        state.baseSite = JSON.stringify(state.site);
        state.pendingPhotos = {};
        updateDirty();
      });
  }

  // ─── Page building (publish + preview) ───────────────────────
  // Replaces what's between "<!-- NAME -->" and "<!-- /NAME -->", re-indented
  // like the opening comment. A function replacer is used so "$" in user text
  // is never interpreted as a replacement pattern. Missing sentinel = error:
  // never silently skip a page.
  function replaceSentinel(html, name, inner, path) {
    var re = new RegExp('([ \\t]*)(<!-- ' + name + ' -->)[\\s\\S]*?(<!-- /' + name + ' -->)');
    if (!re.test(html)) {
      throw new Error('Repère « ' + name + ' » introuvable dans ' + path + ' — publication annulée, rien n’a été modifié.');
    }
    return html.replace(re, function (all, indent, open, close) {
      var body = String(inner).split('\n').map(function (line) { return indent + line; }).join('\n');
      return indent + open + '\n' + body + '\n' + indent + close;
    });
  }
  function hasSentinel(html, name) { return html.indexOf('<!-- ' + name + ' -->') !== -1; }

  function fontsUrl(theme) {
    var body = findFont('body', theme.fontBody) || THEME_FONTS.body[0];
    var heading = findFont('heading', theme.fontHeading) || THEME_FONTS.heading[0];
    return 'https://fonts.googleapis.com/css2?family=' + body.spec + '&family=' + heading.spec + '&display=swap';
  }
  function themeCss(theme) {
    var t = sanitizeTheme(theme);
    var vars = THEME_COLORS.map(function (c) { return c.css + ':' + t[c.key] + ';'; });
    vars.push('--font-body:' + findFont('body', t.fontBody).stack + ';');
    vars.push('--font-heading:' + findFont('heading', t.fontHeading).stack + ';');
    return ':root{' + vars.join('') + '}';
  }
  function themeBlock(theme) {
    var t = sanitizeTheme(theme);
    return '<link rel="stylesheet" href="' + escapeHtml(fontsUrl(t)) + '">\n<style>' + themeCss(t) + '</style>';
  }

  function jsonLdBlock(site) {
    var person = site.person || {};
    var contact = site.contact || {};
    var obj = {
      '@context': 'https://schema.org',
      '@type': 'Person',
      name: person.name || 'Louis Nicard',
      url: PAGES_BASE,
      image: PAGES_BASE + 'photo_louis.jpg'
    };
    if (person.jobTitle) obj.jobTitle = person.jobTitle;
    if (person.worksFor) obj.worksFor = { '@type': 'Organization', name: person.worksFor };
    var alumni = (person.alumniOf || []).filter(Boolean);
    if (alumni.length) obj.alumniOf = alumni.map(function (n) { return { '@type': 'CollegeOrUniversity', name: n }; });
    if (contact.linkedinUrl) obj.sameAs = [normalizeExternalHref(contact.linkedinUrl)];
    // A "<" could end the <script> element early ("</script>") or open an
    // HTML comment ("<!--") that swallows the rest of the page: escape them all.
    var json = JSON.stringify(obj, null, 2).replace(/</g, '\\u003c');
    return '<script type="application/ld+json">\n' + json + '\n</script>';
  }

  function serializeNode(node) {
    if (node.nodeType === 1) return node.outerHTML;
    if (node.nodeType === 8) return '<!--' + node.data + '-->';
    if (node.nodeType === 3) {
      var tmp = document.createElement('div');
      tmp.appendChild(document.createTextNode(node.data));
      return tmp.innerHTML;
    }
    return '';
  }

  // Re-renders everything between <!-- PAGE:body --> and <!-- /PAGE:body -->
  // with assets/render.js on a parsed copy of the page. Static text that
  // render.js doesn't own (headings, labels) comes from the page itself.
  function rebuildBody(html, page, data, site) {
    var re = /(<!-- PAGE:body -->)[\s\S]*?(<!-- \/PAGE:body -->)/;
    if (!re.test(html)) {
      throw new Error('Repère « PAGE:body » introuvable dans ' + page.path + ' — publication annulée, rien n’a été modifié.');
    }
    if (!window.SiteRender) throw new Error('assets/render.js n’est pas chargé — rechargez la page admin.');
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var start = null, end = null;
    Array.prototype.forEach.call(doc.body.childNodes, function (n) {
      if (n.nodeType !== 8) return;
      if (n.data.trim() === 'PAGE:body') start = n;
      if (n.data.trim() === '/PAGE:body') end = n;
    });
    if (!start || !end) {
      throw new Error('Les repères PAGE:body de ' + page.path + ' doivent être directement dans <body>.');
    }
    window.SiteRender.renderAll(doc, page.lang, data, site);
    var out = '';
    for (var n = start.nextSibling; n && n !== end; n = n.nextSibling) out += serializeNode(n);
    return html.replace(re, function (all, open, close) { return open + out + close; });
  }

  // Tags in <head> are single-line: line breaks typed in a textarea would end
  // up (re-indented) inside the attribute value.
  function oneLine(v) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); }

  function buildPage(page, html, data, site) {
    var raw = (site.seo && site.seo[page.key]) || {};
    var seo = {};
    Object.keys(raw).forEach(function (k) { seo[k] = oneLine(raw[k]); });
    html = replaceSentinel(html, 'SEO:title', '<title>' + escapeHtml(seo.title) + '</title>', page.path);
    html = replaceSentinel(html, 'SEO:description', '<meta name="description" content="' + escapeHtml(seo.description) + '">', page.path);
    html = replaceSentinel(html, 'SEO:og-title', '<meta property="og:title" content="' + escapeHtml(seo.ogTitle || seo.title) + '">', page.path);
    html = replaceSentinel(html, 'SEO:og-description', '<meta property="og:description" content="' + escapeHtml(seo.ogDescription || seo.description) + '">', page.path);
    if (hasSentinel(html, 'SEO:og-image')) {
      var image = seo.ogImage || (PAGES_BASE + 'photo_louis.jpg');
      html = replaceSentinel(html, 'SEO:og-image', '<meta property="og:image" content="' + escapeHtml(image) + '">', page.path);
    }
    if (page.jsonld) html = replaceSentinel(html, 'SEO:jsonld', jsonLdBlock(site), page.path);
    html = replaceSentinel(html, 'THEME:vars', themeBlock(site.theme), page.path);
    html = rebuildBody(html, page, data, site);
    return html;
  }

  // ─── Publish ─────────────────────────────────────────────────
  function conflictError(path) {
    var err = new Error(path + ' a été modifié sur GitHub depuis que vous l’avez chargé.');
    err.conflict = true;
    err.path = path;
    return err;
  }

  // Builds the full list of files to write from a frozen snapshot, against the
  // files as they are at `ref`. Every page depends on both JSON files, so both
  // must be unchanged since loading (unless the user chose to overwrite).
  // ─── Outing pages + sitemap ──────────────────────────────────
  var SITEMAP_PATH = 'sitemap.xml';
  var LANG_CODES = ['en', 'fr', 'nb', 'sv'];
  function mountainKey(lang) { return { en: 'mountaineering', fr: 'mountaineering_fr', nb: 'mountaineering_no', sv: 'mountaineering_sv' }[lang]; }
  function pageByKey(key) { return PAGES.filter(function (p) { return p.key === key; })[0]; }

  // [{outing, lang, path}] for every outing with a slug, in the 4 languages.
  function outingPageList(data) {
    var out = [];
    ((data && data.outings) || []).forEach(function (o) {
      LANG_CODES.forEach(function (lang) {
        var path = window.SiteRender.outingPageFile(o, lang);
        if (path) out.push({ outing: o, lang: lang, path: path });
      });
    });
    return out;
  }

  // An outing page = the Mountaineering page of the same language (header,
  // footer, theme, scripts), with its own addresses, SEO tags and content.
  function buildOutingPage(op, mountainHtml, data, site) {
    if (!mountainHtml) throw new Error('Page Montagne introuvable pour la langue ' + op.lang + '.');
    var outing = op.outing;
    var files = {};
    LANG_CODES.forEach(function (lang) { files[lang] = window.SiteRender.outingPageFile(outing, lang); });
    var html = mountainHtml;
    // Addresses (canonical, hreflang, og:url, language switcher).
    LANG_CODES.forEach(function (lang) {
      var mountainFile = pageByKey(mountainKey(lang)).path;
      html = html.split('LouisNicard/' + mountainFile + '"').join('LouisNicard/' + files[lang] + '"');
      html = html.split('href="' + mountainFile + '"').join('href="' + files[lang] + '"');
    });
    html = html.replace('<meta property="og:type" content="website">', '<meta property="og:type" content="article">');

    // SEO tags from the outing itself.
    var contentLang = outing.title && outing.title[op.lang] ? op.lang : (outing.title && outing.title.en ? 'en' : op.lang);
    var title = oneLine(firstLangIn(outing.title, contentLang)) + ' | Louis Nicard';
    var description = oneLine([window.SiteRender.formatDate(outing.date, contentLang),
      window.SiteRender.outingMeta(outing, contentLang)].filter(Boolean).join(' · '));
    var cover = (outing.photos || []).filter(function (p) { return PHOTO_PATH_RE.test(p.file || ''); })[0];
    var image = cover ? PAGES_BASE + cover.file : PAGES_BASE + 'photo_louis.jpg';
    html = replaceSentinel(html, 'SEO:title', '<title>' + escapeHtml(title) + '</title>', op.path);
    html = replaceSentinel(html, 'SEO:description', '<meta name="description" content="' + escapeHtml(description) + '">', op.path);
    html = replaceSentinel(html, 'SEO:og-title', '<meta property="og:title" content="' + escapeHtml(title) + '">', op.path);
    html = replaceSentinel(html, 'SEO:og-description', '<meta property="og:description" content="' + escapeHtml(description) + '">', op.path);
    html = replaceSentinel(html, 'SEO:og-image', '<meta property="og:image" content="' + escapeHtml(image) + '">', op.path);

    // Body: same skip link, header and footer; the header shows the outing,
    // the back link returns to the cards; <main> holds the report.
    var re = /(<!-- PAGE:body -->)[\s\S]*?(<!-- \/PAGE:body -->)/;
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var heading = doc.getElementById('mountaineering-heading');
    var sub = doc.getElementById('mountaineering-subheading');
    var back = doc.getElementById('mountaineering-back-link');
    var main = doc.getElementById('main-content');
    if (!heading || !sub || !back || !main) throw new Error('Structure inattendue de la page Montagne (' + op.lang + ').');
    heading.id = 'outing-page-heading';
    sub.id = 'outing-page-subheading';
    back.id = 'outing-page-back';
    back.setAttribute('href', pageByKey(mountainKey(op.lang)).path);
    while (main.firstChild) main.removeChild(main.firstChild);
    var detail = doc.createElement('div');
    detail.id = 'outing-detail';
    detail.className = 'outing-detail';
    detail.setAttribute('data-outing', outing.id);
    main.appendChild(detail);
    window.SiteRender.renderAll(doc, op.lang, data, site);
    var start = null, end = null;
    Array.prototype.forEach.call(doc.body.childNodes, function (n) {
      if (n.nodeType !== 8) return;
      if (n.data.trim() === 'PAGE:body') start = n;
      if (n.data.trim() === '/PAGE:body') end = n;
    });
    var out = '';
    for (var n = start.nextSibling; n && n !== end; n = n.nextSibling) out += serializeNode(n);
    return html.replace(re, function (all, open, close) { return open + out + close; });
  }
  function firstLangIn(field, lang) { return (field && (field[lang] || field.en)) || firstLang(field); }

  // sitemap.xml: every page with its language alternates (x-default = EN).
  function sitemapXml(outingPages) {
    var groups = [];
    var byBase = {};
    PAGES.forEach(function (p) {
      var base = p.key.replace(/_(fr|no|sv)$/, '');
      if (!byBase[base]) { byBase[base] = {}; groups.push(byBase[base]); }
      byBase[base][p.lang] = p.path;
    });
    var bySlug = {};
    outingPages.forEach(function (op) {
      if (!bySlug[op.outing.slug]) { bySlug[op.outing.slug] = {}; groups.push(bySlug[op.outing.slug]); }
      bySlug[op.outing.slug][op.lang] = op.path;
    });
    var url = function (path) { return PAGES_BASE + (path === 'index.html' ? '' : path); };
    var lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
      '        xmlns:xhtml="http://www.w3.org/1999/xhtml">'];
    groups.forEach(function (g) {
      LANG_CODES.forEach(function (lang) {
        if (!g[lang]) return;
        lines.push('  <url>', '    <loc>' + url(g[lang]) + '</loc>');
        LANG_CODES.forEach(function (l2) {
          if (g[l2]) lines.push('    <xhtml:link rel="alternate" hreflang="' + l2 + '" href="' + url(g[l2]) + '"/>');
        });
        lines.push('    <xhtml:link rel="alternate" hreflang="x-default" href="' + url(g.en || g[lang]) + '"/>', '  </url>');
      });
    });
    lines.push('</urlset>');
    return lines.join('\n') + '\n';
  }

  // photos: { add: [{path, base64}], remove: [path] } (see photoPlan).
  // Besides the 16 fixed pages, every outing has 4 pages of its own
  // (outing-<slug>.html…), built from the Mountaineering page of the same
  // language; pages of deleted outings are removed; sitemap.xml is rebuilt.
  function preparePublish(dataSnap, siteSnap, force, photos) {
    var dataText = stringifyJson(dataSnap);
    var siteText = stringifyJson(siteSnap);
    photos = photos || { add: [], remove: [] };
    var outingPages = outingPageList(dataSnap);
    var keep = {};
    outingPages.forEach(function (op) { keep[op.path] = true; });
    var stale = outingPageList(state.baseData ? JSON.parse(state.baseData) : { outings: [] })
      .map(function (op) { return op.path; }).filter(function (path) { return !keep[path]; });
    return function (ref, progress) {
      progress('Lecture des fichiers actuels…');
      var paths = [FILE_PATH, SITE_FILE_PATH].concat(PAGES.map(function (p) { return p.path; }))
        .concat(outingPages.map(function (op) { return op.path; }), stale, [SITEMAP_PATH]);
      return Promise.all(paths.map(function (p) { return readRemoteFile(p, ref); })).then(function (remote) {
        var rp = remote[0], rs = remote[1];
        if (!rp || !rs) throw new Error('Les fichiers de données sont introuvables sur ' + BRANCH + '.');
        if (!force) {
          if (rp.sha !== state.loadedShaPortfolio) throw conflictError(FILE_PATH);
          if (rs.sha !== state.loadedShaSite) throw conflictError(SITE_FILE_PATH);
        }
        progress('Génération des pages…');
        var files = [];
        if (rp.text !== dataText) files.push({ path: FILE_PATH, text: dataText });
        if (rs.text !== siteText) files.push({ path: SITE_FILE_PATH, text: siteText });
        var builtByKey = {};
        PAGES.forEach(function (page, i) {
          var current = remote[2 + i];
          if (!current) throw new Error(page.path + ' est introuvable sur ' + BRANCH + '.');
          var built = buildPage(page, current.text, dataSnap, siteSnap);
          builtByKey[page.key] = built;
          if (built !== current.text) files.push({ path: page.path, text: built });
        });
        var offset = 2 + PAGES.length;
        outingPages.forEach(function (op, i) {
          var current = remote[offset + i];
          var built = buildOutingPage(op, builtByKey[mountainKey(op.lang)], dataSnap, siteSnap);
          if (!current || built !== current.text) files.push({ path: op.path, text: built });
        });
        offset += outingPages.length;
        stale.forEach(function (path, i) {
          if (remote[offset + i]) files.push({ path: path, remove: true });
        });
        var sitemap = sitemapXml(outingPages);
        var currentSitemap = remote[offset + stale.length];
        if (!currentSitemap || currentSitemap.text !== sitemap) files.push({ path: SITEMAP_PATH, text: sitemap });
        photos.add.forEach(function (ph) { files.push({ path: ph.path, base64: ph.base64 }); });
        if (!photos.remove.length) return files;
        // Only delete files that really are there (a tree entry deleting a
        // missing path is an error).
        return listRemoteDir(PHOTO_DIR, ref).then(function (names) {
          photos.remove.forEach(function (path) {
            if (names[path.slice(PHOTO_DIR.length + 1)]) files.push({ path: path, remove: true });
          });
          return files;
        });
      });
    };
  }

  // Names of the files in a folder at `ref` ({} if the folder doesn't exist).
  function listRemoteDir(dir, ref) {
    return api(REPO_PATH + '/contents/' + encodePath(dir) + '?ref=' + encodeURIComponent(ref))
      .then(function (items) {
        var names = {};
        (Array.isArray(items) ? items : []).forEach(function (it) { if (it.type === 'file') names[it.name] = true; });
        return names;
      })
      .catch(function (err) { if (err.status === 404) return {}; throw err; });
  }

  // Photos to send (added in the editor and still used) and to delete (used
  // by the published version, no longer used by this one).
  function photoPlan(dataSnap) {
    var now = outingPhotoPaths(dataSnap.outings);
    var before = outingPhotoPaths(state.baseData ? JSON.parse(state.baseData).outings : []);
    var add = Object.keys(state.pendingPhotos).filter(function (path) { return now[path]; })
      .map(function (path) { return { path: path, base64: state.pendingPhotos[path] }; });
    var remove = Object.keys(before).filter(function (path) { return !now[path] && !state.pendingPhotos[path]; });
    return { add: add, remove: remove };
  }

  // force: overwrite data/*.json even if they changed on GitHub (conflict
  // dialog). resync: publish even with no edit, to rebuild every page from
  // the JSON (e.g. after a JSON file was edited directly on GitHub).
  function publish(force, resync) {
    if (state.busy || !state.data) return;
    if (!force && !resync && !isDirty()) return;
    byId('conflict-overlay').classList.remove('show');

    // Frozen copy taken at click time; the editor is locked until done anyway.
    var dataSnap = clone(state.data);
    var siteSnap = clone(state.site);
    var photos = photoPlan(dataSnap);
    setBusy(true);
    setPublishStatus('info', 'Publication…');
    var progress = function (msg) { setPublishStatus('info', msg); };

    enqueueWrite(function () {
      return commitChanges(preparePublish(dataSnap, siteSnap, force, photos), 'Update site via admin UI', progress);
    })
      .then(function (result) {
        state.baseData = JSON.stringify(dataSnap);
        state.baseSite = JSON.stringify(siteSnap);
        // Those photos are now on GitHub: no longer pending.
        photos.add.forEach(function (ph) { delete state.pendingPhotos[ph.path]; });
        // After this commit the remote JSON files hold exactly our snapshot.
        return Promise.all([gitBlobSha(stringifyJson(dataSnap)), gitBlobSha(stringifyJson(siteSnap))])
          .then(function (shas) {
            if (shas[0] && shas[1]) return shas;
            return Promise.all([readRemoteFile(FILE_PATH, BRANCH), readRemoteFile(SITE_FILE_PATH, BRANCH)])
              .then(function (files) { return [files[0].sha, files[1].sha]; });
          })
          .then(function (shas) {
            state.loadedShaPortfolio = shas[0];
            state.loadedShaSite = shas[1];
            if (!result.changed) {
              setPublishStatus('ok', 'Rien à publier : le site en ligne est déjà à jour et cohérent avec les données.');
              return;
            }
            var pages = result.files.map(function (f) { return f.path; }).filter(function (p) { return /\.html$/.test(p); });
            setPublishStatus('ok',
              'Publié (' + result.files.length + ' fichier' + (result.files.length > 1 ? 's' : '') + ', un seul commit). ' +
              'Le site en ligne se met à jour d’ici 1 à 5 minutes ; votre navigateur peut ensuite garder l’ancienne page ' +
              'jusqu’à 10 minutes — les liens ci-contre l’évitent.',
              verifyLinks(pages));
          });
      })
      .catch(function (err) {
        if (err && err.conflict) {
          byId('conflict-file').textContent = err.path;
          byId('conflict-overlay').classList.add('show');
          byId('conflict-overwrite').focus();
          setPublishStatus('err', 'Conflit : ' + err.message + ' Rien n’a été publié.');
        } else {
          setPublishStatus('err', (err && (err.tokenExpired || err.tokenScope)
            ? 'Rien n’a été publié. ' + err.message
            : ((err && err.message) || 'Erreur de publication.') + ' Rien n’a été publié.'));
        }
      })
      .then(function () { setBusy(false); });
  }

  function discardChanges() {
    if (!isDirty() || state.busy) return;
    if (!window.confirm('Abandonner toutes les modifications non publiées et recharger la version en ligne ?')) return;
    reloadRemote();
  }

  function reloadRemote() {
    byId('conflict-overlay').classList.remove('show');
    setBusy(true);
    setPublishStatus('info', 'Rechargement de la version en ligne…');
    loadAllData().then(function () {
      renderAll();
      setPublishStatus('ok', 'Version en ligne rechargée. Vos modifications locales ont été abandonnées.');
    }).catch(function (err) {
      setPublishStatus('err', err.message);
    }).then(function () { setBusy(false); });
  }

  function exportLocal() {
    var blob = new Blob([JSON.stringify({ portfolio: state.data, site: state.site }, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'portfolio-modifications-' + new Date().toISOString().slice(0, 10) + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // ─── Preview (unpublished content, opened in a new tab) ──────
  function openPreview() {
    if (!state.data || state.busy) return;
    var choice = byId('preview-page').value;
    // "outing:<id>": the page of one outing (English version), built from
    // the Mountaineering page like at publish time.
    var outingChoice = /^outing:(.+)$/.exec(choice);
    var outing = outingChoice ? state.data.outings.filter(function (o) { return o.id === outingChoice[1]; })[0] : null;
    var page = outing ? pageByKey('mountaineering') : (PAGES.filter(function (p) { return p.key === choice; })[0] || PAGES[0]);
    // Open synchronously (inside the click) so the browser doesn't block it.
    var win = window.open('', '_blank');
    if (!win) {
      setPublishStatus('err', 'Le navigateur a bloqué la fenêtre d’aperçu : autorisez les fenêtres pop-up pour ce site.');
      return;
    }
    win.document.write('<p style="font:16px sans-serif;padding:2rem">Préparation de l’aperçu…</p>');
    readRemoteFile(page.path, BRANCH).then(function (file) {
      if (!file) throw new Error(page.path + ' introuvable.');
      var dataCopy = clone(state.data), siteCopy = clone(state.site);
      var html = buildPage(page, file.text, dataCopy, siteCopy);
      if (outing) {
        var copy = dataCopy.outings.filter(function (o) { return o.id === outing.id; })[0];
        html = buildOutingPage({ outing: copy, lang: 'en', path: window.SiteRender.outingPageFile(copy, 'en') }, html, dataCopy, siteCopy);
      }
      // Assets resolve against the live site. render.js is dropped: the
      // content is already in the HTML, and it would otherwise replace it
      // with the published (older) JSON.
      html = html.replace(/<head([^>]*)>/i, '<head$1>\n<base href="' + PAGES_BASE + '">');
      html = html.replace(/<script[^>]*src="assets\/render\.js(?:\?[^"]*)?"[^>]*><\/script>\s*/i, '');
      // Photos not published yet are not on the site: embed them.
      Object.keys(state.pendingPhotos).forEach(function (path) {
        html = html.split('"' + path + '"').join('"data:image/jpeg;base64,' + state.pendingPhotos[path] + '"');
      });
      var url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
      win.location.href = url;
      setPublishStatus('info', 'Aperçu ouvert dans un nouvel onglet (non publié).');
    }).catch(function (err) {
      win.close();
      setPublishStatus('err', 'Aperçu impossible : ' + err.message);
    });
  }

  // ─── Tabs (with ARIA) ────────────────────────────────────────
  function initTabs() {
    var btns = Array.prototype.slice.call(document.querySelectorAll('.tab-btn'));
    function activate(btn, focus) {
      var tab = btn.getAttribute('data-tab');
      btns.forEach(function (b) {
        var on = b === btn;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
        b.tabIndex = on ? 0 : -1;
      });
      document.querySelectorAll('.tab-panel').forEach(function (p) {
        p.classList.toggle('active', p.getAttribute('data-tab-panel') === tab);
      });
      if (focus) btn.focus();
    }
    btns.forEach(function (btn, i) {
      var tab = btn.getAttribute('data-tab');
      var panel = document.querySelector('[data-tab-panel="' + tab + '"]');
      btn.id = 'tab-' + tab;
      btn.setAttribute('aria-controls', 'panel-' + tab);
      panel.id = 'panel-' + tab;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', btn.id);
      btn.addEventListener('click', function () { activate(btn, false); });
      btn.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowRight') activate(btns[(i + 1) % btns.length], true);
        else if (e.key === 'ArrowLeft') activate(btns[(i - 1 + btns.length) % btns.length], true);
      });
    });
    activate(btns.filter(function (b) { return b.classList.contains('active'); })[0] || btns[0], false);
  }

  // ─── Field builders ──────────────────────────────────────────
  // opts: multiline, rows, placeholder, max (character counter), check(value)
  // → warning string or '', help (static hint).
  function plainField(labelText, value, opts) {
    opts = opts || {};
    var group = el('div', 'field-group');
    var id = nextId('f');
    var label = el('label', 'field-label', labelText);
    label.htmlFor = id;
    group.appendChild(label);
    var input = el(opts.multiline ? 'textarea' : 'input', 'plain');
    if (!opts.multiline) input.type = 'text';
    if (opts.rows) input.rows = opts.rows;
    input.id = id;
    input.value = value || '';
    if (opts.placeholder) input.placeholder = opts.placeholder;
    group.appendChild(input);
    if (opts.help) group.appendChild(el('div', 'field-help', opts.help));
    var hint = el('div', 'field-hint');
    hint.setAttribute('aria-live', 'polite');
    group.appendChild(hint);
    function refresh() {
      var v = input.value;
      var parts = [];
      var warn = false;
      if (opts.max) {
        parts.push(v.length + ' / ' + opts.max + ' caractères conseillés');
        if (v.length > opts.max) warn = true;
      }
      if (opts.check) {
        var msg = opts.check(v.trim());
        if (msg) { parts.push(msg); warn = true; }
      }
      hint.textContent = parts.join(' — ');
      hint.classList.toggle('warn', warn);
    }
    input.addEventListener('input', refresh);
    refresh();
    group._input = input;
    return group;
  }

  // Writes straight into the target object on every keystroke.
  function bindLive(field, target, key, transform) {
    field._input.addEventListener('input', function () {
      target[key] = transform ? transform(field._input.value) : field._input.value;
      markDirty();
    });
  }

  // 4-language cluster with a "Traduire" button.
  function buildLangGroup(labelText, values, multiline) {
    values = values || emptyLang();
    var group = el('div', 'field-group lang-group');
    var head = el('div', 'lang-group-head');
    var labelId = nextId('lg');
    var label = el('span', 'field-label', labelText);
    label.id = labelId;
    head.appendChild(label);
    var translateBtn = el('button', 'admin-btn secondary small', 'Traduire');
    translateBtn.type = 'button';
    translateBtn.title = 'Remplit les langues vides à partir de la dernière langue modifiée (ou de la première remplie).';
    head.appendChild(translateBtn);
    group.appendChild(head);
    var grid = el('div', 'lang-grid');
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-labelledby', labelId);
    LANGS.forEach(function (l) {
      var code = l[0];
      var cell = el('div', 'lang-cell');
      var id = nextId('lang');
      var lab = el('label', null, l[1]);
      lab.htmlFor = id;
      cell.appendChild(lab);
      var input = document.createElement(multiline ? 'textarea' : 'input');
      if (!multiline) input.type = 'text';
      input.id = id;
      input.lang = code;
      input.value = values[code] || '';
      input.setAttribute('data-lang', code);
      input.addEventListener('input', function (e) { if (e.isTrusted) group._lastLang = code; });
      cell.appendChild(input);
      grid.appendChild(cell);
    });
    group.appendChild(grid);
    var status = el('div', 'translate-status');
    status.setAttribute('aria-live', 'polite');
    group.appendChild(status);
    group._translateBtn = translateBtn;
    group._translateStatus = status;
    translateBtn.addEventListener('click', function () { translateGroup(group); });
    return group;
  }
  function readLangGroup(group) {
    var out = emptyLang();
    group.querySelectorAll('[data-lang]').forEach(function (inp) {
      out[inp.getAttribute('data-lang')] = inp.value;
    });
    return out;
  }
  function bindLangGroupLive(group, target, key) {
    group.querySelectorAll('[data-lang]').forEach(function (inp) {
      inp.addEventListener('input', function () {
        target[key] = readLangGroup(group);
        markDirty();
      });
    });
  }

  // Light, non-blocking checks (shown under the field, never prevent saving).
  var checks = {
    email: function (v) { return v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? 'Ce n’est pas une adresse e-mail valide.' : ''; },
    phone: function (v) { return v && !/^\+?[0-9]{6,15}$/.test(v) ? 'Uniquement des chiffres, avec éventuellement un « + » au début (ex. +33612345678).' : ''; },
    url: function (v) { return v && !/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(normalizeExternalHref(v)) ? 'Adresse web invalide.' : ''; },
    absoluteImage: function (v) { return v && !/^https:\/\/\S+$/i.test(v) ? 'Mettez une adresse complète en https:// (les aperçus de partage n’acceptent pas les chemins relatifs).' : ''; },
    linkTarget: function (type) {
      return function (v) {
        if (!v) return 'Lien vide.';
        if (type === 'external') return checks.url(v);
        if (type === 'download') return /\.pdf$/i.test(v) ? '' : 'Un téléchargement doit pointer vers un fichier .pdf du site.';
        return /^[a-z0-9_./#-]+$/i.test(v) ? '' : 'Lien interne attendu (ex. research.html ou index.html#projects).';
      };
    }
  };

  // ─── Render editor ───────────────────────────────────────────
  function renderAll() {
    if (!state.data || !state.site) return;
    renderExperienceList();
    renderEducationList();
    renderSkillList('software');
    renderSkillList('languages');
    renderProjectList();
    renderOutingsList();
    renderMountainPageForm();
    renderProfileForm();
    renderContactForm();
    renderFooterLinksList();
    renderProjectPagesForm();
    renderSeoForm();
    renderThemeForm();
    renderMediaCards();
  }

  function entryRow(summaryMain, summarySub, handlers) {
    var row = el('div', 'entry-row');
    var sum = el('div', 'entry-summary');
    sum.appendChild(el('strong', null, summaryMain || '(sans titre)'));
    if (summarySub) sum.appendChild(el('span', null, summarySub));
    row.appendChild(sum);
    var actions = el('div', 'entry-actions');
    var label = summaryMain || 'cette entrée';
    [
      ['↑', 'secondary', 'Monter « ' + label + ' »', handlers.up],
      ['↓', 'secondary', 'Descendre « ' + label + ' »', handlers.down],
      ['Éditer', 'secondary', 'Éditer « ' + label + ' »', handlers.edit],
      ['Supprimer', 'danger', 'Supprimer « ' + label + ' »', handlers.del]
    ].forEach(function (b) {
      if (!b[3]) return;
      var btn = el('button', 'admin-btn small ' + b[1], b[0]);
      btn.type = 'button';
      btn.setAttribute('aria-label', b[2]);
      btn.title = b[2];
      btn.addEventListener('click', b[3]);
      actions.appendChild(btn);
    });
    row.appendChild(actions);
    return row;
  }

  function move(arr, index, delta) {
    var j = index + delta;
    if (j < 0 || j >= arr.length) return;
    var tmp = arr[index]; arr[index] = arr[j]; arr[j] = tmp;
    markDirty();
  }
  function removeAt(arr, index, label) {
    if (!window.confirm('Supprimer « ' + (label || 'cette entrée') + ' » ?')) return false;
    arr.splice(index, 1);
    markDirty();
    return true;
  }

  function renderList(hostId, arr, summary, openForm, rerender) {
    var host = byId(hostId);
    clear(host);
    if (!arr.length) host.appendChild(el('p', 'empty-note', 'Aucune entrée pour l’instant.'));
    arr.forEach(function (entry, i) {
      var s = summary(entry);
      host.appendChild(entryRow(s[0], s[1], {
        up: function () { move(arr, i, -1); rerender(); },
        down: function () { move(arr, i, 1); rerender(); },
        edit: function () { openForm(entry); },
        del: function () { if (removeAt(arr, i, s[0])) rerender(); }
      }));
    });
  }

  function renderExperienceList() {
    renderList('list-experience', state.data.experience, function (e) {
      return [e.org, joinParts([firstLang(e.role), firstLang(e.dateRange)])];
    }, openExperienceForm, renderExperienceList);
  }
  function renderEducationList() {
    renderList('list-education', state.data.education, function (e) {
      return [e.institution, joinParts([firstLang(e.degree), firstLang(e.dateRange)])];
    }, openEducationForm, renderEducationList);
  }
  function renderSkillList(kind) {
    renderList('list-skills-' + kind, state.data.skills[kind], function (e) {
      return [firstLang(e.label), ''];
    }, function (entry) { openSkillForm(kind, entry); }, function () { renderSkillList(kind); });
  }
  function renderProjectList() {
    renderList('list-projects', state.data.projects, function (p) {
      return [firstLang(p.title), firstLang(p.categoryLabel)];
    }, openProjectForm, renderProjectList);
  }
  function renderFooterLinksList() {
    var typeNames = { internal: 'page du site', external: 'site externe', download: 'téléchargement' };
    renderList('list-footer-links', state.site.footerLinks, function (l) {
      return [firstLang(l.label), joinParts([typeNames[l.type] || l.type, l.href])];
    }, openFooterLinkForm, renderFooterLinksList);
  }

  // Outings are always shown newest first (on the site too): no ↑/↓.
  // The "Aperçu" list also offers each outing's page.
  function refreshOutingPreviewOptions() {
    var select = byId('preview-page');
    var current = select.value;
    Array.prototype.slice.call(select.options).forEach(function (o) { if (/^outing:/.test(o.value)) select.removeChild(o); });
    state.data.outings.forEach(function (o) {
      var opt = el('option', null, 'Sortie : ' + (firstLang(o.title) || o.date || 'sans titre') + ' (EN)');
      opt.value = 'outing:' + o.id;
      select.appendChild(opt);
    });
    if (Array.prototype.some.call(select.options, function (o) { return o.value === current; })) select.value = current;
  }

  function renderOutingsList() {
    refreshOutingPreviewOptions();
    var host = byId('list-outings');
    clear(host);
    var list = state.data.outings;
    if (!list.length) host.appendChild(el('p', 'empty-note', 'Aucun récit pour l’instant.'));
    list.slice().sort(function (a, b) { return String(b.date || '').localeCompare(String(a.date || '')); })
      .forEach(function (o) {
        var title = firstLang(o.title);
        var n = (o.photos || []).length;
        var sub = joinParts([o.date ? window.SiteRender.formatDate(o.date, 'fr') : 'sans date', firstLang(o.summit),
          n ? n + ' photo' + (n > 1 ? 's' : '') : '']);
        host.appendChild(entryRow(title, sub, {
          edit: function () { openOutingForm(o); },
          del: function () {
            if (!window.confirm('Supprimer le récit « ' + (title || 'sans titre') + ' » et ses photos ?')) return;
            list.splice(list.indexOf(o), 1);
            markDirty();
            renderOutingsList();
          }
        }));
      });
  }

  function renderMountainPageForm() {
    var host = byId('mountain-page-fields');
    clear(host);
    var page = state.site.mountaineeringPage;
    MOUNTAIN_PAGE_FIELDS.forEach(function (row) {
      var group = buildLangGroup(row[1], page[row[0]], row[2]);
      bindLangGroupLive(group, page, row[0]);
      host.appendChild(group);
    });
    host.appendChild(el('h3', 'subsection-title', 'Libellés des informations clés'));
    MOUNTAIN_LABEL_FIELDS.forEach(function (row) {
      var group = buildLangGroup(row[1], page.labels[row[0]], false);
      bindLangGroupLive(group, page.labels, row[0]);
      host.appendChild(group);
    });
  }

  // ─── Site tab: profile / contact / project pages ─────────────
  function renderProfileForm() {
    var host = byId('profile-fields');
    clear(host);
    var p = state.site.profile;
    [
      ['headline', 'Sous-titre sous votre nom (en-tête de page)', false],
      ['title', 'Titre d’accroche', false],
      ['description', 'Paragraphe de présentation', true],
      ['ctaPrimary', 'Bouton principal (ex. « Contact me »)', false],
      ['ctaSecondary', 'Bouton secondaire (ex. « View projects »)', false]
    ].forEach(function (row) {
      var group = buildLangGroup(row[1], p[row[0]], row[2]);
      bindLangGroupLive(group, p, row[0]);
      host.appendChild(group);
    });
  }

  function renderContactForm() {
    var host = byId('contact-fields');
    clear(host);
    var c = state.site.contact;

    var intro = buildLangGroup('Phrase d’intro', c.intro, false);
    bindLangGroupLive(intro, c, 'intro');
    host.appendChild(intro);

    var email = plainField('E-mail (non traduit)', c.email, { check: checks.email });
    bindLive(email, c, 'email', function (v) { return v.trim(); });
    host.appendChild(email);
    var emailLabel = buildLangGroup('Libellé pour lecteur d’écran (e-mail) — l’adresse est ajoutée automatiquement', c.emailLabel, false);
    bindLangGroupLive(emailLabel, c, 'emailLabel');
    host.appendChild(emailLabel);

    var phoneDisplay = plainField('Téléphone tel qu’affiché (non traduit)', c.phoneDisplay);
    bindLive(phoneDisplay, c, 'phoneDisplay');
    host.appendChild(phoneDisplay);
    var phoneHref = plainField('Téléphone pour l’appel direct (chiffres, ex. +33612345678)', c.phoneHref, { check: checks.phone });
    bindLive(phoneHref, c, 'phoneHref', function (v) { return v.trim(); });
    host.appendChild(phoneHref);
    var phoneLabel = buildLangGroup('Libellé pour lecteur d’écran (téléphone)', c.phoneLabel, false);
    bindLangGroupLive(phoneLabel, c, 'phoneLabel');
    host.appendChild(phoneLabel);

    var linkedin = plainField('Adresse du profil LinkedIn', c.linkedinUrl, { check: checks.url, placeholder: 'https://www.linkedin.com/in/…' });
    bindLive(linkedin, c, 'linkedinUrl', function (v) { return v.trim(); });
    // Complete "linkedin.com/in/x" into a full https:// address when leaving the field.
    linkedin._input.addEventListener('change', function () {
      var v = normalizeExternalHref(linkedin._input.value);
      if (v !== linkedin._input.value) {
        linkedin._input.value = v;
        c.linkedinUrl = v;
        linkedin._input.dispatchEvent(new Event('input'));
      }
    });
    host.appendChild(linkedin);
    var linkedinLabel = buildLangGroup('Libellé pour lecteur d’écran (LinkedIn)', c.linkedinLabel, false);
    bindLangGroupLive(linkedinLabel, c, 'linkedinLabel');
    host.appendChild(linkedinLabel);
  }

  function renderProjectPagesForm() {
    var host = byId('project-pages-fields');
    clear(host);
    var pages = state.site.projectPages;
    [['research', 'Projet CAV (research.html, research_fr.html…)'],
      ['methodology', 'Projet Bangladesh (methodology_en.html, methodology_fr.html…)']
    ].forEach(function (def) {
      var page = pages[def[0]];
      host.appendChild(el('h3', 'subsection-title', def[1]));
      PROJECT_PAGE_FIELDS[def[0]].forEach(function (row) {
        var group = buildLangGroup(row[1], page[row[0]], false);
        bindLangGroupLive(group, page, row[0]);
        host.appendChild(group);
      });
      SUMMARY_FIELDS.forEach(function (row) {
        var group = buildLangGroup(row[1], page.summary[row[0]], true);
        bindLangGroupLive(group, page.summary, row[0]);
        host.appendChild(group);
      });
    });
  }

  // ─── SEO tab ─────────────────────────────────────────────────
  function renderSeoForm() {
    var host = byId('seo-fields');
    clear(host);

    host.appendChild(el('h3', 'subsection-title', 'Données structurées pour Google (pages d’accueil)'));
    var person = state.site.person;
    var job = plainField('Intitulé de poste', person.jobTitle, { placeholder: 'ex. Product Owner' });
    bindLive(job, person, 'jobTitle');
    host.appendChild(job);
    var works = plainField('Employeur actuel', person.worksFor, { placeholder: 'ex. Qlower (laisser vide si aucun)' });
    bindLive(works, person, 'worksFor');
    host.appendChild(works);
    var alumni = plainField('Écoles (séparées par des virgules)', (person.alumniOf || []).join(', '));
    bindLive(alumni, person, 'alumniOf', function (v) {
      return v.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    });
    host.appendChild(alumni);

    PAGES.forEach(function (page, index) {
      var seo = state.site.seo[page.key];
      var box = el('details', 'seo-page');
      if (index === 0) box.open = true;
      box.appendChild(el('summary', 'subsection-title', page.label + ' — ' + page.path));
      host.appendChild(box);
      [
        ['Titre de l’onglet et de Google (<title>)', 'title', { max: SEO_LIMITS.title }],
        ['Description pour Google', 'description', { max: SEO_LIMITS.description, multiline: true, rows: 2 }],
        ['Titre de l’aperçu de partage (réseaux sociaux)', 'ogTitle', { max: SEO_LIMITS.ogTitle }],
        ['Description de l’aperçu de partage', 'ogDescription', { max: SEO_LIMITS.ogDescription, multiline: true, rows: 2 }],
        ['Image de l’aperçu de partage (adresse complète)', 'ogImage', { check: checks.absoluteImage, placeholder: PAGES_BASE + 'photo_louis.jpg' }]
      ].forEach(function (row) {
        var field = plainField(row[0], seo[row[1]], row[2]);
        bindLive(field, seo, row[1], function (v) { return row[1] === 'ogImage' ? v.trim() : v.replace(/[\r\n]+/g, ' '); });
        box.appendChild(field);
      });
    });
  }

  // ─── Theme tab ───────────────────────────────────────────────
  function applyThemePreview(box) {
    var t = sanitizeTheme(state.site.theme);
    THEME_COLORS.forEach(function (c) { box.style.setProperty(c.css, t[c.key]); });
    box.style.setProperty('--font-body', findFont('body', t.fontBody).stack);
    box.style.setProperty('--font-heading', findFont('heading', t.fontHeading).stack);
    var link = byId('theme-preview-fonts');
    if (!link) {
      link = document.createElement('link');
      link.id = 'theme-preview-fonts';
      link.rel = 'stylesheet';
      document.head.appendChild(link);
    }
    link.href = fontsUrl(t);
  }

  function renderThemeForm() {
    var host = byId('theme-fields');
    clear(host);
    var theme = state.site.theme;

    var preview = el('div', 'theme-preview');
    preview.setAttribute('aria-label', 'Aperçu du thème');
    var bar = el('div', 'tp-header');
    bar.appendChild(el('strong', null, 'Louis Nicard'));
    bar.appendChild(el('span', null, 'Aperçu du thème'));
    preview.appendChild(bar);
    var card = el('div', 'tp-card');
    card.appendChild(el('span', 'tp-label', 'EXPERIENCE'));
    card.appendChild(el('div', 'tp-title', 'Work Experience'));
    card.appendChild(el('p', 'tp-text', 'Texte courant du site, dans la police du texte.'));
    card.appendChild(el('p', 'tp-muted', 'Texte atténué (dates, descriptions).'));
    card.appendChild(el('span', 'tp-pill', 'ArcGIS'));
    preview.appendChild(card);
    host.appendChild(preview);

    var grid = el('div', 'theme-grid');
    THEME_COLORS.forEach(function (def) {
      var group = el('div', 'field-group theme-color-row');
      var id = nextId('color');
      var label = el('label', 'field-label', def.label);
      label.htmlFor = id;
      group.appendChild(label);
      var input = document.createElement('input');
      input.type = 'color';
      input.id = id;
      input.value = theme[def.key];
      input.addEventListener('input', function () {
        theme[def.key] = input.value.toLowerCase();
        applyThemePreview(preview);
        markDirty();
      });
      group.appendChild(input);
      grid.appendChild(group);
    });
    host.appendChild(grid);

    [['fontBody', 'Police du texte', THEME_FONTS.body], ['fontHeading', 'Police des titres', THEME_FONTS.heading]]
      .forEach(function (row) {
        var key = row[0];
        var group = el('div', 'field-group');
        var id = nextId('font');
        var label = el('label', 'field-label', row[1]);
        label.htmlFor = id;
        group.appendChild(label);
        var select = document.createElement('select');
        select.id = id;
        row[2].forEach(function (opt) {
          var o = el('option', null, opt.value);
          o.value = opt.value;
          if (theme[key] === opt.value) o.selected = true;
          select.appendChild(o);
        });
        select.addEventListener('change', function () {
          theme[key] = select.value;
          applyThemePreview(preview);
          markDirty();
        });
        group.appendChild(select);
        host.appendChild(group);
      });

    var resetBtn = el('button', 'admin-btn secondary', 'Réinitialiser aux valeurs par défaut');
    resetBtn.type = 'button';
    resetBtn.addEventListener('click', function () {
      state.site.theme = clone(DEFAULT_THEME);
      markDirty();
      renderThemeForm();
    });
    host.appendChild(resetBtn);
    applyThemePreview(preview);
  }

  // ─── Footer links modal ──────────────────────────────────────
  function radioGroup(name, options, current) {
    var group = el('div', 'field-group');
    var legend = el('span', 'field-label', 'Type de lien');
    var legendId = nextId('rg');
    legend.id = legendId;
    group.appendChild(legend);
    var row = el('div', 'radio-row');
    row.setAttribute('role', 'radiogroup');
    row.setAttribute('aria-labelledby', legendId);
    options.forEach(function (o) {
      var lab = el('label');
      var r = document.createElement('input');
      r.type = 'radio';
      r.name = name;
      r.value = o[0];
      if (current === o[0]) r.checked = true;
      lab.appendChild(r);
      lab.appendChild(document.createTextNode(' ' + o[1]));
      row.appendChild(lab);
    });
    group.appendChild(row);
    return group;
  }

  function openFooterLinkForm(existing) {
    var isNew = !existing;
    var l = existing || { id: uuid(), type: 'internal', href: '', label: emptyLang() };
    openModal(isNew ? 'Nouveau lien de pied de page' : 'Modifier le lien', function (form) {
      form.appendChild(radioGroup('footerlinktype', [
        ['internal', 'Page du site'], ['external', 'Site externe (nouvel onglet)'], ['download', 'Téléchargement (PDF)']
      ], l.type));
      var currentType = function () {
        var c = form.querySelector('input[name="footerlinktype"]:checked');
        return c ? c.value : 'internal';
      };
      form._href = plainField('Adresse ou fichier', l.href, {
        placeholder: 'research.html, https://… ou fichier.pdf',
        check: function (v) { return checks.linkTarget(currentType())(v); }
      });
      form.appendChild(form._href);
      form.querySelectorAll('input[name="footerlinktype"]').forEach(function (r) {
        r.addEventListener('change', function () { form._href._input.dispatchEvent(new Event('input')); });
      });
      form._label = buildLangGroup('Texte affiché', l.label, false);
      form.appendChild(form._label);
    }, function (form) {
      var checked = form.querySelector('input[name="footerlinktype"]:checked');
      l.type = checked ? checked.value : 'internal';
      var href = form._href._input.value.trim();
      l.href = l.type === 'external' ? normalizeExternalHref(href) : href;
      l.label = readLangGroup(form._label);
      if (isNew) state.site.footerLinks.push(l);
      markDirty();
      renderFooterLinksList();
    });
  }

  // ─── Translation ─────────────────────────────────────────────
  function decodeEntities(str) {
    var ta = document.createElement('textarea');
    ta.innerHTML = String(str || '');
    return ta.value;
  }

  function geminiText(data) {
    if (!data) return '';
    if (typeof data.output_text === 'string') return data.output_text;
    var texts = [];
    (data.steps || data.outputs || []).forEach(function (step) {
      if (step && step.type && step.type !== 'model_output' && step.type !== 'text') return;
      (step.content || [step]).forEach(function (c) {
        if (c && typeof c.text === 'string') texts.push(c.text);
      });
    });
    return texts.join('');
  }

  function callGeminiTranslate(sourceLang, sourceText, targetLangs) {
    if (!state.geminiKey) return Promise.reject(new Error('pas de clé'));
    var schema = { type: 'object', properties: {}, required: [] };
    targetLangs.forEach(function (code) {
      schema.properties[code] = { type: 'string' };
      schema.required.push(code);
    });
    var targetNames = targetLangs.map(function (c) { return LANG_NAMES[c] + ' (key "' + c + '")'; }).join(', ');
    var prompt = 'You are a precise translator for a personal portfolio/CV website (English, French, ' +
      'Norwegian Bokmål, Swedish). Preserve proper nouns, brand/product names and technical ' +
      'acronyms exactly as given (e.g. SUMO, ArcGIS, VBA, PowerQuery, Kotlin, Jetpack Compose, ' +
      'Media3, NewPipeExtractor, ESTP, LRCLIB, TOEIC, CAV, Qlower). Keep line breaks. Match a ' +
      'professional CV tone.\n\nTranslate the following ' + LANG_NAMES[sourceLang] + ' text into ' +
      targetNames + '. Text:\n\n' + sourceText;

    return fetch(GEMINI_API, {
      method: 'POST',
      headers: { 'x-goog-api-key': state.geminiKey, 'content-type': 'application/json', 'Api-Revision': GEMINI_REVISION },
      body: JSON.stringify({
        model: GEMINI_MODEL,
        input: prompt,
        response_format: { type: 'text', mime_type: 'application/json', schema: schema }
      })
    }).then(function (res) {
      if (res.status === 400) throw new Error('requête refusée (400)');
      if (res.status === 401 || res.status === 403) throw new Error('clé invalide');
      if (res.status === 404) throw new Error('modèle indisponible');
      if (res.status === 429) throw new Error('quota gratuit atteint');
      if (!res.ok) throw new Error('erreur ' + res.status);
      return res.json();
    }, function () {
      throw new Error('appel bloqué par le navigateur ou réseau indisponible');
    }).then(function (data) {
      var text = geminiText(data).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
      var parsed;
      try { parsed = JSON.parse(text); } catch (e) { throw new Error('réponse illisible'); }
      targetLangs.forEach(function (code) {
        if (typeof parsed[code] !== 'string' || !parsed[code].trim()) throw new Error('traduction manquante (' + code + ')');
      });
      return parsed;
    });
  }

  // Splits on sentence boundaries into chunks MyMemory accepts, keeping the
  // surrounding whitespace so line breaks survive.
  function splitForMyMemory(text) {
    if (text.length <= MYMEMORY_MAX_CHARS) return [text];
    var pieces = text.match(/[^.!?\n]+[.!?]*[ \t]*|\n+/g) || [text];
    var chunks = [];
    var cur = '';
    pieces.forEach(function (p) {
      if (cur && (cur + p).length > MYMEMORY_MAX_CHARS) { chunks.push(cur); cur = ''; }
      while (p.length > MYMEMORY_MAX_CHARS) { chunks.push(p.slice(0, MYMEMORY_MAX_CHARS)); p = p.slice(MYMEMORY_MAX_CHARS); }
      cur += p;
    });
    if (cur) chunks.push(cur);
    return chunks;
  }

  function myMemoryOne(sourceLang, targetLang, text) {
    var lead = text.match(/^\s*/)[0];
    var trail = text.match(/\s*$/)[0];
    var core = text.trim();
    if (!core) return Promise.resolve(text);
    var url = MYMEMORY_API + '?q=' + encodeURIComponent(core) + '&langpair=' + sourceLang + '|' + targetLang;
    return fetch(url).then(function (res) {
      if (!res.ok) throw new Error('MyMemory : erreur ' + res.status + '.');
      return res.json();
    }, function () {
      throw new Error('MyMemory injoignable (réseau).');
    }).then(function (data) {
      // MyMemory answers HTTP 200 even for errors (length limit, daily quota):
      // the error message would otherwise be pasted in as a "translation".
      var status = Number(data && data.responseStatus);
      if (status !== 200 || (data && data.quotaFinished)) {
        if (status === 429 || (data && data.quotaFinished)) throw new Error('MyMemory : quota gratuit du jour atteint, réessayez demain.');
        throw new Error('MyMemory : ' + ((data && data.responseDetails) || 'erreur ' + status) + '.');
      }
      var out = data.responseData && data.responseData.translatedText;
      if (!out) throw new Error('MyMemory : réponse vide.');
      return lead + decodeEntities(out) + trail;
    });
  }

  function callMyMemoryTranslate(sourceLang, sourceText, targetLangs) {
    var chunks = splitForMyMemory(sourceText);
    return Promise.all(targetLangs.map(function (code) {
      // Chunks one after another (politer to the free API), targets in parallel.
      return chunks.reduce(function (acc, chunk) {
        return acc.then(function (done) {
          return myMemoryOne(sourceLang, code, chunk).then(function (t) { return done + t; });
        });
      }, Promise.resolve('')).then(function (text) { return [code, text]; });
    })).then(function (pairs) {
      var out = {};
      pairs.forEach(function (p) { out[p[0]] = p[1]; });
      return out;
    });
  }

  function translateViaBestAvailable(sourceLang, sourceText, targetLangs) {
    if (state.geminiKey) {
      return callGeminiTranslate(sourceLang, sourceText, targetLangs)
        .then(function (result) { return { result: result, provider: 'Gemini' }; })
        .catch(function (err) {
          return callMyMemoryTranslate(sourceLang, sourceText, targetLangs).then(function (result) {
            return { result: result, provider: 'MyMemory (Gemini a échoué : ' + err.message + ')' };
          });
        });
    }
    return callMyMemoryTranslate(sourceLang, sourceText, targetLangs)
      .then(function (result) { return { result: result, provider: 'MyMemory' }; });
  }

  function translateGroup(group) {
    var btn = group._translateBtn;
    var status = group._translateStatus;
    var inputs = {};
    group.querySelectorAll('[data-lang]').forEach(function (inp) { inputs[inp.getAttribute('data-lang')] = inp; });

    // Source: the language last typed in, else the first one filled.
    var sourceCode = (group._lastLang && inputs[group._lastLang].value.trim()) ? group._lastLang : null;
    if (!sourceCode) {
      for (var i = 0; i < LANGS.length; i++) {
        if (inputs[LANGS[i][0]].value.trim()) { sourceCode = LANGS[i][0]; break; }
      }
    }
    if (!sourceCode) { status.textContent = 'Remplissez au moins une langue avant de traduire.'; return; }
    var others = LANGS.map(function (l) { return l[0]; }).filter(function (c) { return c !== sourceCode; });
    var targets = others.filter(function (c) { return !inputs[c].value.trim(); });
    if (!targets.length) {
      if (!window.confirm('Les autres langues sont déjà remplies. Les remplacer par une traduction depuis ' + LANG_LABELS_FR[sourceCode] + ' ?')) return;
      targets = others;
    }

    btn.disabled = true;
    status.textContent = 'Traduction en cours depuis ' + LANG_LABELS_FR[sourceCode] + '… (le texte est envoyé au service de traduction)';
    translateViaBestAvailable(sourceCode, inputs[sourceCode].value, targets)
      .then(function (out) {
        targets.forEach(function (code) {
          if (!out.result[code]) return;
          inputs[code].value = out.result[code];
          // Lets live-bound fields (Site tab) store the value and mark the page dirty.
          inputs[code].dispatchEvent(new Event('input', { bubbles: true }));
        });
        status.textContent = 'Traduit via ' + out.provider + ' depuis ' + LANG_LABELS_FR[sourceCode] + '. Relisez avant de publier.';
      })
      .catch(function (err) { status.textContent = (err && err.message) || 'Échec de la traduction.'; })
      .then(function () { btn.disabled = false; });
  }

  // ─── Modal plumbing (focus, Escape, trap) ────────────────────
  var currentSave = null;
  var lastFocus = null;
  function focusables(root) {
    return Array.prototype.filter.call(
      root.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'),
      function (n) { return !n.disabled && n.offsetParent !== null; });
  }
  function openModal(title, buildForm, onSave) {
    lastFocus = document.activeElement;
    byId('modal-title').textContent = title;
    var form = byId('modal-form');
    clear(form);
    buildForm(form);
    currentSave = onSave;
    byId('modal-save').disabled = false;
    byId('modal-overlay').classList.add('show');
    var first = form.querySelector('input:not([type="radio"]), textarea, select') || form.querySelector('input');
    if (first) first.focus();
  }
  function closeModal() {
    byId('modal-overlay').classList.remove('show');
    currentSave = null;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function trapFocus(e, overlay) {
    if (e.key !== 'Tab') return;
    var items = focusables(overlay);
    if (!items.length) return;
    var first = items[0], last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  // ─── Experience / education / skills / projects modals ───────
  function openExperienceForm(existing) {
    var isNew = !existing;
    var e = existing || { id: uuid(), dateRange: emptyLang(), org: '', role: emptyLang(), description: emptyLang() };
    openModal(isNew ? 'Nouvelle expérience' : 'Modifier l’expérience', function (form) {
      form._org = plainField('Organisation (non traduit)', e.org);
      form._date = buildLangGroup('Période (ex. « March 2026 – August 2026 »)', e.dateRange, false);
      form._role = buildLangGroup('Poste', e.role, false);
      form._desc = buildLangGroup('Description (facultative)', e.description, true);
      [form._org, form._date, form._role, form._desc].forEach(function (g) { form.appendChild(g); });
    }, function (form) {
      e.org = form._org._input.value.trim();
      e.dateRange = readLangGroup(form._date);
      e.role = readLangGroup(form._role);
      e.description = readLangGroup(form._desc);
      if (isNew) state.data.experience.push(e);
      markDirty();
      renderExperienceList();
    });
  }

  function openEducationForm(existing) {
    var isNew = !existing;
    var e = existing || { id: uuid(), institution: '', country: emptyLang(), dateRange: emptyLang(), degree: emptyLang() };
    openModal(isNew ? 'Nouvelle formation' : 'Modifier la formation', function (form) {
      form._institution = plainField('Établissement (non traduit)', e.institution);
      form._country = buildLangGroup('Pays', e.country, false);
      form._date = buildLangGroup('Période', e.dateRange, false);
      form._degree = buildLangGroup('Diplôme', e.degree, false);
      [form._institution, form._country, form._date, form._degree].forEach(function (g) { form.appendChild(g); });
    }, function (form) {
      e.institution = form._institution._input.value.trim();
      e.country = readLangGroup(form._country);
      e.dateRange = readLangGroup(form._date);
      e.degree = readLangGroup(form._degree);
      if (isNew) state.data.education.push(e);
      markDirty();
      renderEducationList();
    });
  }

  function openSkillForm(kind, existing) {
    var isNew = !existing;
    var s = existing || { id: uuid(), label: emptyLang() };
    var noun = kind === 'software' ? 'logiciel' : 'langue';
    openModal(isNew ? (kind === 'software' ? 'Nouveau logiciel' : 'Nouvelle langue') : 'Modifier : ' + noun, function (form) {
      form._label = buildLangGroup('Libellé', s.label, false);
      form.appendChild(form._label);
    }, function (form) {
      s.label = readLangGroup(form._label);
      if (isNew) state.data.skills[kind].push(s);
      markDirty();
      renderSkillList(kind);
    });
  }

  function buildPillRow(host, values) {
    var row = el('div', 'pill-row');
    var head = el('div', 'pill-row-head');
    head.appendChild(el('span', null, 'Étiquette technique'));
    var rm = el('button', 'admin-btn danger small', 'Retirer');
    rm.type = 'button';
    rm.addEventListener('click', function () { host.removeChild(row); });
    head.appendChild(rm);
    row.appendChild(head);
    row.appendChild(buildLangGroup('Texte de l’étiquette', values, false));
    host.appendChild(row);
  }

  function openProjectForm(existing) {
    var isNew = !existing;
    var p = existing || {
      id: uuid(), categoryLabel: emptyLang(), title: emptyLang(), description: emptyLang(),
      techPills: [], link: { type: 'internal', href: '', linkText: emptyLang() }
    };
    openModal(isNew ? 'Nouveau projet' : 'Modifier le projet', function (form) {
      form._catLabel = buildLangGroup('Catégorie (petit libellé au-dessus du titre)', p.categoryLabel, false);
      form.appendChild(form._catLabel);
      form._title = buildLangGroup('Titre', p.title, false);
      form.appendChild(form._title);
      form._desc = buildLangGroup('Description', p.description, true);
      form.appendChild(form._desc);

      var pillsWrap = el('div', 'field-group');
      pillsWrap.appendChild(el('span', 'field-label', 'Étiquettes techniques'));
      var pillHost = el('div');
      (p.techPills || []).forEach(function (pill) { buildPillRow(pillHost, pill); });
      pillsWrap.appendChild(pillHost);
      var addPill = el('button', 'admin-btn secondary small', '+ Ajouter une étiquette');
      addPill.type = 'button';
      addPill.addEventListener('click', function () { buildPillRow(pillHost, emptyLang()); });
      pillsWrap.appendChild(addPill);
      form._pillHost = pillHost;
      form.appendChild(pillsWrap);

      var link = p.link || {};
      form.appendChild(radioGroup('linktype', [['internal', 'Page du site'], ['external', 'Site externe (nouvel onglet)']], link.type || 'internal'));
      var currentType = function () {
        var c = form.querySelector('input[name="linktype"]:checked');
        return c ? c.value : 'internal';
      };
      form._href = plainField('Adresse du lien', link.href, {
        placeholder: 'research.html ou https://…',
        check: function (v) { return checks.linkTarget(currentType())(v); }
      });
      form.appendChild(form._href);
      form.querySelectorAll('input[name="linktype"]').forEach(function (r) {
        r.addEventListener('change', function () { form._href._input.dispatchEvent(new Event('input')); });
      });
      form._linkText = buildLangGroup('Texte du lien (la flèche est ajoutée automatiquement)', link.linkText, false);
      form.appendChild(form._linkText);
    }, function (form) {
      p.categoryLabel = readLangGroup(form._catLabel);
      p.title = readLangGroup(form._title);
      p.description = readLangGroup(form._desc);
      p.techPills = [];
      form._pillHost.querySelectorAll('.pill-row').forEach(function (row) {
        var pill = readLangGroup(row);
        if (firstLang(pill)) p.techPills.push(pill);
      });
      var checked = form.querySelector('input[name="linktype"]:checked');
      var linkType = checked ? checked.value : 'internal';
      var href = form._href._input.value.trim();
      p.link = {
        type: linkType,
        href: linkType === 'external' ? normalizeExternalHref(href) : href,
        linkText: readLangGroup(form._linkText)
      };
      if (isNew) state.data.projects.push(p);
      markDirty();
      renderProjectList();
    });
  }

  // ─── Mountaineering outing modal ─────────────────────────────
  function numberField(labelText, value, help) {
    var group = plainField(labelText, value == null ? '' : String(value), {
      help: help,
      check: function (v) { return v && !/^\d{1,5}$/.test(v.replace(/[\s.,']/g, '')) ? 'Un nombre entier de mètres (ex. 4248).' : ''; }
    });
    group._input.inputMode = 'numeric';
    return group;
  }
  function readNumber(group) {
    var v = group._input.value.replace(/[\s.,']/g, '');
    return /^\d{1,5}$/.test(v) ? parseInt(v, 10) : null;
  }

  function photoSrc(path) {
    return state.pendingPhotos[path] ? 'data:image/jpeg;base64,' + state.pendingPhotos[path] : PAGES_BASE + path;
  }

  function randomName() {
    var a = new Uint8Array(4);
    crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }

  function openOutingForm(existing) {
    var isNew = !existing;
    var o = existing || {
      id: uuid(), date: '', title: emptyLang(), summit: emptyLang(), altitude: null, area: emptyLang(),
      elevationGain: null, duration: emptyLang(), difficulty: '', story: emptyLang(), photos: []
    };
    // Photos are edited on a copy: "Annuler" leaves the report untouched.
    var photos = clone(o.photos || []);
    var processing = 0;

    openModal(isNew ? 'Nouveau récit' : 'Modifier le récit', function (form) {
      form._date = plainField('Date de la sortie', o.date);
      form._date._input.type = 'date';
      form.appendChild(form._date);
      form._title = buildLangGroup('Titre du récit', o.title, false);
      form.appendChild(form._title);
      form._summit = buildLangGroup('Sommet ou objectif (ex. « Mont Blanc du Tacul »)', o.summit, false);
      form.appendChild(form._summit);
      var row = el('div', 'inline-fields');
      form._altitude = numberField('Altitude du sommet (m)', o.altitude);
      form._gain = numberField('Dénivelé positif (m)', o.elevationGain);
      row.appendChild(form._altitude);
      row.appendChild(form._gain);
      form.appendChild(row);
      form._area = buildLangGroup('Secteur / massif (ex. « Massif du Mont-Blanc »)', o.area, false);
      form.appendChild(form._area);
      form._duration = buildLangGroup('Durée (ex. « 2 jours » ou « 7 h 30 »)', o.duration, false);
      form.appendChild(form._duration);
      form._difficulty = plainField('Difficulté (non traduite, ex. « PD+ » ou « AD, IV »)', o.difficulty);
      form.appendChild(form._difficulty);
      form._c2c = plainField('Lien Camptocamp : votre sortie ou le topo de l’itinéraire (facultatif)', o.camptocampUrl, {
        placeholder: 'https://www.camptocamp.org/outings/… ou /routes/…',
        check: function (v) {
          if (!v) return '';
          return /^(https:\/\/)?(www\.)?camptocamp\.org\/(outings|routes)\/\d+/i.test(v) ? '' : 'Collez l’adresse d’une sortie ou d’un topo, ex. https://www.camptocamp.org/routes/54725';
        }
      });
      form.appendChild(form._c2c);
      form._story = buildLangGroup('Récit — ligne vide = nouveau paragraphe ; une ligne courte sans ponctuation suivie d’autres lignes (ex. « Météo ») = intertitre ; les retours à la ligne sont conservés', o.story, true);
      form._story.querySelectorAll('textarea').forEach(function (t) { t.rows = 10; });
      form.appendChild(form._story);

      // Photos
      var wrap = el('div', 'field-group');
      wrap.appendChild(el('span', 'field-label', 'Photos (dans l’ordre d’affichage)'));
      var list = el('div', 'photo-list');
      wrap.appendChild(list);
      var inputId = nextId('photos');
      var addLabel = el('label', 'field-label', 'Ajouter des photos (JPEG, PNG ou WebP ; redimensionnées et nettoyées de leurs métadonnées, dont la position GPS)');
      addLabel.htmlFor = inputId;
      wrap.appendChild(addLabel);
      var fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.id = inputId;
      fileInput.accept = 'image/*';
      fileInput.multiple = true;
      wrap.appendChild(fileInput);
      var status = el('div', 'field-hint');
      status.setAttribute('aria-live', 'polite');
      wrap.appendChild(status);
      form.appendChild(wrap);

      function drawPhotos() {
        clear(list);
        if (!photos.length) list.appendChild(el('p', 'empty-note', 'Aucune photo.'));
        photos.forEach(function (ph, i) {
          var item = el('div', 'photo-row');
          var img = el('img');
          img.src = photoSrc(ph.thumb || ph.file);
          img.alt = '';
          item.appendChild(img);
          var body = el('div', 'photo-row-body');
          var cap = buildLangGroup('Légende de la photo ' + (i + 1) + ' (facultative, sert aussi de texte alternatif)', ph.caption, false);
          cap.querySelectorAll('[data-lang]').forEach(function (inp) {
            inp.addEventListener('input', function () { ph.caption = readLangGroup(cap); });
          });
          body.appendChild(cap);
          var actions = el('div', 'entry-actions');
          [['↑', 'secondary', 'Monter la photo ' + (i + 1), function () { move(photos, i, -1); drawPhotos(); }],
            ['↓', 'secondary', 'Descendre la photo ' + (i + 1), function () { move(photos, i, 1); drawPhotos(); }],
            ['Retirer', 'danger', 'Retirer la photo ' + (i + 1), function () { photos.splice(i, 1); drawPhotos(); }]
          ].forEach(function (b) {
            var btn = el('button', 'admin-btn small ' + b[1], b[0]);
            btn.type = 'button';
            btn.setAttribute('aria-label', b[2]);
            btn.title = b[2];
            btn.addEventListener('click', b[3]);
            actions.appendChild(btn);
          });
          body.appendChild(actions);
          item.appendChild(body);
          list.appendChild(item);
        });
      }
      drawPhotos();

      fileInput.addEventListener('change', function () {
        var files = Array.prototype.slice.call(fileInput.files || []);
        fileInput.value = '';
        if (!files.length) return;
        var room = PHOTO_MAX_PER_OUTING - photos.length;
        if (room <= 0) { status.textContent = 'Maximum ' + PHOTO_MAX_PER_OUTING + ' photos par récit.'; status.classList.add('warn'); return; }
        var skipped = files.length - room;
        files = files.slice(0, room);
        processing += 1;
        byId('modal-save').disabled = true;
        status.classList.remove('warn');
        var done = 0, failed = [];
        status.textContent = 'Préparation des photos… 0 / ' + files.length;
        // One at a time: decoding several large phone photos at once can
        // exhaust memory on a phone.
        files.reduce(function (chain, file) {
          return chain.then(function () {
            if (!/^image\//.test(file.type)) { failed.push(file.name); return; }
            return Promise.all([prepareImage(file, PHOTO_FULL_BOX, PHOTO_FULL_BOX), prepareImage(file, PHOTO_THUMB_BOX, PHOTO_THUMB_BOX)])
              .then(function (out) {
                if (out[0].bytes > MEDIA_MAX_BYTES) throw new Error('trop lourde');
                var base = PHOTO_DIR + '/' + String(o.id).replace(/[^a-z0-9]/gi, '').slice(0, 8).toLowerCase() + '-' + randomName();
                var full = base + '.jpg', thumb = base + '-sm.jpg';
                state.pendingPhotos[full] = out[0].base64;
                state.pendingPhotos[thumb] = out[1].base64;
                photos.push({ file: full, thumb: thumb, width: out[0].width, height: out[0].height,
                  thumbWidth: out[1].width, thumbHeight: out[1].height, caption: emptyLang() });
              })
              .catch(function () { failed.push(file.name); })
              .then(function () {
                done += 1;
                status.textContent = 'Préparation des photos… ' + done + ' / ' + files.length;
              });
          });
        }, Promise.resolve()).then(function () {
          processing -= 1;
          if (!processing) byId('modal-save').disabled = false;
          drawPhotos();
          var msg = [];
          if (failed.length) msg.push('Illisible(s) : ' + failed.join(', ') + ' (format HEIC d’iPhone : exportez en JPEG).');
          if (skipped > 0) msg.push(skipped + ' photo(s) non ajoutée(s) : maximum ' + PHOTO_MAX_PER_OUTING + ' par récit.');
          status.textContent = msg.length ? msg.join(' ') : 'Photos ajoutées. Elles seront mises en ligne avec « Publier les modifications ».';
          status.classList.toggle('warn', msg.length > 0);
        });
      });
    }, function (form) {
      o.date = form._date._input.value;
      o.title = readLangGroup(form._title);
      o.summit = readLangGroup(form._summit);
      o.altitude = readNumber(form._altitude);
      o.elevationGain = readNumber(form._gain);
      o.area = readLangGroup(form._area);
      o.duration = readLangGroup(form._duration);
      o.difficulty = form._difficulty._input.value.trim();
      var c2c = form._c2c._input.value.trim();
      o.camptocampUrl = c2c ? normalizeExternalHref(c2c) : '';
      o.story = readLangGroup(form._story);
      o.photos = photos;
      if (isNew) {
        state.data.outings.push(o);
        o.slug = uniqueSlug(state.data.outings, o);
      }
      markDirty();
      renderOutingsList();
    });
  }

  // ─── Media (replace in place, one commit per upload) ─────────
  function setCardStatus(node, kind, msg, links) { fillStatus(node, kind, msg, links); }

  function readAsBase64(blob) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Impossible de lire le fichier.')); };
      reader.onload = function () { resolve(String(reader.result).split(',')[1] || ''); };
      reader.readAsDataURL(blob);
    });
  }

  // Re-encodes an image as JPEG, at most maxWidth wide (and maxHeight high,
  // when given). Also drops metadata (camera, GPS) that phone photos carry.
  function prepareImage(file, maxWidth, maxHeight) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Ce fichier n’est pas une image lisible.')); };
      img.onload = function () {
        URL.revokeObjectURL(url);
        var scale = Math.min(1, maxWidth / img.naturalWidth, (maxHeight || Infinity) / img.naturalHeight);
        var w = Math.round(img.naturalWidth * scale);
        var h = Math.round(img.naturalHeight * scale);
        var canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        var ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';     // transparent PNG areas → white, not black
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob(function (blob) {
          if (!blob) { reject(new Error('Conversion de l’image impossible.')); return; }
          readAsBase64(blob).then(function (b64) { resolve({ base64: b64, bytes: blob.size, width: w, height: h }); }, reject);
        }, 'image/jpeg', 0.82);
      };
      img.src = url;
    });
  }

  function renderMediaCards() {
    var host = byId('media-cards');
    clear(host);
    MEDIA.forEach(function (def) {
      var card = el('div', 'media-card');
      card.appendChild(el('h3', 'subsection-title', def.label + ' — ' + def.path));

      var preview = el('div', 'media-preview');
      if (def.kind === 'image') {
        var img = el('img');
        img.src = PAGES_BASE + def.path + '?t=' + Date.now();
        img.alt = 'Image actuelle : ' + def.label;
        preview.appendChild(img);
      } else {
        var link = el('a', 'status-link', 'Ouvrir le PDF actuel →');
        link.href = PAGES_BASE + def.path + '?t=' + Date.now();
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        preview.appendChild(link);
      }
      card.appendChild(preview);

      var inputId = nextId('media');
      var label = el('label', 'field-label', def.kind === 'image'
        ? 'Nouvelle image (JPEG, PNG ou WebP — redimensionnée à ' + def.maxWidth + ' px de large maximum)'
        : 'Nouveau PDF (5 Mo maximum)');
      label.htmlFor = inputId;
      card.appendChild(label);
      var fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.id = inputId;
      fileInput.accept = def.accept;
      card.appendChild(fileInput);

      var uploadBtn = el('button', 'admin-btn', 'Remplacer et publier');
      uploadBtn.type = 'button';
      card.appendChild(uploadBtn);

      var status = el('div', 'media-status');
      status.setAttribute('data-base-class', 'media-status');
      status.setAttribute('aria-live', 'polite');
      card.appendChild(status);

      fileInput.addEventListener('change', function () {
        var f = fileInput.files && fileInput.files[0];
        if (f && def.kind === 'image' && preview.querySelector('img')) {
          preview.querySelector('img').src = URL.createObjectURL(f);
        }
        setCardStatus(status, '', '');
      });
      uploadBtn.addEventListener('click', function () {
        var f = fileInput.files && fileInput.files[0];
        if (!f) { setCardStatus(status, 'err', 'Choisissez d’abord un fichier.'); return; }
        uploadMedia(def, f, status, preview);
      });
      host.appendChild(card);
    });
  }

  function uploadMedia(def, file, status, preview) {
    if (state.busy) return;
    var prepared;
    if (def.kind === 'image') {
      if (!/^image\//.test(file.type)) { setCardStatus(status, 'err', 'Merci de choisir une image (JPEG, PNG ou WebP).'); return; }
      prepared = prepareImage(file, def.maxWidth);
    } else {
      if (file.type !== 'application/pdf' && !/\.pdf$/i.test(file.name)) { setCardStatus(status, 'err', 'Merci de choisir un fichier PDF.'); return; }
      prepared = readAsBase64(file).then(function (b64) { return { base64: b64, bytes: file.size }; });
    }

    setBusy(true);
    setCardStatus(status, 'info', 'Préparation du fichier…');
    prepared.then(function (media) {
      if (media.bytes > MEDIA_MAX_BYTES) {
        throw new Error('Fichier trop lourd (' + (media.bytes / 1048576).toFixed(1) + ' Mo, maximum 5 Mo). ' +
          (def.kind === 'pdf' ? 'Compressez le PDF (ex. « Réduire la taille » dans votre outil PDF) puis réessayez.' : ''));
      }
      return enqueueWrite(function () {
        return commitChanges(function () {
          return [{ path: def.path, base64: media.base64 }];
        }, 'Upload ' + def.path + ' via admin UI', function (msg) { setCardStatus(status, 'info', msg); });
      }).then(function (result) {
        if (!result.changed) {
          setCardStatus(status, 'ok', 'Ce fichier est identique à celui en ligne : rien à publier.');
          return;
        }
        if (def.kind === 'image' && preview.querySelector('img')) {
          preview.querySelector('img').src = PAGES_BASE + def.path + '?t=' + Date.now();
        }
        setCardStatus(status, 'ok',
          'Publié' + (media.width ? ' (' + media.width + '×' + media.height + ' px, ' + Math.round(media.bytes / 1024) + ' Ko)' : '') +
          '. En ligne d’ici 1 à 5 minutes ; l’ancien fichier peut rester en cache jusqu’à 10 minutes.',
          verifyLinks([def.path]));
      });
    }).catch(function (err) {
      setCardStatus(status, 'err', (err && err.message) || 'Erreur lors de l’envoi.');
    }).then(function () { setBusy(false); });
  }

  // ─── Init ────────────────────────────────────────────────────
  function init() {
    byId('conn-status').setAttribute('data-base-class', 'status-banner');
    byId('publish-status').setAttribute('data-base-class', 'publish-status');
    byId('editor').inert = true;
    initTabs();

    var select = byId('preview-page');
    PAGES.forEach(function (p) {
      var o = el('option', null, p.label);
      o.value = p.key;
      select.appendChild(o);
    });

    byId('connect-btn').addEventListener('click', testConnection);
    byId('pat-input').addEventListener('keydown', function (e) { if (e.key === 'Enter') testConnection(); });
    byId('forget-btn').addEventListener('click', forgetToken);
    byId('publish-btn').addEventListener('click', function () { publish(false); });
    byId('discard-btn').addEventListener('click', discardChanges);
    byId('preview-btn').addEventListener('click', openPreview);
    byId('resync-btn').addEventListener('click', function () { publish(false, true); });

    byId('modal-save').addEventListener('click', function () {
      if (currentSave) currentSave(byId('modal-form'));
      closeModal();
    });
    byId('modal-cancel').addEventListener('click', closeModal);
    byId('modal-form').addEventListener('submit', function (e) { e.preventDefault(); });
    byId('modal-overlay').addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeModal();
      trapFocus(e, byId('modal-overlay'));
    });

    document.querySelectorAll('[data-add]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var target = btn.getAttribute('data-add');
        if (target === 'experience') openExperienceForm(null);
        else if (target === 'education') openEducationForm(null);
        else if (target === 'skills-software') openSkillForm('software', null);
        else if (target === 'skills-languages') openSkillForm('languages', null);
        else if (target === 'projects') openProjectForm(null);
        else if (target === 'footer-links') openFooterLinkForm(null);
        else if (target === 'outings') openOutingForm(null);
      });
    });

    byId('conflict-overwrite').addEventListener('click', function () { publish(true); });
    byId('conflict-export').addEventListener('click', exportLocal);
    byId('conflict-reload').addEventListener('click', function () {
      if (window.confirm('Abandonner vos modifications et recharger la version en ligne ?')) reloadRemote();
    });
    byId('conflict-close').addEventListener('click', function () { byId('conflict-overlay').classList.remove('show'); });
    byId('conflict-overlay').addEventListener('keydown', function (e) {
      if (e.key === 'Escape') byId('conflict-overlay').classList.remove('show');
      trapFocus(e, byId('conflict-overlay'));
    });

    // Warn before closing the tab with unpublished work or a write in flight.
    window.addEventListener('beforeunload', function (e) {
      if (isDirty() || state.busy) { e.preventDefault(); e.returnValue = ''; }
    });

    var saved = sessionStorage.getItem('gh_pat');
    if (saved) {
      byId('pat-input').value = saved;
      setStatus('info', 'Token restauré — cliquez « Tester la connexion » pour continuer.');
    }

    var geminiInput = byId('ai-key-input');
    var savedGeminiKey = sessionStorage.getItem('gemini_api_key');
    if (savedGeminiKey) { geminiInput.value = savedGeminiKey; state.geminiKey = savedGeminiKey; }
    geminiInput.addEventListener('input', function () {
      state.geminiKey = geminiInput.value.trim();
      if (state.geminiKey) sessionStorage.setItem('gemini_api_key', state.geminiKey);
      else sessionStorage.removeItem('gemini_api_key');
    });
  }

  init();
})();
