(function () {
  'use strict';

  // ─── Config ──────────────────────────────────────────────────
  var OWNER = 'Ultra0Magnus';
  var REPO = 'LouisNicard';
  var BRANCH = new URLSearchParams(location.search).get('branch') || 'dev';
  var FILE_PATH = 'data/portfolio.json';
  var SITE_FILE_PATH = 'data/site.json';
  // pageKey -> [file path, has an og:image sentinel]
  var SEO_PAGES = {
    index: ['index.html', true],
    index_fr: ['index_fr.html', true],
    index_no: ['index_no.html', true],
    index_sv: ['index_sv.html', true],
    research: ['research.html', false],
    methodology: ['methodology_en.html', false]
  };
  var API = 'https://api.github.com';
  var PAGES_BASE = 'https://ultra0magnus.github.io/LouisNicard/';
  // Replaceable media: fixed filenames, so overwriting one keeps every
  // existing HTML/JSON/JS reference (img src, og:image, download links,
  // site.js iframe allowlist) pointing at the right place with no rewrite.
  var MEDIA = [
    { key: 'photo', label: 'Photo de profil', path: 'photo_louis.jpg', kind: 'image', mime: 'image/jpeg', accept: 'image/jpeg,.jpg,.jpeg' },
    { key: 'background', label: 'Image de fond', path: 'background.jpg', kind: 'image', mime: 'image/jpeg', accept: 'image/jpeg,.jpg,.jpeg' },
    { key: 'cavPdf', label: 'Rapport CAV (PDF)', path: 'CID06025197-Research-Paper-Quddus.pdf', kind: 'pdf', mime: 'application/pdf', accept: 'application/pdf,.pdf' },
    { key: 'bdPdf', label: 'Rapport Bangladesh (PDF)', path: 'project-report.pdf', kind: 'pdf', mime: 'application/pdf', accept: 'application/pdf,.pdf' }
  ];
  var MEDIA_MAX_BYTES = 5 * 1024 * 1024; // 5 Mo

  // ─── Theme (colors + fonts, written statically into each page's <head>) ──
  // Closed color set = the CSS custom properties already in assets/styles.css
  // (--radius is deliberately excluded: it's the "sharp corners" decision,
  // not a color, and isn't meant to be user-editable here).
  var THEME_COLORS = [
    { key: 'navy', label: 'Bleu principal (navy)' },
    { key: 'navy2', label: 'Bleu secondaire (navy2)' },
    { key: 'text', label: 'Texte' },
    { key: 'muted', label: 'Texte atténué' },
    { key: 'bg', label: 'Fond' },
    { key: 'bgAlt', label: 'Fond alterné' },
    { key: 'border', label: 'Bordures' }
  ];
  // Closed font choices only — all already preloaded by assets/styles.css,
  // so switching never needs a new font request and can't break layout with
  // an unknown family.
  var THEME_FONTS = {
    body: [
      { value: 'Inter', stack: "'Inter', system-ui, sans-serif" },
      { value: 'Roboto', stack: "'Roboto', system-ui, sans-serif" },
      { value: 'Work Sans', stack: "'Work Sans', system-ui, sans-serif" }
    ],
    heading: [
      { value: 'DM Serif Display', stack: "'DM Serif Display', Georgia, serif" },
      { value: 'Playfair Display', stack: "'Playfair Display', Georgia, serif" },
      { value: 'Merriweather', stack: "'Merriweather', Georgia, serif" }
    ]
  };
  var DEFAULT_THEME = {
    navy: '#1b2d5a', navy2: '#2c4080', text: '#1c1c1c', muted: '#686868',
    bg: '#ffffff', bgAlt: '#f5f4f0', border: '#d6d3cb',
    fontBody: 'Inter', fontHeading: 'DM Serif Display'
  };
  var LANGS = [['en', 'EN'], ['fr', 'FR'], ['nb', 'NB'], ['sv', 'SV']];
  var LANG_NAMES = { en: 'English', fr: 'French', nb: 'Norwegian Bokmål', sv: 'Swedish' };

  // ─── Translation config ────────────────────────────────────────
  // Gemini: optional, better quality, needs a free API key. Falls back to
  // MyMemory (no key, no signup) if no key is set or the Gemini call fails.
  var GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta/interactions';
  var GEMINI_MODEL = 'gemini-3.5-flash';
  var MYMEMORY_API = 'https://api.mymemory.translated.net/get';

  // ─── State ───────────────────────────────────────────────────
  var state = {
    token: '',
    geminiKey: '',
    connected: false,
    data: null,             // portfolio.json working copy
    site: null,             // site.json working copy
    loadedShaPortfolio: null,
    loadedShaSite: null,
    dirtyPortfolio: false,
    dirtySite: false,
    dirtySeo: {},          // pageKey -> true if that page's HTML needs republishing
    dirtyTheme: false      // theme changed -> every page's <style> sentinel needs republishing
  };

  // ─── Tiny DOM helpers ────────────────────────────────────────
  function byId(id) { return document.getElementById(id); }
  function el(tag, className, text) {
    var n = document.createElement(tag);
    if (className) n.className = className;
    if (text != null) n.textContent = text;
    return n;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now() + '-' + Math.floor(Math.random() * 1e9);
  }
  function emptyLang() { return { en: '', fr: '', nb: '', sv: '' }; }
  function clone(obj) { return JSON.parse(JSON.stringify(obj)); }

  // A bare domain like "youtube.fr" has no scheme, so a browser treats it as
  // a path relative to the current page instead of an external site. Assume
  // https:// when nothing else (http:, mailto:, //...) is already present.
  function normalizeExternalHref(href) {
    var v = (href || '').trim();
    if (!v) return v;
    if (/^[a-z][a-z0-9+.-]*:/i.test(v) || v.indexOf('//') === 0) return v;
    return 'https://' + v;
  }

  // ─── SEO tag rewriting (publish-time, not render-time) ────────
  // The JSON stores plain text; HTML entities are only produced here, right
  // before writing a tag, so the data itself never carries pre-escaped markup.
  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Swaps the HTML between "<!-- SEO:key -->" and "<!-- /SEO:key -->" for
  // newTagHtml. These sentinels bracket the tag (comments can't live inside
  // <title> or an attribute value), so this is a simple string replace, not
  // a full HTML parse.
  // sentinelName is the full marker after "<!-- ", e.g. "SEO:title" or
  // "THEME:vars" — callers are responsible for their own prefix.
  function replaceSentinel(html, sentinelName, newTagHtml) {
    var re = new RegExp('(<!-- ' + sentinelName + ' -->)[\\s\\S]*?(<!-- /' + sentinelName + ' -->)');
    if (!re.test(html)) return html;
    return html.replace(re, '$1\n    ' + newTagHtml + '\n    $2');
  }

  // ─── UTF-8 base64 (GitHub Contents API wants base64) ─────────
  function encodeBase64(str) {
    return btoa(unescape(encodeURIComponent(str)));
  }
  function decodeBase64(b64) {
    return decodeURIComponent(escape(atob(b64.replace(/\s/g, ''))));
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
      body: options.body ? JSON.stringify(options.body) : undefined
    });
  }

  // ─── Connection status banner ────────────────────────────────
  function setStatus(kind, msg) {
    var b = byId('conn-status');
    b.className = 'status-banner show ' + kind;
    b.textContent = msg;
  }

  // Same as setStatus, but appends real, code-generated links after the
  // text (e.g. cache-busting "verify now" links for just-published pages —
  // no user data ever goes into these URLs).
  function setStatusWithLinks(kind, msg, links) {
    var b = byId('conn-status');
    b.className = 'status-banner show ' + kind;
    clear(b);
    b.appendChild(document.createTextNode(msg));
    (links || []).forEach(function (link) {
      b.appendChild(document.createTextNode(' '));
      var a = el('a', 'status-link', link.label);
      a.href = link.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      b.appendChild(a);
    });
  }

  // ─── Connect / test token ────────────────────────────────────
  function testConnection() {
    var token = byId('pat-input').value.trim();
    if (!token) { setStatus('err', 'Veuillez coller un token.'); return; }
    state.token = token;
    setStatus('info', 'Vérification…');
    byId('connect-btn').disabled = true;

    gh('/repos/' + OWNER + '/' + REPO)
      .then(function (res) {
        if (res.status === 401) throw new Error('Token invalide (401).');
        if (res.status === 403) throw new Error('Accès refusé (403) — vérifiez la portée du token.');
        if (res.status === 404) throw new Error('Dépôt introuvable ou token sans accès à ce dépôt.');
        if (!res.ok) throw new Error('Erreur ' + res.status + '.');
        return res.json();
      })
      .then(function (repo) {
        if (!repo.permissions || repo.permissions.push !== true) {
          throw new Error('Token connecté mais sans droit d’écriture — activez « Contents: Read and write ».');
        }
        sessionStorage.setItem('gh_pat', token);
        return loadAllData();
      })
      .then(function () {
        state.connected = true;
        setStatus('ok', 'Connecté avec droits d’écriture sur ' + OWNER + '/' + REPO + ' — branche : ' + BRANCH + '.');
        byId('editor').classList.remove('locked');
        byId('publish-bar').hidden = false;
        byId('forget-btn').hidden = false;
        renderAll();
      })
      .catch(function (err) {
        state.connected = false;
        setStatus('err', err.message || 'Échec de la connexion.');
      })
      .then(function () { byId('connect-btn').disabled = false; });
  }

  function forgetToken() {
    sessionStorage.removeItem('gh_pat');
    state.token = '';
    state.connected = false;
    state.data = null;
    state.site = null;
    state.dirtySeo = {};
    state.dirtyTheme = false;
    byId('pat-input').value = '';
    byId('editor').classList.add('locked');
    byId('publish-bar').hidden = true;
    byId('forget-btn').hidden = true;
    setStatus('info', 'Token oublié.');
  }

  // ─── Load / parse portfolio.json + site.json ──────────────────
  function loadJsonFile(path) {
    return gh('/repos/' + OWNER + '/' + REPO + '/contents/' + path + '?ref=' + BRANCH)
      .then(function (res) {
        if (!res.ok) throw new Error('Impossible de charger ' + path + ' sur la branche "' + BRANCH + '" (' + res.status + ').');
        return res.json();
      })
      .then(function (file) {
        return { sha: file.sha, data: JSON.parse(decodeBase64(file.content)) };
      });
  }

  function loadAllData() {
    return Promise.all([loadJsonFile(FILE_PATH), loadJsonFile(SITE_FILE_PATH)])
      .then(function (results) {
        state.loadedShaPortfolio = results[0].sha;
        state.data = results[0].data;
        state.loadedShaSite = results[1].sha;
        state.site = results[1].data;
        state.dirtyPortfolio = false;
        state.dirtySite = false;
        state.dirtySeo = {};
        state.dirtyTheme = false;
        updateDirty();
      });
  }

  // ─── Dirty tracking ──────────────────────────────────────────
  function markDirty(which) {
    if (which === 'site') state.dirtySite = true;
    else state.dirtyPortfolio = true;
    updateDirty();
  }
  function updateDirty() {
    var note = byId('dirty-note');
    var btn = byId('publish-btn');
    var dirty = state.dirtyPortfolio || state.dirtySite || anySeoDirty() || state.dirtyTheme;
    if (dirty) {
      note.textContent = 'Modifications non publiées.';
      note.classList.add('dirty');
      btn.disabled = false;
    } else {
      note.textContent = 'Aucune modification en attente.';
      note.classList.remove('dirty');
      btn.disabled = true;
    }
  }

  // ─── Tabs ────────────────────────────────────────────────────
  function initTabs() {
    var btns = document.querySelectorAll('.tab-btn');
    btns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        var tab = btn.getAttribute('data-tab');
        btns.forEach(function (b) { b.classList.toggle('active', b === btn); });
        document.querySelectorAll('.tab-panel').forEach(function (p) {
          p.classList.toggle('active', p.getAttribute('data-tab-panel') === tab);
        });
      });
    });
  }

  // ─── Render entry lists ──────────────────────────────────────
  function renderAll() {
    if (!state.data) return;
    state.data.education = state.data.education || [];
    renderExperienceList();
    renderEducationList();
    renderSkillList('software');
    renderSkillList('languages');
    renderProjectList();

    if (state.site) {
      state.site.footerLinks = state.site.footerLinks || [];
      state.site.projectPages = state.site.projectPages || { research: {}, methodology: {} };
      state.site.seo = state.site.seo || {};
      state.site.theme = state.site.theme || clone(DEFAULT_THEME);
      renderProfileForm();
      renderContactForm();
      renderFooterLinksList();
      renderProjectPagesForm();
      renderSeoForm();
      renderThemeForm();
    }
    renderMediaCards();
  }

  function entryRow(summaryMain, summarySub, handlers) {
    var row = el('div', 'entry-row');
    var sum = el('div', 'entry-summary');
    sum.appendChild(el('strong', null, summaryMain));
    if (summarySub) sum.appendChild(el('span', null, summarySub));
    row.appendChild(sum);

    var actions = el('div', 'entry-actions');
    var up = el('button', 'admin-btn secondary small', '↑'); up.title = 'Monter';
    var down = el('button', 'admin-btn secondary small', '↓'); down.title = 'Descendre';
    var edit = el('button', 'admin-btn secondary small', 'Éditer');
    var del = el('button', 'admin-btn danger small', 'Supprimer');
    up.addEventListener('click', handlers.up);
    down.addEventListener('click', handlers.down);
    edit.addEventListener('click', handlers.edit);
    del.addEventListener('click', handlers.del);
    [up, down, edit, del].forEach(function (b) { actions.appendChild(b); });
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
    if (window.confirm('Supprimer « ' + label + '  » ?')) {
      arr.splice(index, 1);
      markDirty();
      return true;
    }
    return false;
  }

  // Same as move/removeAt, but for lists living in state.site (dirtySite).
  function moveSite(arr, index, delta) {
    var j = index + delta;
    if (j < 0 || j >= arr.length) return;
    var tmp = arr[index]; arr[index] = arr[j]; arr[j] = tmp;
    markDirty('site');
  }
  function removeAtSite(arr, index, label) {
    if (window.confirm('Supprimer « ' + label + '  » ?')) {
      arr.splice(index, 1);
      markDirty('site');
      return true;
    }
    return false;
  }

  function renderExperienceList() {
    var host = byId('list-experience');
    clear(host);
    var arr = state.data.experience;
    arr.forEach(function (entry, i) {
      var row = entryRow(entry.org || '(sans nom)', (entry.role && entry.role.en) + ' · ' + (entry.dateRange && entry.dateRange.en), {
        up: function () { move(arr, i, -1); renderExperienceList(); },
        down: function () { move(arr, i, 1); renderExperienceList(); },
        edit: function () { openExperienceForm(entry); },
        del: function () { if (removeAt(arr, i, entry.org)) renderExperienceList(); }
      });
      host.appendChild(row);
    });
  }

  function renderEducationList() {
    var host = byId('list-education');
    clear(host);
    var arr = state.data.education;
    arr.forEach(function (entry, i) {
      var sub = (entry.degree && entry.degree.en) + ' · ' + (entry.dateRange && entry.dateRange.en);
      var row = entryRow(entry.institution || '(sans nom)', sub, {
        up: function () { move(arr, i, -1); renderEducationList(); },
        down: function () { move(arr, i, 1); renderEducationList(); },
        edit: function () { openEducationForm(entry); },
        del: function () { if (removeAt(arr, i, entry.institution)) renderEducationList(); }
      });
      host.appendChild(row);
    });
  }

  function renderSkillList(kind) {
    var host = byId('list-skills-' + kind);
    clear(host);
    var arr = state.data.skills[kind];
    arr.forEach(function (entry, i) {
      var row = entryRow(entry.label && entry.label.en, null, {
        up: function () { move(arr, i, -1); renderSkillList(kind); },
        down: function () { move(arr, i, 1); renderSkillList(kind); },
        edit: function () { openSkillForm(kind, entry); },
        del: function () { if (removeAt(arr, i, entry.label && entry.label.en)) renderSkillList(kind); }
      });
      host.appendChild(row);
    });
  }

  function renderProjectList() {
    var host = byId('list-projects');
    clear(host);
    var arr = state.data.projects;
    arr.forEach(function (entry, i) {
      var row = entryRow(entry.title && entry.title.en, entry.categoryClass, {
        up: function () { move(arr, i, -1); renderProjectList(); },
        down: function () { move(arr, i, 1); renderProjectList(); },
        edit: function () { openProjectForm(entry); },
        del: function () { if (removeAt(arr, i, entry.title && entry.title.en)) renderProjectList(); }
      });
      host.appendChild(row);
    });
  }

  // ─── Site singleton forms (Profil / Contact) ──────────────────
  // No modal: these are one-of-a-kind fields, so inputs write straight into
  // state.site on every keystroke instead of waiting for a Save click.
  function bindLangGroupLive(group, target, key) {
    group.querySelectorAll('[data-lang]').forEach(function (inp) {
      inp.addEventListener('input', function () {
        target[key] = readLangGroup(group);
        markDirty('site');
      });
    });
  }
  function bindPlainFieldLive(field, target, key) {
    field._input.addEventListener('input', function () {
      target[key] = field._input.value;
      markDirty('site');
    });
  }

  function renderProfileForm() {
    var host = byId('profile-fields');
    clear(host);
    var p = state.site.profile;
    var title = buildLangGroup('Titre d’accroche', p.title, false);
    var desc = buildLangGroup('Paragraphe de présentation', p.description, true);
    var ctaPrimary = buildLangGroup('Bouton principal (ex. « Contact me »)', p.ctaPrimary, false);
    var ctaSecondary = buildLangGroup('Bouton secondaire (ex. « View projects »)', p.ctaSecondary, false);
    bindLangGroupLive(title, p, 'title');
    bindLangGroupLive(desc, p, 'description');
    bindLangGroupLive(ctaPrimary, p, 'ctaPrimary');
    bindLangGroupLive(ctaSecondary, p, 'ctaSecondary');
    [title, desc, ctaPrimary, ctaSecondary].forEach(function (g) { host.appendChild(g); });
  }

  function renderContactForm() {
    var host = byId('contact-fields');
    clear(host);
    var c = state.site.contact;

    var intro = buildLangGroup('Phrase d’intro', c.intro, false);
    bindLangGroupLive(intro, c, 'intro');
    host.appendChild(intro);

    var email = plainField('E-mail (non traduit)', c.email);
    bindPlainFieldLive(email, c, 'email');
    host.appendChild(email);
    var emailLabel = buildLangGroup('Libellé accessibilité (e-mail)', c.emailLabel, false);
    bindLangGroupLive(emailLabel, c, 'emailLabel');
    host.appendChild(emailLabel);

    var phoneDisplay = plainField('Téléphone affiché (non traduit)', c.phoneDisplay);
    bindPlainFieldLive(phoneDisplay, c, 'phoneDisplay');
    host.appendChild(phoneDisplay);
    var phoneHref = plainField('Téléphone pour le lien "tel:" (chiffres uniquement, non traduit)', c.phoneHref);
    bindPlainFieldLive(phoneHref, c, 'phoneHref');
    host.appendChild(phoneHref);
    var phoneLabel = buildLangGroup('Libellé accessibilité (téléphone)', c.phoneLabel, false);
    bindLangGroupLive(phoneLabel, c, 'phoneLabel');
    host.appendChild(phoneLabel);

    var linkedin = plainField('URL LinkedIn (non traduit)', c.linkedinUrl);
    bindPlainFieldLive(linkedin, c, 'linkedinUrl');
    host.appendChild(linkedin);
    var linkedinLabel = buildLangGroup('Libellé accessibilité (LinkedIn)', c.linkedinLabel, false);
    bindLangGroupLive(linkedinLabel, c, 'linkedinLabel');
    host.appendChild(linkedinLabel);
  }

  function renderProjectPagesForm() {
    var host = byId('project-pages-fields');
    clear(host);
    var r = state.site.projectPages.research = state.site.projectPages.research || {};
    var m = state.site.projectPages.methodology = state.site.projectPages.methodology || {};

    var researchTitle = el('h3', 'subsection-title', 'research.html');
    host.appendChild(researchTitle);
    [
      ['Titre', 'heading', r], ['Sous-titre', 'subheading', r],
      ['Texte du lien retour', 'backLinkText', r], ['Libellé de section', 'sectionLabel', r],
      ['Phrase d’intro', 'intro', r], ['Texte du panneau différé (PDF)', 'deferredText', r],
      ['Texte du bouton', 'loadButtonText', r], ['Texte du lien de téléchargement', 'downloadLinkText', r]
    ].forEach(function (row) {
      var field = plainField(row[0], row[2][row[1]]);
      bindPlainFieldLive(field, row[2], row[1]);
      host.appendChild(field);
    });

    var methodologyTitle = el('h3', 'subsection-title', 'methodology_en.html');
    host.appendChild(methodologyTitle);
    [
      ['Titre', 'heading', m], ['Sous-titre', 'subheading', m],
      ['Texte du lien retour', 'backLinkText', m],
      ['Texte du panneau différé (rapport)', 'reportDeferredText', m],
      ['Texte du bouton (rapport)', 'reportLoadButtonText', m],
      ['Texte du panneau différé (carte)', 'mapDeferredText', m],
      ['Texte du bouton (carte)', 'mapLoadButtonText', m],
      ['Texte du lien de téléchargement', 'downloadLinkText', m]
    ].forEach(function (row) {
      var field = plainField(row[0], row[2][row[1]]);
      bindPlainFieldLive(field, row[2], row[1]);
      host.appendChild(field);
    });
  }

  // Editing an SEO field dirties both the JSON (site.json, source of truth)
  // and that one page's HTML (where the tags actually need rewriting).
  function bindSeoFieldLive(field, pageKey, target, key) {
    field._input.addEventListener('input', function () {
      target[key] = field._input.value;
      state.dirtySeo[pageKey] = true;
      markDirty('site');
    });
  }

  function renderSeoForm() {
    var host = byId('seo-fields');
    clear(host);
    Object.keys(SEO_PAGES).forEach(function (pageKey) {
      var hasOgImage = SEO_PAGES[pageKey][1];
      var seo = state.site.seo[pageKey] = state.site.seo[pageKey] || {};

      host.appendChild(el('h3', 'subsection-title', SEO_PAGES[pageKey][0]));

      var rows = [
        ['Titre (<title>)', 'title'],
        ['Description', 'description'],
        ['Titre og: (aperçu réseaux sociaux)', 'ogTitle'],
        ['Description og:', 'ogDescription']
      ];
      if (hasOgImage) rows.push(['Image og: (URL complète)', 'ogImage']);

      rows.forEach(function (row) {
        var field = plainField(row[0], seo[row[1]]);
        bindSeoFieldLive(field, pageKey, seo, row[1]);
        host.appendChild(field);
      });
    });
  }

  // ─── Theme (colors + fonts) ────────────────────────────────────
  // Any edit here dirties site.json (source of truth) AND every page's
  // <style> sentinel (state.dirtyTheme) — same two-flag pattern as SEO.
  function markThemeDirty() {
    state.dirtyTheme = true;
    markDirty('site');
  }

  function renderThemeForm() {
    var host = byId('theme-fields');
    if (!host) return;
    clear(host);
    var theme = state.site.theme;

    THEME_COLORS.forEach(function (def) {
      var group = el('div', 'field-group theme-color-row');
      group.appendChild(el('label', 'field-label', def.label));
      var input = document.createElement('input');
      input.type = 'color';
      input.value = theme[def.key] || DEFAULT_THEME[def.key];
      input.addEventListener('input', function () {
        theme[def.key] = input.value;
        markThemeDirty();
      });
      group.appendChild(input);
      host.appendChild(group);
    });

    [['fontBody', 'Police du texte', THEME_FONTS.body], ['fontHeading', 'Police des titres', THEME_FONTS.heading]]
      .forEach(function (row) {
        var key = row[0], label = row[1], options = row[2];
        var group = el('div', 'field-group');
        group.appendChild(el('label', 'field-label', label));
        var select = document.createElement('select');
        options.forEach(function (opt) {
          var o = el('option', null, opt.value);
          o.value = opt.value;
          if ((theme[key] || DEFAULT_THEME[key]) === opt.value) o.selected = true;
          select.appendChild(o);
        });
        select.addEventListener('change', function () {
          theme[key] = select.value;
          markThemeDirty();
        });
        group.appendChild(select);
        host.appendChild(group);
      });

    var resetBtn = el('button', 'admin-btn secondary', 'Réinitialiser aux valeurs par défaut');
    resetBtn.type = 'button';
    resetBtn.addEventListener('click', function () {
      state.site.theme = clone(DEFAULT_THEME);
      markThemeDirty();
      renderThemeForm();
    });
    host.appendChild(resetBtn);
  }

  // Builds the exact string written between the <!-- THEME:vars --> sentinels
  // in every page's <head>. Font values are looked up in the closed
  // THEME_FONTS list (never taken as raw user text), so the output is always
  // one of the pre-loaded, known-safe font stacks.
  function fontStack(kind, value) {
    var options = THEME_FONTS[kind];
    for (var i = 0; i < options.length; i++) {
      if (options[i].value === value) return options[i].stack;
    }
    return options[0].stack;
  }
  function buildThemeCss(theme) {
    var t = theme || {};
    var vars = [];
    THEME_COLORS.forEach(function (def) {
      vars.push('--' + (def.key === 'bgAlt' ? 'bg-alt' : def.key) + ':' + (t[def.key] || DEFAULT_THEME[def.key]) + ';');
    });
    vars.push('--font-body:' + fontStack('body', t.fontBody || DEFAULT_THEME.fontBody) + ';');
    vars.push('--font-heading:' + fontStack('heading', t.fontHeading || DEFAULT_THEME.fontHeading) + ';');
    return ':root{' + vars.join('') + '}';
  }

  function renderFooterLinksList() {
    var host = byId('list-footer-links');
    clear(host);
    var arr = state.site.footerLinks;
    arr.forEach(function (entry, i) {
      var row = entryRow(entry.label && entry.label.en, entry.type + ' · ' + entry.href, {
        up: function () { moveSite(arr, i, -1); renderFooterLinksList(); },
        down: function () { moveSite(arr, i, 1); renderFooterLinksList(); },
        edit: function () { openFooterLinkForm(entry); },
        del: function () { if (removeAtSite(arr, i, entry.label && entry.label.en)) renderFooterLinksList(); }
      });
      host.appendChild(row);
    });
  }

  function openFooterLinkForm(existing) {
    var isNew = !existing;
    var l = existing || { id: uuid(), type: 'internal', href: '', label: emptyLang() };
    openModal(isNew ? 'Nouveau lien de pied de page' : 'Modifier le lien', function (form) {
      var typeGroup = el('div', 'field-group');
      typeGroup.appendChild(el('label', 'field-label', 'Type de lien'));
      var radioRow = el('div', 'radio-row');
      [
        ['internal', 'Interne (page du site)'],
        ['external', 'Externe (nouvel onglet)'],
        ['download', 'Téléchargement (PDF…)']
      ].forEach(function (o) {
        var lab = el('label');
        var r = document.createElement('input'); r.type = 'radio'; r.name = 'footerlinktype'; r.value = o[0];
        if (l.type === o[0]) r.checked = true;
        lab.appendChild(r); lab.appendChild(document.createTextNode(' ' + o[1]));
        radioRow.appendChild(lab);
      });
      typeGroup.appendChild(radioRow);
      form.appendChild(typeGroup);

      form._href = plainField('URL / fichier', l.href, { placeholder: 'research.html, https://… ou fichier.pdf' });
      form.appendChild(form._href);
      form._label = buildLangGroup('Texte affiché', l.label, false);
      form.appendChild(form._label);
    }, function (form) {
      var checked = form.querySelector('input[name="footerlinktype"]:checked');
      l.type = checked ? checked.value : 'internal';
      l.href = l.type === 'external' ? normalizeExternalHref(form._href._input.value) : form._href._input.value;
      l.label = readLangGroup(form._label);
      if (isNew) state.site.footerLinks.push(l);
      markDirty('site'); renderFooterLinksList();
    });
  }

  // ─── Translation providers ─────────────────────────────────────

  // Gemini: better quality (instructed to preserve proper nouns/technical
  // terms), needs a free API key. May fail from the browser (Google's docs
  // warn against client-side keys and don't confirm CORS support) — callers
  // must fall back to callMyMemoryTranslate on any rejection.
  function callGeminiTranslate(sourceLang, sourceText, targetLangs) {
    if (!state.geminiKey) return Promise.reject(new Error('Pas de clé Gemini configurée.'));
    var schema = { type: 'object', properties: {}, required: [] };
    targetLangs.forEach(function (code) {
      schema.properties[code] = { type: 'string' };
      schema.required.push(code);
    });
    var targetNames = targetLangs.map(function (c) { return LANG_NAMES[c]; }).join(', ');
    var prompt = 'You are a precise translator for a personal portfolio/CV website (English, French, ' +
      'Norwegian Bokmål, Swedish). Preserve proper nouns, brand/product names, and technical ' +
      'acronyms exactly as given (e.g. SUMO, ArcGIS, VBA, PowerQuery, Kotlin, Jetpack Compose, ' +
      'Media3, NewPipeExtractor, ESTP, LRCLIB, TOEIC). Match a professional CV/resume tone.\n\n' +
      'Translate the following ' + LANG_NAMES[sourceLang] + ' text into ' + targetNames + '. Text:\n\n' + sourceText;

    return fetch(GEMINI_API, {
      method: 'POST',
      headers: { 'x-goog-api-key': state.geminiKey, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: GEMINI_MODEL,
        input: prompt,
        response_format: { type: 'text', mime_type: 'application/json', schema: schema }
      })
    }).then(function (res) {
      if (res.status === 401 || res.status === 403) throw new Error('Clé Gemini invalide.');
      if (res.status === 429) throw new Error('Limite Gemini atteinte.');
      if (!res.ok) throw new Error('Erreur Gemini (' + res.status + ').');
      return res.json();
    }).then(function (data) {
      if (!data || !data.output_text) throw new Error('Réponse Gemini inattendue.');
      return JSON.parse(data.output_text);
    });
  }

  // MyMemory: no key, no signup, works directly from the browser. Only
  // translates one language pair per request, so fire one per target and
  // combine. Lower/variable quality, no way to instruct it to preserve
  // proper nouns or technical terms — always available as a free fallback.
  function callMyMemoryTranslate(sourceLang, sourceText, targetLangs) {
    return Promise.all(targetLangs.map(function (code) {
      var url = MYMEMORY_API + '?q=' + encodeURIComponent(sourceText) + '&langpair=' + sourceLang + '|' + code;
      return fetch(url).then(function (res) {
        if (!res.ok) throw new Error('MyMemory erreur (' + res.status + ').');
        return res.json();
      }).then(function (data) {
        var text = data && data.responseData && data.responseData.translatedText;
        if (!text) throw new Error('MyMemory : réponse vide.');
        return [code, text];
      });
    })).then(function (pairs) {
      var out = {};
      pairs.forEach(function (p) { out[p[0]] = p[1]; });
      return out;
    });
  }

  // Try Gemini first if a key is set; fall back to MyMemory on any failure
  // (missing/invalid key, quota, or a CORS rejection from the browser).
  function translateViaBestAvailable(sourceLang, sourceText, targetLangs) {
    if (state.geminiKey) {
      return callGeminiTranslate(sourceLang, sourceText, targetLangs)
        .then(function (result) { return { result: result, provider: 'Gemini' }; })
        .catch(function () {
          return callMyMemoryTranslate(sourceLang, sourceText, targetLangs)
            .then(function (result) { return { result: result, provider: 'MyMemory (secours, Gemini indisponible)' }; });
        });
    }
    return callMyMemoryTranslate(sourceLang, sourceText, targetLangs)
      .then(function (result) { return { result: result, provider: 'MyMemory' }; });
  }

  function translateGroup(group) {
    var btn = group._translateBtn;
    var status = group._translateStatus;
    var inputs = {};
    group.querySelectorAll('[data-lang]').forEach(function (inp) {
      inputs[inp.getAttribute('data-lang')] = inp;
    });

    var sourceCode = null;
    for (var i = 0; i < LANGS.length; i++) {
      var code = LANGS[i][0];
      if (inputs[code].value.trim()) { sourceCode = code; break; }
    }
    if (!sourceCode) {
      status.textContent = 'Remplissez au moins une langue avant de traduire.';
      return;
    }
    var targets = LANGS.map(function (l) { return l[0]; }).filter(function (code) {
      return code !== sourceCode && !inputs[code].value.trim();
    });
    if (!targets.length) {
      status.textContent = 'Les autres langues sont déjà remplies.';
      return;
    }

    btn.disabled = true;
    status.textContent = 'Traduction en cours…';
    translateViaBestAvailable(sourceCode, inputs[sourceCode].value, targets)
      .then(function (out) {
        targets.forEach(function (code) {
          if (out.result[code] && !inputs[code].value.trim()) inputs[code].value = out.result[code];
        });
        status.textContent = 'Traduit via ' + out.provider + ' depuis ' + LANG_NAMES[sourceCode] + '.';
      })
      .catch(function (err) { status.textContent = (err && err.message) || 'Échec de la traduction (tous les services ont échoué).'; })
      .then(function () { btn.disabled = false; });
  }

  // ─── Reusable 4-language field group ─────────────────────────
  // multiline: true → textareas. Returns wrapper; read with readLangGroup.
  function buildLangGroup(labelText, values, multiline) {
    values = values || emptyLang();
    var group = el('div', 'field-group');
    var head = el('div', 'lang-group-head');
    head.appendChild(el('label', 'field-label', labelText));
    var translateBtn = el('button', 'admin-btn secondary small', 'Traduire');
    translateBtn.type = 'button';
    translateBtn.title = 'Remplit les langues vides à partir de la première langue déjà remplie.';
    head.appendChild(translateBtn);
    group.appendChild(head);
    var grid = el('div', 'lang-grid');
    LANGS.forEach(function (l) {
      var code = l[0];
      var cell = el('div', 'lang-cell');
      cell.appendChild(el('label', null, l[1]));
      var input = document.createElement(multiline ? 'textarea' : 'input');
      if (!multiline) input.type = 'text';
      input.value = values[code] || '';
      input.setAttribute('data-lang', code);
      cell.appendChild(input);
      grid.appendChild(cell);
    });
    group.appendChild(grid);
    var status = el('div', 'translate-status');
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

  function plainField(labelText, value, attrs) {
    var group = el('div', 'field-group');
    group.appendChild(el('label', 'field-label', labelText));
    var input = el('input', 'plain');
    input.type = 'text';
    input.value = value || '';
    if (attrs) Object.keys(attrs).forEach(function (k) { input.setAttribute(k, attrs[k]); });
    group.appendChild(input);
    group._input = input;
    return group;
  }

  // ─── Modal plumbing ──────────────────────────────────────────
  var currentSave = null;
  function openModal(title, buildForm, onSave) {
    byId('modal-title').textContent = title;
    var form = byId('modal-form');
    clear(form);
    buildForm(form);
    currentSave = onSave;
    byId('modal-overlay').classList.add('show');
  }
  function closeModal() {
    byId('modal-overlay').classList.remove('show');
    currentSave = null;
  }

  // ─── Experience form ─────────────────────────────────────────
  function openExperienceForm(existing) {
    var isNew = !existing;
    var e = existing || { id: uuid(), dateRange: emptyLang(), org: '', role: emptyLang(), description: emptyLang() };
    openModal(isNew ? 'Nouvelle expérience' : 'Modifier l’expérience', function (form) {
      var org = plainField('Organisation (non traduit)', e.org);
      var date = buildLangGroup('Période', e.dateRange, false);
      var role = buildLangGroup('Poste', e.role, false);
      var desc = buildLangGroup('Description', e.description, true);
      form._org = org; form._date = date; form._role = role; form._desc = desc;
      [org, date, role, desc].forEach(function (g) { form.appendChild(g); });
    }, function (form) {
      e.org = form._org._input.value;
      e.dateRange = readLangGroup(form._date);
      e.role = readLangGroup(form._role);
      e.description = readLangGroup(form._desc);
      if (isNew) state.data.experience.push(e);
      markDirty(); renderExperienceList();
    });
  }

  // ─── Education form ──────────────────────────────────────────
  function openEducationForm(existing) {
    var isNew = !existing;
    var e = existing || { id: uuid(), institution: '', country: emptyLang(), dateRange: emptyLang(), degree: emptyLang() };
    openModal(isNew ? 'Nouvelle formation' : 'Modifier la formation', function (form) {
      var institution = plainField('Établissement (non traduit)', e.institution);
      var country = buildLangGroup('Pays', e.country, false);
      var date = buildLangGroup('Période', e.dateRange, false);
      var degree = buildLangGroup('Diplôme', e.degree, false);
      form._institution = institution; form._country = country; form._date = date; form._degree = degree;
      [institution, country, date, degree].forEach(function (g) { form.appendChild(g); });
    }, function (form) {
      e.institution = form._institution._input.value;
      e.country = readLangGroup(form._country);
      e.dateRange = readLangGroup(form._date);
      e.degree = readLangGroup(form._degree);
      if (isNew) state.data.education.push(e);
      markDirty(); renderEducationList();
    });
  }

  // ─── Skill form ──────────────────────────────────────────────
  function openSkillForm(kind, existing) {
    var isNew = !existing;
    var s = existing || { id: uuid(), label: emptyLang() };
    var noun = kind === 'software' ? 'logiciel' : 'langue';
    openModal(isNew ? 'Nouveau ' + noun : 'Modifier le ' + noun, function (form) {
      var label = buildLangGroup('Libellé', s.label, false);
      form._label = label;
      form.appendChild(label);
    }, function (form) {
      s.label = readLangGroup(form._label);
      if (isNew) state.data.skills[kind].push(s);
      markDirty(); renderSkillList(kind);
    });
  }

  // ─── Project form ────────────────────────────────────────────
  function buildPillRow(host, values) {
    var row = el('div', 'pill-row');
    var head = el('div', 'pill-row-head');
    head.appendChild(el('span', null, 'Tech pill'));
    var rm = el('button', 'admin-btn danger small', 'Retirer');
    rm.type = 'button';
    rm.addEventListener('click', function () { host.removeChild(row); });
    head.appendChild(rm);
    row.appendChild(head);
    row.appendChild(buildLangGroup('', values, false));
    host.appendChild(row);
  }

  function openProjectForm(existing) {
    var isNew = !existing;
    var p = existing || {
      id: uuid(), categoryClass: 'energy', categoryLabel: emptyLang(),
      gradient: ['#2563eb', '#38bdf8'], title: emptyLang(), description: emptyLang(),
      techPills: [], link: { type: 'internal', href: '', linkText: emptyLang() }
    };
    openModal(isNew ? 'Nouveau projet' : 'Modifier le projet', function (form) {
      // Category select
      var catGroup = el('div', 'field-group');
      catGroup.appendChild(el('label', 'field-label', 'Catégorie'));
      var sel = document.createElement('select');
      [['energy', 'energy'], ['mobility', 'mobility'], ['dev', 'dev']].forEach(function (o) {
        var opt = el('option', null, o[1]); opt.value = o[0];
        if (p.categoryClass === o[0]) opt.selected = true;
        sel.appendChild(opt);
      });
      catGroup.appendChild(sel);
      form._cat = sel;
      form.appendChild(catGroup);

      form._catLabel = buildLangGroup('Libellé de catégorie', p.categoryLabel, false);
      form.appendChild(form._catLabel);

      // Gradient (2 colors)
      var gradGroup = el('div', 'field-group inline-fields');
      var g = p.gradient || ['#2563eb', '#38bdf8'];
      [0, 1].forEach(function (idx) {
        var cf = el('div', 'field-group color-field');
        cf.appendChild(el('label', 'field-label', 'Dégradé ' + (idx + 1)));
        var ci = document.createElement('input'); ci.type = 'color'; ci.value = g[idx] || '#000000';
        cf.appendChild(ci); gradGroup.appendChild(cf);
        if (idx === 0) form._grad0 = ci; else form._grad1 = ci;
      });
      form.appendChild(gradGroup);

      form._title = buildLangGroup('Titre', p.title, false);
      form.appendChild(form._title);
      form._desc = buildLangGroup('Description', p.description, true);
      form.appendChild(form._desc);

      // Tech pills
      var pillsWrap = el('div', 'field-group');
      pillsWrap.appendChild(el('label', 'field-label', 'Tech pills'));
      var pillHost = el('div');
      (p.techPills || []).forEach(function (pill) { buildPillRow(pillHost, pill); });
      pillsWrap.appendChild(pillHost);
      var addPill = el('button', 'admin-btn secondary small', '+ Ajouter une pill');
      addPill.type = 'button';
      addPill.addEventListener('click', function () { buildPillRow(pillHost, emptyLang()); });
      pillsWrap.appendChild(addPill);
      form._pillHost = pillHost;
      form.appendChild(pillsWrap);

      // Link type
      var linkTypeGroup = el('div', 'field-group');
      linkTypeGroup.appendChild(el('label', 'field-label', 'Type de lien'));
      var radioRow = el('div', 'radio-row');
      [['internal', 'Interne (page du site)'], ['external', 'Externe (nouvel onglet)']].forEach(function (o) {
        var lab = el('label');
        var r = document.createElement('input'); r.type = 'radio'; r.name = 'linktype'; r.value = o[0];
        if ((p.link && p.link.type) === o[0]) r.checked = true;
        lab.appendChild(r); lab.appendChild(document.createTextNode(' ' + o[1]));
        radioRow.appendChild(lab);
      });
      linkTypeGroup.appendChild(radioRow);
      form.appendChild(linkTypeGroup);

      form._href = plainField('URL / page du lien', p.link && p.link.href, { placeholder: 'research.html ou https://…' });
      form.appendChild(form._href);
      form._linkText = buildLangGroup('Texte du lien (sans la flèche)', p.link && p.link.linkText, false);
      form.appendChild(form._linkText);
    }, function (form) {
      p.categoryClass = form._cat.value;
      p.categoryLabel = readLangGroup(form._catLabel);
      p.gradient = [form._grad0.value, form._grad1.value];
      p.title = readLangGroup(form._title);
      p.description = readLangGroup(form._desc);
      p.techPills = [];
      form._pillHost.querySelectorAll('.pill-row').forEach(function (row) {
        p.techPills.push(readLangGroup(row));
      });
      var checked = form.querySelector('input[name="linktype"]:checked');
      var linkType = checked ? checked.value : 'internal';
      p.link = {
        type: linkType,
        href: linkType === 'external' ? normalizeExternalHref(form._href._input.value) : form._href._input.value,
        linkText: readLangGroup(form._linkText)
      };
      if (isNew) state.data.projects.push(p);
      markDirty(); renderProjectList();
    });
  }

  // ─── Media upload (replace-in-place) ─────────────────────────
  // Each media keeps a fixed filename, so uploading overwrites the existing
  // file and every reference to it keeps working. Uploads commit immediately
  // (their own GET-sha → PUT), separate from the staged JSON publish flow.
  function setCardStatus(node, kind, msg, link) {
    node.className = 'media-status ' + kind;
    clear(node);
    node.appendChild(document.createTextNode(msg));
    if (link) {
      node.appendChild(document.createTextNode(' '));
      var a = el('a', 'status-link', link.label);
      a.href = link.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      node.appendChild(a);
    }
  }

  function renderMediaCards() {
    var host = byId('media-cards');
    if (!host) return;
    clear(host);
    MEDIA.forEach(function (def) {
      var card = el('div', 'media-card');
      card.appendChild(el('h3', 'subsection-title', def.label + ' — ' + def.path));

      // Current file preview: images show a thumbnail (cache-busted at render
      // time), PDFs show an open link.
      var preview = el('div', 'media-preview');
      if (def.kind === 'image') {
        var img = el('img');
        img.src = PAGES_BASE + def.path + '?t=' + Date.now();
        img.alt = 'Aperçu de ' + def.path;
        preview.appendChild(img);
      } else {
        var link = el('a', 'status-link', 'Ouvrir le PDF actuel →');
        link.href = PAGES_BASE + def.path + '?t=' + Date.now();
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        preview.appendChild(link);
      }
      card.appendChild(preview);

      var fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = def.accept;
      card.appendChild(fileInput);

      var uploadBtn = el('button', 'admin-btn', 'Remplacer');
      uploadBtn.type = 'button';
      card.appendChild(uploadBtn);

      var status = el('div', 'media-status');
      card.appendChild(status);

      // Instant local preview of the chosen file (before any upload).
      fileInput.addEventListener('change', function () {
        var f = fileInput.files && fileInput.files[0];
        if (f && def.kind === 'image') {
          preview.querySelector('img').src = URL.createObjectURL(f);
        }
        setCardStatus(status, '', '');
      });

      uploadBtn.addEventListener('click', function () {
        var f = fileInput.files && fileInput.files[0];
        if (!f) { setCardStatus(status, 'err', 'Choisissez d’abord un fichier.'); return; }
        uploadMedia(def, f, uploadBtn, status, preview);
      });

      host.appendChild(card);
    });
  }

  function uploadMedia(def, file, btn, status, preview) {
    if (file.size > MEDIA_MAX_BYTES) {
      setCardStatus(status, 'err', 'Fichier trop lourd (' + (file.size / 1048576).toFixed(1) +
        ' Mo). Maximum 5 Mo — optimisez le fichier avant l’envoi.');
      return;
    }
    if (file.type !== def.mime) {
      setCardStatus(status, 'err', def.kind === 'image'
        ? 'Merci de fournir une image JPEG (.jpg).'
        : 'Merci de fournir un fichier PDF.');
      return;
    }

    btn.disabled = true;
    setCardStatus(status, 'info', 'Lecture du fichier…');

    var reader = new FileReader();
    reader.onerror = function () {
      setCardStatus(status, 'err', 'Impossible de lire le fichier.');
      btn.disabled = false;
    };
    reader.onload = function () {
      // readAsDataURL yields "data:<mime>;base64,<payload>" — the API wants
      // just the base64 payload. (encodeBase64() is UTF-8-string only, unfit
      // for binary, so it is deliberately not reused here.)
      var base64 = String(reader.result).split(',')[1] || '';
      setCardStatus(status, 'info', 'Envoi en cours…');

      gh('/repos/' + OWNER + '/' + REPO + '/contents/' + def.path + '?ref=' + BRANCH)
        .then(function (res) {
          if (res.status === 404) return null;           // new file, no sha
          if (!res.ok) throw new Error('Lecture du fichier existant impossible (' + res.status + ').');
          return res.json();
        })
        .then(function (existing) {
          var body = { message: 'Upload ' + def.path + ' via admin UI', content: base64, branch: BRANCH };
          if (existing && existing.sha) body.sha = existing.sha;
          return gh('/repos/' + OWNER + '/' + REPO + '/contents/' + def.path, { method: 'PUT', body: body });
        })
        .then(function (res) {
          if (res.status === 409 || res.status === 422) {
            throw new Error('Conflit passager (le fichier a changé). Réessayez.');
          }
          if (!res.ok) throw new Error('Échec de l’envoi (' + res.status + ').');
          return res.json();
        })
        .then(function () {
          if (def.kind === 'image' && preview) {
            preview.querySelector('img').src = PAGES_BASE + def.path + '?t=' + Date.now();
          }
          setCardStatus(status, 'ok',
            'Envoyé sur ' + BRANCH + '. L’ancien fichier peut rester en cache ~10 min.',
            BRANCH === 'dev' ? { label: 'Vérifier ' + def.path + ' →', url: PAGES_BASE + def.path + '?verif=' + Date.now() } : null);
        })
        .catch(function (err) {
          setCardStatus(status, 'err', (err && err.message) || 'Erreur lors de l’envoi.');
        })
        .then(function () { btn.disabled = false; });
    };
    reader.readAsDataURL(file);
  }

  // ─── Publish ─────────────────────────────────────────────────
  // Publishes each dirty file independently (re-fetch sha, PUT). Both run
  // concurrently; a conflict/failure on one does not roll back the other,
  // which keeps its own dirty flag cleared once its own PUT succeeds.
  function publishOne(path, dirtyKey, shaKey, data, message) {
    return gh('/repos/' + OWNER + '/' + REPO + '/contents/' + path + '?ref=' + BRANCH)
      .then(function (res) {
        if (!res.ok) throw new Error('Lecture du sha impossible pour ' + path + ' (' + res.status + ').');
        return res.json();
      })
      .then(function (file) {
        if (file.sha !== state[shaKey]) throw { conflict: true, path: path };
        var content = encodeBase64(JSON.stringify(data, null, 2) + '\n');
        return gh('/repos/' + OWNER + '/' + REPO + '/contents/' + path, {
          method: 'PUT',
          body: { message: message, content: content, sha: file.sha, branch: BRANCH }
        });
      })
      .then(function (res) {
        if (res.status === 409 || res.status === 422) throw { conflict: true, path: path };
        if (!res.ok) throw new Error('Échec de la publication de ' + path + ' (' + res.status + ').');
        return res.json();
      })
      .then(function (result) {
        state[shaKey] = result.content.sha;
        state[dirtyKey] = false;
      });
  }

  // Rewrites one page's SEO sentinel blocks from state.site.seo[pageKey] and
  // republishes that HTML file. Independent sha/conflict check, same as
  // publishOne, but operating on HTML text instead of a JSON blob.
  function publishSeoForPage(pageKey, path, hasOgImage, seo) {
    seo = seo || {};
    return gh('/repos/' + OWNER + '/' + REPO + '/contents/' + path + '?ref=' + BRANCH)
      .then(function (res) {
        if (!res.ok) throw new Error('Lecture de ' + path + ' impossible (' + res.status + ').');
        return res.json();
      })
      .then(function (file) {
        var html = decodeBase64(file.content);
        html = replaceSentinel(html, 'SEO:title', '<title>' + escapeHtml(seo.title) + '</title>');
        html = replaceSentinel(html, 'SEO:description', '<meta name="description" content="' + escapeHtml(seo.description) + '">');
        html = replaceSentinel(html, 'SEO:og-title', '<meta property="og:title" content="' + escapeHtml(seo.ogTitle) + '">');
        html = replaceSentinel(html, 'SEO:og-description', '<meta property="og:description" content="' + escapeHtml(seo.ogDescription) + '">');
        if (hasOgImage) {
          html = replaceSentinel(html, 'SEO:og-image', '<meta property="og:image" content="' + escapeHtml(seo.ogImage) + '">');
        }
        var content = encodeBase64(html);
        return gh('/repos/' + OWNER + '/' + REPO + '/contents/' + path, {
          method: 'PUT',
          body: { message: 'Update SEO tags via admin UI', content: content, sha: file.sha, branch: BRANCH }
        });
      })
      .then(function (res) {
        if (res.status === 409 || res.status === 422) throw { conflict: true, freshConflict: true, path: path };
        if (!res.ok) throw new Error('Échec de la publication de ' + path + ' (' + res.status + ').');
        return res.json();
      })
      .then(function () {
        state.dirtySeo[pageKey] = false;
      });
  }

  function anySeoDirty() {
    return Object.keys(state.dirtySeo).some(function (k) { return state.dirtySeo[k]; });
  }

  // Rewrites the <!-- THEME:vars --> sentinel of one page. Like SEO, this is
  // always re-read right before being rewritten, so a conflict here is a
  // brief race, not a stale local copy. Does NOT touch state.dirtyTheme
  // itself — the caller only clears it once every page has succeeded (the
  // theme applies site-wide, not per-page like SEO).
  function publishThemeForPage(path, cssBlock) {
    return gh('/repos/' + OWNER + '/' + REPO + '/contents/' + path + '?ref=' + BRANCH)
      .then(function (res) {
        if (!res.ok) throw new Error('Lecture de ' + path + ' impossible (' + res.status + ').');
        return res.json();
      })
      .then(function (file) {
        var html = decodeBase64(file.content);
        html = replaceSentinel(html, 'THEME:vars', '<style>' + cssBlock + '</style>');
        var content = encodeBase64(html);
        return gh('/repos/' + OWNER + '/' + REPO + '/contents/' + path, {
          method: 'PUT',
          body: { message: 'Update theme via admin UI', content: content, sha: file.sha, branch: BRANCH }
        });
      })
      .then(function (res) {
        if (res.status === 409 || res.status === 422) throw { conflict: true, freshConflict: true, path: path };
        if (!res.ok) throw new Error('Échec de la publication de ' + path + ' (' + res.status + ').');
        return res.json();
      });
  }

  // Runs each thunk (zero-arg function returning a promise) one at a time,
  // never starting the next until the previous has settled. Necessary
  // because every write here is a commit on the same `dev` branch via the
  // GitHub Contents API: each PUT is based on the branch's current HEAD, so
  // two commits started concurrently race to advance that HEAD and the
  // loser gets a 409/422 even though its own file's sha was perfectly
  // fresh. Running strictly sequentially means each write only starts once
  // the branch has already moved past the previous one — no race possible.
  // Failures are captured (not thrown) so one bad write doesn't stop the
  // independent ones after it.
  function runSequential(thunks) {
    var results = [];
    return thunks.reduce(function (chain, thunk) {
      return chain.then(function () {
        return thunk().then(
          function (value) { results.push({ ok: true, value: value }); },
          function (error) { results.push({ ok: false, error: error }); }
        );
      });
    }, Promise.resolve()).then(function () { return results; });
  }

  function publish() {
    if (!state.dirtyPortfolio && !state.dirtySite && !anySeoDirty() && !state.dirtyTheme) return;
    var btn = byId('publish-btn');
    btn.disabled = true;
    setStatus('info', 'Publication…');

    // Freeze what's being published right now — state.data/state.site keep
    // mutating from live keystrokes while these requests are in flight, so
    // every task must read from an immutable copy taken at click time, not
    // from the live objects (otherwise different files in the same publish
    // can end up with different values for the same field).
    var dataSnapshot = clone(state.data);
    var siteSnapshot = clone(state.site);
    var seoPagesTouched = Object.keys(state.dirtySeo).filter(function (k) { return state.dirtySeo[k]; });
    var themeTouched = state.dirtyTheme;

    // Thunks, not started promises — nothing fires until runSequential
    // pulls each one off in turn.
    var thunks = [];
    if (state.dirtyPortfolio) {
      thunks.push(function () {
        return publishOne(FILE_PATH, 'dirtyPortfolio', 'loadedShaPortfolio', dataSnapshot, 'Update portfolio content via admin UI');
      });
    }
    if (state.dirtySite) {
      thunks.push(function () {
        return publishOne(SITE_FILE_PATH, 'dirtySite', 'loadedShaSite', siteSnapshot, 'Update site content via admin UI');
      });
    }
    seoPagesTouched.forEach(function (pageKey) {
      var page = SEO_PAGES[pageKey];
      thunks.push(function () {
        return publishSeoForPage(pageKey, page[0], page[1], siteSnapshot.seo[pageKey]);
      });
    });
    if (themeTouched) {
      var cssBlock = buildThemeCss(siteSnapshot.theme);
      // Theme applies to every page at once (not per-page like SEO), so only
      // clear dirtyTheme once ALL six pages have actually succeeded — a
      // partial failure leaves it true and a retry safely republishes all six.
      // These six sub-writes also go through runSequential, for the same
      // same-branch-HEAD reason as the outer list.
      var themeThunks = Object.keys(SEO_PAGES).map(function (pageKey) {
        return function () { return publishThemeForPage(SEO_PAGES[pageKey][0], cssBlock); };
      });
      thunks.push(function () {
        return runSequential(themeThunks).then(function (themeResults) {
          var failed = themeResults.filter(function (r) { return !r.ok; });
          if (failed.length) return Promise.reject(failed[0].error);
          state.dirtyTheme = false;
        });
      });
    }

    // Every HTML page touched by this publish (SEO and/or theme) gets a
    // cache-busting verify link — dedupe since a page can be in both sets.
    var touchedPaths = seoPagesTouched.map(function (k) { return SEO_PAGES[k][0]; });
    if (themeTouched) {
      Object.keys(SEO_PAGES).forEach(function (k) {
        if (touchedPaths.indexOf(SEO_PAGES[k][0]) === -1) touchedPaths.push(SEO_PAGES[k][0]);
      });
    }

    runSequential(thunks)
      .then(function (results) {
        var failed = results.filter(function (r) { return !r.ok; });
        if (!failed.length) {
          var msg = 'Publié sur ' + BRANCH + ' — le site se met à jour sous peu.';
          if (!touchedPaths.length) {
            setStatus('ok', msg);
            return;
          }
          msg += ' Les pages HTML modifiées (SEO/thème) sont mises en cache jusqu’à 10 min par ' +
            'votre navigateur : un simple rechargement peut encore montrer l’ancienne version.';
          // GitHub Pages only ever serves the BRANCH it's configured for (dev,
          // normally) — a link built for an overridden ?branch=xxx wouldn't
          // actually show that branch's content, so only offer it when BRANCH
          // is the real live one.
          if (BRANCH === 'dev') {
            var links = touchedPaths.map(function (path) {
              return { label: 'Vérifier ' + path + ' →', url: PAGES_BASE + path + '?verif=' + Date.now() };
            });
            setStatusWithLinks('ok', msg, links);
          } else {
            setStatus('ok', msg);
          }
          return;
        }
        var err = failed[0].error;
        if (err && err.conflict && err.freshConflict) {
          // This file is always re-read right before being rewritten, so a
          // conflict here is a brief race (e.g. a double click), not a stale
          // local copy — no need to reload/export anything. dirtySeo[pageKey]
          // is still true, so the publish button stays enabled for a retry.
          setStatus('err', 'Conflit passager en republiant ' + err.path +
            ' — vos autres modifications ont bien été publiées. Cliquez à nouveau sur ' +
            '« Publier les modifications » pour republier cette page.');
        } else if (err && err.conflict) {
          setStatus('err', 'Conflit : ' + err.path + ' a changé sur GitHub.');
          byId('conflict-overlay').classList.add('show');
        } else {
          setStatus('err', (err && err.message) || 'Erreur de publication.');
        }
      })
      .then(function () { updateDirty(); btn.disabled = !(state.dirtyPortfolio || state.dirtySite || anySeoDirty() || state.dirtyTheme); });
  }

  // ─── Conflict actions ────────────────────────────────────────
  function exportLocal() {
    var blob = new Blob([JSON.stringify({ portfolio: state.data, site: state.site }, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = 'portfolio-local-edits.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
  function reloadRemote() {
    byId('conflict-overlay').classList.remove('show');
    setStatus('info', 'Rechargement de la version distante…');
    loadAllData().then(function () {
      renderAll();
      setStatus('ok', 'Version distante rechargée. Vos modifications locales ont été abandonnées.');
    }).catch(function (err) { setStatus('err', err.message); });
  }

  // ─── Init ────────────────────────────────────────────────────
  function init() {
    initTabs();
    byId('connect-btn').addEventListener('click', testConnection);
    byId('forget-btn').addEventListener('click', forgetToken);
    byId('publish-btn').addEventListener('click', publish);

    byId('modal-save').addEventListener('click', function () {
      if (currentSave) currentSave(byId('modal-form'));
      closeModal();
    });
    byId('modal-cancel').addEventListener('click', closeModal);

    document.querySelectorAll('[data-add]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var target = btn.getAttribute('data-add');
        if (target === 'experience') openExperienceForm(null);
        else if (target === 'education') openEducationForm(null);
        else if (target === 'skills-software') openSkillForm('software', null);
        else if (target === 'skills-languages') openSkillForm('languages', null);
        else if (target === 'projects') openProjectForm(null);
        else if (target === 'footer-links') openFooterLinkForm(null);
      });
    });

    byId('conflict-export').addEventListener('click', exportLocal);
    byId('conflict-reload').addEventListener('click', reloadRemote);
    byId('conflict-close').addEventListener('click', function () {
      byId('conflict-overlay').classList.remove('show');
    });

    // Restore token from this session (survives reload, not tab close).
    var saved = sessionStorage.getItem('gh_pat');
    if (saved) {
      byId('pat-input').value = saved;
      setStatus('info', 'Token restauré — testez la connexion pour continuer.');
    }

    // Gemini key: optional, no "test connection" step, just persist as typed.
    // The Traduire button works without it (falls back to MyMemory).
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
