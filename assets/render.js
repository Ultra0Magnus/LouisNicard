/*
 * Renders the data-driven parts of every page from data/portfolio.json and
 * data/site.json.
 *
 * Used in two places with the exact same code, so the markup can never drift:
 *  1. In the browser on page load (refreshes the content from the JSON).
 *  2. By the admin (admin.html) at publish time, on a parsed copy of each
 *     page, to write the same content statically into the HTML file — so
 *     search engines, link previews and visitors without JavaScript see it.
 *
 * Exposed as window.SiteRender. All text goes through textContent; hrefs are
 * filtered to http(s)/mailto/tel/relative.
 */
(function (root) {
  'use strict';

  var DATA_URL = 'data/portfolio.json';
  var SITE_URL = 'data/site.json';
  var SUMMARY_LABELS = {
    en: { context: 'Context', approach: 'Approach', results: 'Key results', tools: 'Tools' },
    fr: { context: 'Contexte', approach: 'Approche', results: 'Résultats clés', tools: 'Outils' },
    nb: { context: 'Kontekst', approach: 'Tilnærming', results: 'Hovedresultater', tools: 'Verktøy' },
    sv: { context: 'Sammanhang', approach: 'Metod', results: 'Viktigaste resultat', tools: 'Verktyg' }
  };

  // Every page exists in the 4 languages. Internal links are stored with the
  // English file name and pointed at the visitor's language when rendered,
  // so a French visitor stays in French from the homepage to a project.
  var LOCALIZED_PAGES = [
    { en: 'index.html', fr: 'index_fr.html', nb: 'index_no.html', sv: 'index_sv.html' },
    { en: 'research.html', fr: 'research_fr.html', nb: 'research_no.html', sv: 'research_sv.html' },
    { en: 'methodology_en.html', fr: 'methodology_fr.html', nb: 'methodology_no.html', sv: 'methodology_sv.html' },
    { en: 'mountaineering.html', fr: 'mountaineering_fr.html', nb: 'mountaineering_no.html', sv: 'mountaineering_sv.html' }
  ];

  // Mountaineering reports: dates and numbers are formatted in the language
  // the report is written in (a report not yet translated stays fully English).
  var MONTHS = {
    en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    fr: ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'],
    nb: ['januar', 'februar', 'mars', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'desember'],
    sv: ['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december']
  };
  function formatDate(iso, lang) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return iso || '';
    var day = String(parseInt(m[3], 10));
    var month = (MONTHS[lang] || MONTHS.en)[parseInt(m[2], 10) - 1];
    if (!month) return iso;
    return (lang === 'nb' ? day + '. ' : day + ' ') + month + ' ' + m[1];
  }
  function formatMeters(n, lang) {
    var v = Math.round(Number(n));
    if (!isFinite(v)) return '';
    var sep = lang === 'en' ? ',' : ' ';
    return String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, sep) + ' m';
  }
  function localizeHref(href, lang) {
    var m = /^([^#?]*)(.*)$/.exec(href);
    var outing = /^outing-([a-z0-9-]+?)(?:_fr|_no|_sv)?\.html$/.exec(m[1]);
    if (outing) return 'outing-' + outing[1] + ({ fr: '_fr', nb: '_no', sv: '_sv' }[lang] || '') + '.html' + m[2];
    for (var i = 0; i < LOCALIZED_PAGES.length; i++) {
      var set = LOCALIZED_PAGES[i];
      for (var code in set) {
        if (set[code] === m[1]) return (set[lang] || set.en) + m[2];
      }
    }
    return href;
  }

  // Pick the string for `lang`, falling back to English then to whatever is
  // available, so a missing translation never renders as blank.
  function translator(lang) {
    return function (field) {
      if (!field || typeof field !== 'object') return typeof field === 'string' ? field : '';
      if (field[lang]) return field[lang];
      if (field.en) return field.en;
      for (var k in field) {
        if (Object.prototype.hasOwnProperty.call(field, k) && field[k]) return field[k];
      }
      return '';
    };
  }

  // Allow http(s), mailto, tel and scheme-less (relative) links only.
  // Control characters and spaces are stripped before the scheme test because
  // browsers ignore them inside a scheme ("java\tscript:" still runs).
  function safeHref(href) {
    if (typeof href !== 'string') return '#';
    var value = href.trim();
    if (!value) return '#';
    var compact = value.replace(/[\u0000- ]/g, '');
    var scheme = compact.match(/^([a-z][a-z0-9+.-]*):/i);
    if (scheme && !/^(https?|mailto|tel)$/i.test(scheme[1])) return '#';
    return value;
  }

  // Safety net for external links saved without a scheme (e.g. "youtube.fr"),
  // which a browser would otherwise treat as relative to the current page.
  function externalHref(href) {
    var value = safeHref(href);
    if (value === '#') return value;
    if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.indexOf('//') === 0) return value;
    return 'https://' + value;
  }

  function makeEl(doc) {
    return function el(tag, className, text) {
      var node = doc.createElement(tag);
      if (className) node.className = className;
      if (text != null) node.textContent = text;
      return node;
    };
  }

  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  // A field absent from the JSON (undefined/null) leaves the text already in
  // the HTML in place; a field present but cleared ('') clears it, so emptying
  // something in the admin really removes it from the site.
  function setText(doc, id, text) {
    var node = doc.getElementById(id);
    if (!node || text == null) return;
    node.textContent = text;
  }
  // Same, for a translated field: when the page language is missing and the
  // text falls back to another language, the element says so (lang="en"), so
  // screen readers pronounce it correctly.
  function setTextLang(doc, id, field, lang) {
    var node = doc.getElementById(id);
    if (!node || field == null) return;
    var used = fieldLang(field, lang);
    node.textContent = translator(lang)(field);
    if (used && used !== lang) node.setAttribute('lang', used); else node.removeAttribute('lang');
  }
  function fieldLang(field, lang) {
    if (!field || typeof field !== 'object') return lang;
    if (field[lang]) return lang;
    if (field.en) return 'en';
    for (var k in field) if (Object.prototype.hasOwnProperty.call(field, k) && field[k]) return k;
    return lang;
  }
  // Translated field → string, or undefined when the field itself is absent.
  function maybe(t, field) { return field == null ? undefined : t(field); }

  // ─── portfolio.json ─────────────────────────────────────────────
  function renderExperience(doc, t, list, container) {
    var el = makeEl(doc);
    clear(container);
    (list || []).forEach(function (entry) {
      var article = el('article', 'timeline-item');
      article.appendChild(el('p', 'timeline-date', t(entry.dateRange)));
      article.appendChild(el('h3', 'timeline-org', entry.org || ''));
      var role = t(entry.role);
      if (role) article.appendChild(el('p', 'role-badge', role));
      var description = t(entry.description);
      if (description) article.appendChild(el('p', 'timeline-desc', description));
      container.appendChild(article);
    });
  }

  function renderEducation(doc, t, list, container) {
    var el = makeEl(doc);
    clear(container);
    (list || []).forEach(function (entry) {
      var row = el('div', 'edu-entry');
      row.appendChild(el('div', 'edu-dot'));
      var text = el('div');
      var country = t(entry.country);
      text.appendChild(el('p', 'edu-school', (entry.institution || '') + (country ? ', ' + country : '')));
      var meta = [t(entry.dateRange), t(entry.degree)].filter(Boolean).join('  ·  ');
      text.appendChild(el('p', 'edu-meta', meta));
      row.appendChild(text);
      container.appendChild(row);
    });
  }

  function renderSkillList(doc, t, list, container) {
    var el = makeEl(doc);
    clear(container);
    (list || []).forEach(function (item) {
      container.appendChild(el('span', 'skill-pill', t(item.label)));
    });
  }

  function renderProjects(doc, t, list, container, lang) {
    var el = makeEl(doc);
    clear(container);
    (list || []).forEach(function (project, index) {
      var article = el('article', 'project-card');
      var body = el('div', 'project-card-body');

      var tag = t(project.categoryLabel);
      if (tag) body.appendChild(el('span', 'project-tag', tag));

      var titleId = 'project-title-' + String(project.id || index).replace(/[^a-zA-Z0-9_-]/g, '');
      var title = el('h3', null, t(project.title));
      title.id = titleId;
      body.appendChild(title);
      body.appendChild(el('p', null, t(project.description)));

      var pills = el('div', 'tech-pills');
      (project.techPills || []).forEach(function (pill) {
        var label = t(pill);
        if (label) pills.appendChild(el('span', 'tech-pill', label));
      });
      if (pills.firstChild) body.appendChild(pills);

      var link = project.link || {};
      if (link.href) {
        var a = el('a', 'project-link', t(link.linkText) + ' ');
        var arrow = el('span', null, '→');
        arrow.setAttribute('aria-hidden', 'true');
        a.appendChild(arrow);
        a.setAttribute('aria-describedby', titleId);
        if (link.type === 'external') {
          a.setAttribute('href', externalHref(link.href));
          a.setAttribute('target', '_blank');
          a.setAttribute('rel', 'noopener noreferrer');
        } else {
          a.setAttribute('href', localizeHref(safeHref(link.href), lang));
        }
        body.appendChild(a);
      }

      article.appendChild(body);
      container.appendChild(article);
    });
  }

  function renderPortfolio(doc, lang, data) {
    var t = translator(lang);
    data = data || {};
    var node;
    if ((node = doc.getElementById('experience-list'))) renderExperience(doc, t, data.experience, node);
    if ((node = doc.getElementById('education-list'))) renderEducation(doc, t, data.education, node);
    var skills = data.skills || {};
    if ((node = doc.getElementById('skills-software'))) renderSkillList(doc, t, skills.software, node);
    if ((node = doc.getElementById('skills-languages'))) renderSkillList(doc, t, skills.languages, node);
    if ((node = doc.getElementById('projects-grid'))) renderProjects(doc, t, data.projects, node, lang);
  }

  // ─── site.json ──────────────────────────────────────────────────
  function renderFooterLinks(doc, t, list, container, lang) {
    var el = makeEl(doc);
    clear(container);
    (list || []).forEach(function (link) {
      var a = el('a', null, t(link.label));
      if (link.type === 'external') {
        a.setAttribute('href', externalHref(link.href));
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      } else {
        a.setAttribute('href', link.type === 'download' ? safeHref(link.href) : localizeHref(safeHref(link.href), lang));
        if (link.type === 'download') a.setAttribute('download', '');
      }
      container.appendChild(a);
    });
  }

  // Accessible name must contain the visible text (WCAG 2.5.3), so the label
  // from the JSON is used as a prefix, never as a replacement.
  // value === undefined: leave the link as it is in the HTML; '' : hide it.
  function setContactLink(doc, id, value, href, visible, label) {
    var a = doc.getElementById(id);
    if (!a || value == null) return;
    if (!String(value).trim()) {
      a.setAttribute('hidden', '');
      a.removeAttribute('href');
      return;
    }
    a.removeAttribute('hidden');
    if (visible) a.textContent = visible;
    a.setAttribute('href', href);
    var text = a.textContent;
    if (label && text && label.indexOf(text) === -1) a.setAttribute('aria-label', label + ' : ' + text);
    else if (label) a.setAttribute('aria-label', label);
    else a.removeAttribute('aria-label');
  }

  // One project-page summary: Context / Approach paragraphs (blank line =
  // new paragraph), Key results (one bullet per line), Tools (comma list).
  function renderSummary(doc, t, lang, summary, container) {
    var el = makeEl(doc);
    var labels = SUMMARY_LABELS[lang] || SUMMARY_LABELS.en;
    clear(container);
    summary = summary || {};
    ['context', 'approach', 'results', 'tools'].forEach(function (key) {
      var raw = String(t(summary[key]) || '').trim();
      if (!raw) return;
      var block = el('section', 'summary-block');
      block.appendChild(el('h3', 'summary-heading', labels[key]));
      if (key === 'results') {
        var ul = el('ul', 'summary-list');
        raw.split(/\n+/).forEach(function (line) {
          line = line.replace(/^\s*[-•*]\s*/, '').trim();
          if (line) ul.appendChild(el('li', null, line));
        });
        block.appendChild(ul);
      } else if (key === 'tools') {
        var pills = el('div', 'tech-pills');
        // Commas inside parentheses belong to the item: "X (A, B), Y".
        raw.split(/,(?![^()]*\))/).forEach(function (tool) {
          tool = tool.trim();
          if (tool) pills.appendChild(el('span', 'tech-pill', tool));
        });
        block.appendChild(pills);
      } else {
        raw.split(/\n\s*\n/).forEach(function (para) {
          para = para.trim();
          if (para) block.appendChild(el('p', null, para));
        });
      }
      container.appendChild(block);
    });
  }

  function renderSite(doc, lang, site) {
    var t = translator(lang);
    site = site || {};
    var profile = site.profile || {};
    setText(doc, 'site-headline', maybe(t, profile.headline));
    setText(doc, 'profile-title', maybe(t, profile.title));
    setText(doc, 'profile-description', maybe(t, profile.description));
    setText(doc, 'hero-cta-primary', maybe(t, profile.ctaPrimary));
    setText(doc, 'hero-cta-secondary', maybe(t, profile.ctaSecondary));

    var contact = site.contact || {};
    setText(doc, 'contact-intro', maybe(t, contact.intro));
    var email = contact.email == null ? undefined : String(contact.email).trim();
    setContactLink(doc, 'contact-email-link', email, 'mailto:' + email, email, t(contact.emailLabel));
    var phone = contact.phoneDisplay == null ? undefined : String(contact.phoneDisplay).trim();
    var tel = String(contact.phoneHref || contact.phoneDisplay || '').replace(/[^0-9+]/g, '');
    setContactLink(doc, 'contact-phone-link', phone && tel ? phone : (phone == null ? undefined : ''), 'tel:' + tel, phone, t(contact.phoneLabel));
    var linkedin = contact.linkedinUrl == null ? undefined : String(contact.linkedinUrl).trim();
    setContactLink(doc, 'contact-linkedin-link', linkedin, externalHref(linkedin || ''), null, t(contact.linkedinLabel));

    var footerLinks = doc.getElementById('footer-links');
    if (footerLinks && site.footerLinks) renderFooterLinks(doc, t, site.footerLinks, footerLinks, lang);

    var year = doc.getElementById('current-year');
    if (year) year.textContent = String(new Date().getFullYear());

    // Project pages: one file per language, texts are {en,fr,nb,sv} like the
    // rest (older plain strings still work through t()).
    var pages = site.projectPages || {};
    var research = pages.research || {};
    [['research-heading', 'heading'], ['research-subheading', 'subheading'], ['research-back-link', 'backLinkText'],
      ['research-section-label', 'sectionLabel'], ['research-intro', 'intro'], ['research-deferred-text', 'deferredText'],
      ['research-load-btn', 'loadButtonText'], ['research-download-link', 'downloadLinkText']
    ].forEach(function (row) { setText(doc, row[0], maybe(t, research[row[1]])); });
    var researchSummary = doc.getElementById('research-summary');
    if (researchSummary) renderSummary(doc, t, lang, research.summary, researchSummary);

    var methodology = pages.methodology || {};
    [['methodology-heading', 'heading'], ['methodology-subheading', 'subheading'], ['methodology-back-link', 'backLinkText'],
      ['methodology-report-deferred-text', 'reportDeferredText'], ['methodology-report-load-btn', 'reportLoadButtonText'],
      ['methodology-map-deferred-text', 'mapDeferredText'], ['methodology-map-load-btn', 'mapLoadButtonText'],
      ['methodology-download-link', 'downloadLinkText']
    ].forEach(function (row) { setText(doc, row[0], maybe(t, methodology[row[1]])); });
    var methodologySummary = doc.getElementById('methodology-summary');
    if (methodologySummary) renderSummary(doc, t, lang, methodology.summary, methodologySummary);

    // Mountaineering: link in the homepage menu + the page's own texts.
    // Texts not translated yet are shown in English, marked lang="en".
    var mountain = site.mountaineeringPage || {};
    [['nav-mountaineering', 'navLabel'], ['mountaineering-heading', 'heading'], ['mountaineering-subheading', 'subheading'],
      ['mountaineering-back-link', 'backLinkText'], ['mountaineering-intro', 'intro']
    ].forEach(function (row) { setTextLang(doc, row[0], mountain[row[1]], lang); });
  }

  // ─── Mountaineering page (needs both JSON files) ────────────────
  // A report is typed as plain text in the admin; its layout is kept:
  //  - blank line = new paragraph, single line break = line break;
  //  - a block whose first line is a short label (no ":" and no final
  //    punctuation) followed by other lines starts with a subheading
  //    ("Weather" / "Excellent, clear and sunny");
  //  - such a label further down a block is bold when it introduces a list
  //    of "label: value" lines ("D1" before a timetable), so that a plain
  //    short line ("Quite cold") inside a paragraph stays plain.
  function isLabelLine(lines, i) {
    var line = lines[i];
    return i < lines.length - 1 && line.length <= 60 && line.indexOf(':') === -1 && !/[.,;!?…]$/.test(line);
  }
  function isInnerLabel(lines, i) {
    return isLabelLine(lines, i) && lines[i + 1].indexOf(':') !== -1;
  }
  function storyBlocks(doc, el, text) {
    var out = [];
    String(text || '').replace(/\r\n?/g, '\n').split(/\n[ \t]*\n/).forEach(function (block) {
      var lines = block.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      if (!lines.length) return;
      if (isLabelLine(lines, 0)) {
        out.push(el('h3', 'outing-subheading', lines[0]));
        lines = lines.slice(1);
      }
      var p = el('p');
      lines.forEach(function (line, i) {
        if (i > 0) p.appendChild(doc.createElement('br'));
        if (isInnerLabel(lines, i)) p.appendChild(el('strong', 'outing-label', line));
        else p.appendChild(doc.createTextNode(line));
      });
      out.push(p);
    });
    return out;
  }

  // Only files kept in the site's mountaineering/ folder are ever shown.
  function photoPath(path) {
    return typeof path === 'string' && /^mountaineering\/[a-z0-9_-]+\.jpg$/i.test(path) ? path : '';
  }

  // Newest first; reports without a date go last.
  function sortedOutings(list) {
    return (list || []).slice().sort(function (a, b) {
      return String(b.date || '').localeCompare(String(a.date || ''));
    });
  }

  // ─── Outing pages: one file per outing and language ─────────────
  // outing-<slug>.html, outing-<slug>_fr.html, _no, _sv. The slug is set
  // once when the outing is created (from its English title) and never
  // changes, so links to an outing keep working when its title is edited.
  var LANG_SUFFIX = { en: '', fr: '_fr', nb: '_no', sv: '_sv' };
  function slugify(text) {
    return String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');
  }
  function outingSlug(outing) {
    var slug = slugify(outing && outing.slug);
    return /^[a-z0-9][a-z0-9-]*$/.test(slug) ? slug : '';
  }
  function outingPageFile(outing, lang) {
    var slug = outingSlug(outing);
    return slug ? 'outing-' + slug + (LANG_SUFFIX[lang] || '') + '.html' : '';
  }
  function findOuting(data, id) {
    var list = (data && data.outings) || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  // Key facts of an outing, in the language it is shown in.
  function outingFacts(outing, contentLang) {
    var t = translator(contentLang);
    var facts = [];
    var summit = t(outing.summit);
    var altitude = outing.altitude != null && outing.altitude !== '' ? formatMeters(outing.altitude, contentLang) : '';
    if (summit || altitude) facts.push(['summit', summit && altitude ? summit + ' (' + altitude + ')' : (summit || altitude)]);
    var area = t(outing.area);
    if (area) facts.push(['area', area]);
    if (outing.elevationGain != null && outing.elevationGain !== '') {
      var gain = formatMeters(outing.elevationGain, contentLang);
      if (gain) facts.push(['elevationGain', '+' + gain]);
    }
    var duration = t(outing.duration);
    if (duration) facts.push(['duration', duration]);
    var difficulty = String(outing.difficulty || '').trim();
    if (difficulty) facts.push(['difficulty', difficulty]);
    return facts;
  }
  // "Aiguille du Moine (3,412 m) · PD" — summit + altitude, grade.
  function outingMeta(outing, contentLang) {
    var parts = [];
    outingFacts(outing, contentLang).forEach(function (f) {
      if (f[0] === 'summit' || f[0] === 'difficulty') parts.push(f[1]);
    });
    return parts.join(' · ');
  }

  // A text field shown inside content written in contentLang: if it falls
  // back to another language, the element says so (lang="…").
  function textIn(el, tag, className, field, contentLang, fallback) {
    var node = el(tag, className, translator(contentLang)(field) || fallback || '');
    var used = fieldLang(field, contentLang);
    if (field && used !== contentLang) node.setAttribute('lang', used);
    return node;
  }

  // Mountaineering page: a grid of cards (cover photo, date, title,
  // summit · grade), newest first, each linking to the outing's own page.
  function renderOutings(doc, lang, data, site) {
    var list = doc.getElementById('outings-list');
    if (!list) return;
    var el = makeEl(doc);
    var page = (site && site.mountaineeringPage) || {};
    var outings = sortedOutings(data && data.outings).filter(function (o) { return outingSlug(o); });
    clear(list);

    var empty = doc.getElementById('outings-empty');
    if (empty) {
      if (page.emptyText != null) setTextLang(doc, 'outings-empty', page.emptyText, lang);
      if (outings.length) empty.setAttribute('hidden', ''); else empty.removeAttribute('hidden');
    }

    outings.forEach(function (outing) {
      // Shown in the page language when the title is translated, otherwise
      // in English (or the language it is written in), dates included.
      var contentLang = fieldLang(outing.title || {}, lang);
      var t = translator(contentLang);
      var card = el('article', 'outing-card');
      if (contentLang !== lang) card.setAttribute('lang', contentLang);
      var link = el('a', 'outing-card-link');
      link.setAttribute('href', outingPageFile(outing, lang));

      var cover = (outing.photos || []).filter(function (p) { return photoPath(p.file); })[0];
      var media = el('div', 'outing-card-media');
      if (cover) {
        var img = el('img');
        img.setAttribute('src', photoPath(cover.thumb) || photoPath(cover.file));
        img.setAttribute('alt', '');
        img.setAttribute('loading', 'lazy');
        img.setAttribute('decoding', 'async');
        if (cover.thumbWidth && cover.thumbHeight) {
          img.setAttribute('width', String(cover.thumbWidth));
          img.setAttribute('height', String(cover.thumbHeight));
        }
        media.appendChild(img);
      } else {
        media.classList.add('is-empty');
      }
      link.appendChild(media);

      var body = el('div', 'outing-card-body');
      var date = formatDate(outing.date, contentLang);
      if (date) body.appendChild(el('span', 'outing-date', date));
      body.appendChild(el('h2', 'outing-card-title', t(outing.title)));
      var meta = outingMeta(outing, contentLang);
      if (meta) body.appendChild(el('span', 'outing-meta', meta));
      link.appendChild(body);
      card.appendChild(link);
      list.appendChild(card);
    });
  }

  // Outing page: <main data-outing="<id>"> holds the report; the header
  // shows its title and date, the back link returns to the card grid.
  function renderOutingPage(doc, lang, data, site) {
    var host = doc.getElementById('outing-detail');
    if (!host) return;
    var outing = findOuting(data, host.getAttribute('data-outing'));
    if (!outing) return;
    var el = makeEl(doc);
    var page = (site && site.mountaineeringPage) || {};
    var labels = page.labels || {};
    var contentLang = fieldLang(outing.title || {}, lang);
    var t = translator(contentLang);

    var heading = doc.getElementById('outing-page-heading');
    if (heading) {
      heading.textContent = t(outing.title);
      if (contentLang !== lang) heading.setAttribute('lang', contentLang); else heading.removeAttribute('lang');
    }
    var sub = doc.getElementById('outing-page-subheading');
    if (sub) {
      sub.textContent = formatDate(outing.date, contentLang);
      if (contentLang !== lang) sub.setAttribute('lang', contentLang); else sub.removeAttribute('lang');
    }
    setTextLang(doc, 'outing-page-back', page.allOutingsLinkText, lang);

    clear(host);
    if (contentLang !== lang) host.setAttribute('lang', contentLang); else host.removeAttribute('lang');
    var article = el('article', 'outing-full');
    article.setAttribute('aria-labelledby', 'outing-page-heading');

    var facts = outingFacts(outing, contentLang);
    if (facts.length) {
      var dl = el('dl', 'outing-facts');
      facts.forEach(function (f) {
        var item = el('div', 'outing-fact');
        item.appendChild(textIn(el, 'dt', null, labels[f[0]], contentLang, f[0]));
        item.appendChild(el('dd', null, f[1]));
        dl.appendChild(item);
      });
      article.appendChild(dl);
    }

    var story = el('div', 'outing-story');
    storyBlocks(doc, el, t(outing.story)).forEach(function (node) { story.appendChild(node); });
    if (story.firstChild) article.appendChild(story);

    var photos = (outing.photos || []).filter(function (p) { return photoPath(p.file); });
    if (photos.length) {
      var gallery = el('div', 'outing-gallery');
      photos.forEach(function (photo, i) {
        var fig = el('figure', 'outing-photo');
        var a = el('a');
        a.setAttribute('href', photoPath(photo.file));
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener');
        var img = el('img');
        img.setAttribute('src', photoPath(photo.thumb) || photoPath(photo.file));
        var caption = t(photo.caption);
        img.setAttribute('alt', caption || (t(outing.title) + ' — ' + (i + 1)));
        img.setAttribute('loading', 'lazy');
        img.setAttribute('decoding', 'async');
        if (photo.thumbWidth && photo.thumbHeight) {
          img.setAttribute('width', String(photo.thumbWidth));
          img.setAttribute('height', String(photo.thumbHeight));
        }
        a.appendChild(img);
        fig.appendChild(a);
        if (caption) fig.appendChild(el('figcaption', null, caption));
        gallery.appendChild(fig);
      });
      article.appendChild(gallery);
    }

    // Link to the same outing on Camptocamp (opens in a new tab).
    var c2c = String(outing.camptocampUrl || '').trim();
    if (c2c) {
      var source = el('p', 'outing-source');
      var sourceLink = textIn(el, 'a', null, page.camptocampLinkText, contentLang, 'Camptocamp');
      sourceLink.appendChild(doc.createTextNode(' '));
      var arrow = el('span', null, '↗');
      arrow.setAttribute('aria-hidden', 'true');
      sourceLink.appendChild(arrow);
      sourceLink.setAttribute('href', externalHref(c2c));
      sourceLink.setAttribute('target', '_blank');
      sourceLink.setAttribute('rel', 'noopener noreferrer');
      source.appendChild(sourceLink);
      article.appendChild(source);
    }
    host.appendChild(article);

    // Previous (older) / next (more recent) outing.
    var sorted = sortedOutings(data.outings).filter(function (o) { return outingSlug(o); });
    var index = sorted.indexOf(outing);
    var older = index >= 0 ? sorted[index + 1] : null;
    var newer = index > 0 ? sorted[index - 1] : null;
    if (older || newer) {
      var pager = el('nav', 'outing-pager');
      pager.setAttribute('aria-label', translator(lang)(page.allOutingsLinkText).replace(/^[←\s]+/, '') || 'Outings');
      [[older, 'prevLabel', 'is-prev'], [newer, 'nextLabel', 'is-next']].forEach(function (row) {
        var target = row[0];
        if (!target) { pager.appendChild(el('span', 'outing-pager-spacer')); return; }
        var a = el('a', 'outing-pager-link ' + row[2]);
        a.setAttribute('href', outingPageFile(target, lang));
        a.appendChild(textIn(el, 'span', 'outing-pager-label', page[row[1]], lang, row[1]));
        var targetLang = fieldLang(target.title || {}, lang);
        var name = el('span', 'outing-pager-title', translator(targetLang)(target.title));
        if (targetLang !== lang) name.setAttribute('lang', targetLang);
        a.appendChild(name);
        pager.appendChild(a);
      });
      host.appendChild(pager);
    }
  }

  function renderAll(doc, lang, data, site) {
    if (data) renderPortfolio(doc, lang, data);
    if (site) renderSite(doc, lang, site);
    if (data && site) {
      renderOutings(doc, lang, data, site);
      renderOutingPage(doc, lang, data, site);
    }
  }

  root.SiteRender = {
    renderAll: renderAll,
    renderPortfolio: renderPortfolio,
    renderSite: renderSite,
    safeHref: safeHref,
    externalHref: externalHref,
    localizeHref: localizeHref,
    formatDate: formatDate,
    slugify: slugify,
    outingPageFile: outingPageFile,
    outingMeta: outingMeta,
    sortedOutings: sortedOutings,
    formatMeters: formatMeters
  };

  // ─── Auto-run on a real site page ───────────────────────────────
  // Not on admin.html (no target containers there) and not in the admin's
  // preview (the preview already holds the unpublished content).
  var doc = root.document;
  if (!doc || root.__SITE_PREVIEW__) return;
  var lang = doc.documentElement.lang || 'en';
  var hasPortfolioTargets = !!doc.getElementById('experience-list') || !!doc.getElementById('projects-grid');
  var hasSiteTargets = hasPortfolioTargets || !!doc.getElementById('research-heading') || !!doc.getElementById('methodology-heading');
  var hasOutings = !!doc.getElementById('outings-list') || !!doc.getElementById('outing-detail');

  function fetchJson(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (res) {
      if (!res.ok) throw new Error('Failed to load ' + url + ': ' + res.status);
      return res.json();
    });
  }
  // The static HTML already holds the content; on error keep it as-is.
  function report(err) { if (root.console && console.error) console.error(err); }
  if (hasOutings) {
    Promise.all([fetchJson(DATA_URL), fetchJson(SITE_URL)])
      .then(function (json) { renderAll(doc, lang, json[0], json[1]); })
      .catch(report);
    return;
  }
  if (hasPortfolioTargets) fetchJson(DATA_URL).then(function (json) { renderPortfolio(doc, lang, json); }).catch(report);
  if (hasSiteTargets) fetchJson(SITE_URL).then(function (json) { renderSite(doc, lang, json); }).catch(report);
})(window);
