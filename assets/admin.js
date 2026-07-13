(function () {
  'use strict';

  // ─── Config ──────────────────────────────────────────────────
  var OWNER = 'Ultra0Magnus';
  var REPO = 'LouisNicard';
  var BRANCH = new URLSearchParams(location.search).get('branch') || 'dev';
  var FILE_PATH = 'data/portfolio.json';
  var API = 'https://api.github.com';
  var LANGS = [['en', 'EN'], ['fr', 'FR'], ['nb', 'NB'], ['sv', 'SV']];
  var LANG_NAMES = { en: 'English', fr: 'French', nb: 'Norwegian Bokmål', sv: 'Swedish' };

  // ─── AI translation config ────────────────────────────────────
  var AI_API = 'https://api.anthropic.com/v1/messages';
  var AI_MODEL = 'claude-haiku-4-5-20251001';
  var AI_VERSION = '2023-06-01';

  // ─── State ───────────────────────────────────────────────────
  var state = {
    token: '',
    aiKey: '',
    connected: false,
    data: null,          // working copy (mutated by CRUD)
    loadedSha: null,     // sha of file when last loaded/published
    dirty: false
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
        return loadData();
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
    byId('pat-input').value = '';
    byId('editor').classList.add('locked');
    byId('publish-bar').hidden = true;
    byId('forget-btn').hidden = true;
    setStatus('info', 'Token oublié.');
  }

  // ─── Load / parse portfolio.json ─────────────────────────────
  function loadData() {
    return gh('/repos/' + OWNER + '/' + REPO + '/contents/' + FILE_PATH + '?ref=' + BRANCH)
      .then(function (res) {
        if (!res.ok) throw new Error('Impossible de charger ' + FILE_PATH + ' sur la branche "' + BRANCH + '" (' + res.status + ').');
        return res.json();
      })
      .then(function (file) {
        state.loadedSha = file.sha;
        state.data = JSON.parse(decodeBase64(file.content));
        state.dirty = false;
        updateDirty();
      });
  }

  // ─── Dirty tracking ──────────────────────────────────────────
  function markDirty() { state.dirty = true; updateDirty(); }
  function updateDirty() {
    var note = byId('dirty-note');
    var btn = byId('publish-btn');
    if (state.dirty) {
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
    renderExperienceList();
    renderSkillList('software');
    renderSkillList('languages');
    renderProjectList();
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

  // ─── AI translation ────────────────────────────────────────────
  // Calls Claude directly from the browser using the personal API key pasted
  // into ai-key-input. Only fills fields that are currently empty; never
  // overwrites text the admin already typed or edited.
  function callClaudeTranslate(sourceLang, sourceText, targetLangs) {
    if (!state.aiKey) {
      return Promise.reject(new Error('Collez une clé API Anthropic dans le champ en haut de page.'));
    }
    var schema = { type: 'object', properties: {}, required: [] };
    targetLangs.forEach(function (code) {
      schema.properties[code] = { type: 'string' };
      schema.required.push(code);
    });
    var targetNames = targetLangs.map(function (c) { return LANG_NAMES[c]; }).join(', ');
    var body = {
      model: AI_MODEL,
      max_tokens: 1024,
      system: 'You are a precise translator for a personal portfolio/CV website (English, French, ' +
        'Norwegian Bokmål, Swedish). Preserve proper nouns, brand/product names, and technical ' +
        'acronyms exactly as given (e.g. SUMO, ArcGIS, VBA, PowerQuery, Kotlin, Jetpack Compose, ' +
        'Media3, NewPipeExtractor, ESTP, LRCLIB, TOEIC). Match a professional CV/resume tone. ' +
        'Respond only by calling the provided tool.',
      messages: [{
        role: 'user',
        content: 'Translate the following ' + LANG_NAMES[sourceLang] + ' text into ' + targetNames +
          '. Text:\n\n' + sourceText
      }],
      tools: [{
        name: 'provide_translations',
        description: 'Return the translated text for each requested target language.',
        input_schema: schema
      }],
      tool_choice: { type: 'tool', name: 'provide_translations' }
    };

    return fetch(AI_API, {
      method: 'POST',
      headers: {
        'x-api-key': state.aiKey,
        'anthropic-version': AI_VERSION,
        'content-type': 'application/json',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify(body)
    }).then(function (res) {
      if (res.status === 401) throw new Error('Clé API Anthropic invalide (401).');
      if (res.status === 429) throw new Error('Limite de débit atteinte (429) — réessayez dans un instant.');
      if (!res.ok) return res.json().catch(function () { return null; }).then(function (j) {
        throw new Error('Erreur de traduction (' + res.status + ')' + (j && j.error ? ' — ' + j.error.message : '') + '.');
      });
      return res.json();
    }).then(function (data) {
      var block = (data.content || []).filter(function (b) { return b.type === 'tool_use'; })[0];
      if (!block) throw new Error('Réponse inattendue du modèle.');
      return block.input;
    });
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
    callClaudeTranslate(sourceCode, inputs[sourceCode].value, targets)
      .then(function (result) {
        targets.forEach(function (code) {
          if (result[code] && !inputs[code].value.trim()) inputs[code].value = result[code];
        });
        status.textContent = 'Traduit depuis ' + LANG_NAMES[sourceCode] + '.';
      })
      .catch(function (err) { status.textContent = err.message || 'Échec de la traduction.'; })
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
      p.link = {
        type: checked ? checked.value : 'internal',
        href: form._href._input.value,
        linkText: readLangGroup(form._linkText)
      };
      if (isNew) state.data.projects.push(p);
      markDirty(); renderProjectList();
    });
  }

  // ─── Publish ─────────────────────────────────────────────────
  function publish() {
    if (!state.dirty) return;
    var btn = byId('publish-btn');
    btn.disabled = true;
    setStatus('info', 'Publication…');

    // Re-fetch current sha immediately before PUT (conflict detection).
    gh('/repos/' + OWNER + '/' + REPO + '/contents/' + FILE_PATH + '?ref=' + BRANCH)
      .then(function (res) {
        if (!res.ok) throw new Error('Lecture du sha impossible (' + res.status + ').');
        return res.json();
      })
      .then(function (file) {
        if (file.sha !== state.loadedSha) {
          throw { conflict: true };
        }
        var content = encodeBase64(JSON.stringify(state.data, null, 2) + '\n');
        return gh('/repos/' + OWNER + '/' + REPO + '/contents/' + FILE_PATH, {
          method: 'PUT',
          body: {
            message: 'Update portfolio content via admin UI',
            content: content,
            sha: file.sha,
            branch: BRANCH
          }
        });
      })
      .then(function (res) {
        if (res.status === 409 || res.status === 422) throw { conflict: true };
        if (!res.ok) throw new Error('Échec de la publication (' + res.status + ').');
        return res.json();
      })
      .then(function (result) {
        state.loadedSha = result.content.sha;
        state.dirty = false;
        updateDirty();
        setStatus('ok', 'Publié sur ' + BRANCH + ' — le site se met à jour sous peu.');
      })
      .catch(function (err) {
        if (err && err.conflict) {
          setStatus('err', 'Conflit : le fichier a changé sur GitHub.');
          byId('conflict-overlay').classList.add('show');
        } else {
          setStatus('err', (err && err.message) || 'Erreur de publication.');
        }
      })
      .then(function () { btn.disabled = !state.dirty; });
  }

  // ─── Conflict actions ────────────────────────────────────────
  function exportLocal() {
    var blob = new Blob([JSON.stringify(state.data, null, 2)], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = 'portfolio-local-edits.json';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
  function reloadRemote() {
    byId('conflict-overlay').classList.remove('show');
    setStatus('info', 'Rechargement de la version distante…');
    loadData().then(function () {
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
        else if (target === 'skills-software') openSkillForm('software', null);
        else if (target === 'skills-languages') openSkillForm('languages', null);
        else if (target === 'projects') openProjectForm(null);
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

    // AI translation key: no "test connection" step, just persist as typed.
    var aiInput = byId('ai-key-input');
    var savedAiKey = sessionStorage.getItem('ai_api_key');
    if (savedAiKey) { aiInput.value = savedAiKey; state.aiKey = savedAiKey; }
    aiInput.addEventListener('input', function () {
      state.aiKey = aiInput.value.trim();
      if (state.aiKey) sessionStorage.setItem('ai_api_key', state.aiKey);
      else sessionStorage.removeItem('ai_api_key');
    });
  }

  init();
})();
