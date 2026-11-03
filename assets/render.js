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
  var SUMMARY_LABELS = { context: 'Context', approach: 'Approach', results: 'Key results', tools: 'Tools' };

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

  function renderProjects(doc, t, list, container) {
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
          a.setAttribute('href', safeHref(link.href));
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
    if ((node = doc.getElementById('projects-grid'))) renderProjects(doc, t, data.projects, node);
  }

  // ─── site.json ──────────────────────────────────────────────────
  function renderFooterLinks(doc, t, list, container) {
    var el = makeEl(doc);
    clear(container);
    (list || []).forEach(function (link) {
      var a = el('a', null, t(link.label));
      if (link.type === 'external') {
        a.setAttribute('href', externalHref(link.href));
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      } else {
        a.setAttribute('href', safeHref(link.href));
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
  function renderSummary(doc, summary, container) {
    var el = makeEl(doc);
    clear(container);
    summary = summary || {};
    ['context', 'approach', 'results', 'tools'].forEach(function (key) {
      var raw = (summary[key] || '').trim();
      if (!raw) return;
      var block = el('section', 'summary-block');
      block.appendChild(el('h3', 'summary-heading', SUMMARY_LABELS[key]));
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
    if (footerLinks && site.footerLinks) renderFooterLinks(doc, t, site.footerLinks, footerLinks);

    var year = doc.getElementById('current-year');
    if (year) year.textContent = String(new Date().getFullYear());

    // Project pages are English-only: plain strings, not {en,fr,nb,sv}.
    var pages = site.projectPages || {};
    var research = pages.research || {};
    setText(doc, 'research-heading', research.heading);
    setText(doc, 'research-subheading', research.subheading);
    setText(doc, 'research-back-link', research.backLinkText);
    setText(doc, 'research-section-label', research.sectionLabel);
    setText(doc, 'research-intro', research.intro);
    setText(doc, 'research-deferred-text', research.deferredText);
    setText(doc, 'research-load-btn', research.loadButtonText);
    setText(doc, 'research-download-link', research.downloadLinkText);
    var researchSummary = doc.getElementById('research-summary');
    if (researchSummary) renderSummary(doc, research.summary, researchSummary);

    var methodology = pages.methodology || {};
    setText(doc, 'methodology-heading', methodology.heading);
    setText(doc, 'methodology-subheading', methodology.subheading);
    setText(doc, 'methodology-back-link', methodology.backLinkText);
    setText(doc, 'methodology-report-deferred-text', methodology.reportDeferredText);
    setText(doc, 'methodology-report-load-btn', methodology.reportLoadButtonText);
    setText(doc, 'methodology-map-deferred-text', methodology.mapDeferredText);
    setText(doc, 'methodology-map-load-btn', methodology.mapLoadButtonText);
    setText(doc, 'methodology-download-link', methodology.downloadLinkText);
    var methodologySummary = doc.getElementById('methodology-summary');
    if (methodologySummary) renderSummary(doc, methodology.summary, methodologySummary);
  }

  function renderAll(doc, lang, data, site) {
    if (data) renderPortfolio(doc, lang, data);
    if (site) renderSite(doc, lang, site);
  }

  root.SiteRender = {
    renderAll: renderAll,
    renderPortfolio: renderPortfolio,
    renderSite: renderSite,
    safeHref: safeHref,
    externalHref: externalHref
  };

  // ─── Auto-run on a real site page ───────────────────────────────
  // Not on admin.html (no target containers there) and not in the admin's
  // preview (the preview already holds the unpublished content).
  var doc = root.document;
  if (!doc || root.__SITE_PREVIEW__) return;
  var lang = doc.documentElement.lang || 'en';
  var hasPortfolioTargets = !!doc.getElementById('experience-list') || !!doc.getElementById('projects-grid');
  var hasSiteTargets = hasPortfolioTargets || !!doc.getElementById('research-heading') || !!doc.getElementById('methodology-heading');

  function load(url, fn) {
    fetch(url, { cache: 'no-cache' })
      .then(function (res) {
        if (!res.ok) throw new Error('Failed to load ' + url + ': ' + res.status);
        return res.json();
      })
      .then(function (json) { fn(doc, lang, json); })
      .catch(function (err) {
        // The static HTML already holds the content; keep it as-is.
        if (root.console && console.error) console.error(err);
      });
  }
  if (hasPortfolioTargets) load(DATA_URL, renderPortfolio);
  if (hasSiteTargets) load(SITE_URL, renderSite);
})(window);
