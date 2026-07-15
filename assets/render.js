(function () {
  'use strict';

  var LANG = document.documentElement.lang || 'en';
  var DATA_URL = 'data/portfolio.json';
  var SITE_URL = 'data/site.json';

  // Pick the string for the current language, falling back to English then to
  // whatever is available, so a missing translation never renders as blank.
  function t(field) {
    if (!field || typeof field !== 'object') return '';
    if (field[LANG]) return field[LANG];
    if (field.en) return field.en;
    for (var k in field) {
      if (Object.prototype.hasOwnProperty.call(field, k) && field[k]) return field[k];
    }
    return '';
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  // Only allow safe href schemes; reject javascript: and other actives.
  function safeHref(href) {
    if (typeof href !== 'string') return '#';
    var value = href.trim();
    if (/^\s*javascript:/i.test(value)) return '#';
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

  function renderExperience(list, container) {
    container.textContent = '';
    (list || []).forEach(function (entry) {
      var article = el('article', 'timeline-item');
      article.appendChild(el('p', 'text-xs font-semibold text-gray-400 uppercase tracking-wide mb-1', t(entry.dateRange)));
      article.appendChild(el('h3', 'text-lg font-extrabold text-gray-900', entry.org || ''));
      article.appendChild(el('p', 'role-badge', t(entry.role)));
      article.appendChild(el('p', 'mt-2 text-gray-600 text-sm leading-relaxed', t(entry.description)));
      container.appendChild(article);
    });
  }

  function renderEducation(list, container) {
    container.textContent = '';
    (list || []).forEach(function (entry) {
      var row = el('div', 'edu-entry');
      row.appendChild(el('div', 'edu-dot'));
      var text = el('div');
      var school = (entry.institution || '') + ', ' + t(entry.country);
      text.appendChild(el('p', 'font-bold text-gray-900', school));
      text.appendChild(el('p', 'text-sm text-gray-500', t(entry.dateRange) + '  ·  ' + t(entry.degree)));
      row.appendChild(text);
      container.appendChild(row);
    });
  }

  function renderSkills(skills, softwareContainer, languagesContainer) {
    if (softwareContainer) {
      softwareContainer.textContent = '';
      ((skills && skills.software) || []).forEach(function (item) {
        softwareContainer.appendChild(
          el('span', 'bg-indigo-100 text-indigo-900 py-1 px-3 skill-pill', t(item.label))
        );
      });
    }
    if (languagesContainer) {
      languagesContainer.textContent = '';
      ((skills && skills.languages) || []).forEach(function (item) {
        languagesContainer.appendChild(
          el('span', 'bg-green-100 text-green-900 py-1 px-3 skill-pill', t(item.label))
        );
      });
    }
  }

  function renderProjects(list, container) {
    container.textContent = '';
    (list || []).forEach(function (project) {
      var article = el('article', 'project-card');

      var header = el('div', 'project-card-header');
      var g = project.gradient || [];
      if (g[0] && g[1]) {
        header.style.background = 'linear-gradient(90deg, ' + g[0] + ', ' + g[1] + ')';
      }
      article.appendChild(header);

      var body = el('div', 'project-card-body');

      var tagClass = 'project-tag';
      if (project.categoryClass) tagClass += ' ' + project.categoryClass;
      body.appendChild(el('span', tagClass, t(project.categoryLabel)));

      body.appendChild(el('h3', null, t(project.title)));
      body.appendChild(el('p', null, t(project.description)));

      var pills = el('div', 'tech-pills');
      (project.techPills || []).forEach(function (pill) {
        pills.appendChild(el('span', 'tech-pill', t(pill)));
      });
      body.appendChild(pills);

      var link = project.link || {};
      var a = el('a', 'project-link', t(link.linkText) + ' →');
      a.setAttribute('data-track', 'project_open');
      a.setAttribute('href', link.type === 'external' ? externalHref(link.href) : safeHref(link.href));
      if (link.type === 'external') {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      }
      body.appendChild(a);

      article.appendChild(body);
      container.appendChild(article);
    });
  }

  // Skips the assignment when text is missing/empty, so a field absent from
  // the JSON (e.g. an older cached file) leaves the hardcoded fallback text
  // in place instead of blanking the element.
  function setText(id, text) {
    var node = document.getElementById(id);
    if (node && text) node.textContent = text;
  }

  function renderFooterLinks(list, container) {
    container.textContent = '';
    (list || []).forEach(function (link) {
      var a = el('a', null, t(link.label));
      a.setAttribute('href', link.type === 'external' ? externalHref(link.href) : safeHref(link.href));
      if (link.type === 'external') {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
        a.setAttribute('data-track', 'footer_project_link');
      } else if (link.type === 'download') {
        a.setAttribute('download', '');
        a.setAttribute('data-track', 'footer_download');
      } else {
        a.setAttribute('data-track', 'footer_project_link');
      }
      container.appendChild(a);
    });
  }

  function renderSite(site) {
    var profile = site.profile || {};
    setText('profile-title', t(profile.title));
    setText('profile-description', t(profile.description));
    setText('hero-cta-primary', t(profile.ctaPrimary));
    setText('hero-cta-secondary', t(profile.ctaSecondary));

    var contact = site.contact || {};
    setText('contact-intro', t(contact.intro));

    var emailLink = document.getElementById('contact-email-link');
    if (emailLink && contact.email) {
      emailLink.textContent = contact.email;
      emailLink.setAttribute('href', 'mailto:' + contact.email);
      emailLink.setAttribute('aria-label', t(contact.emailLabel));
    }
    var phoneLink = document.getElementById('contact-phone-link');
    if (phoneLink && contact.phoneDisplay) {
      phoneLink.textContent = contact.phoneDisplay;
      phoneLink.setAttribute('href', 'tel:' + (contact.phoneHref || contact.phoneDisplay));
      phoneLink.setAttribute('aria-label', t(contact.phoneLabel));
    }
    var linkedinLink = document.getElementById('contact-linkedin-link');
    if (linkedinLink && contact.linkedinUrl) {
      linkedinLink.setAttribute('href', safeHref(contact.linkedinUrl));
      linkedinLink.setAttribute('aria-label', t(contact.linkedinLabel));
    }

    var footerLinks = document.getElementById('footer-links');
    if (footerLinks) renderFooterLinks(site.footerLinks, footerLinks);

    // Project detail pages (research.html / methodology_en.html) are
    // English-only, so these are plain strings, not {en,fr,nb,sv} objects —
    // no t() lookup needed. setText() is a no-op on pages missing these ids.
    var pages = site.projectPages || {};
    var research = pages.research || {};
    setText('research-heading', research.heading);
    setText('research-subheading', research.subheading);
    setText('research-back-link', research.backLinkText);
    setText('research-section-label', research.sectionLabel);
    setText('research-intro', research.intro);
    setText('research-deferred-text', research.deferredText);
    setText('research-load-btn', research.loadButtonText);
    setText('research-download-link', research.downloadLinkText);

    var methodology = pages.methodology || {};
    setText('methodology-heading', methodology.heading);
    setText('methodology-subheading', methodology.subheading);
    setText('methodology-back-link', methodology.backLinkText);
    setText('methodology-report-deferred-text', methodology.reportDeferredText);
    setText('methodology-report-load-btn', methodology.reportLoadButtonText);
    setText('methodology-map-deferred-text', methodology.mapDeferredText);
    setText('methodology-map-load-btn', methodology.mapLoadButtonText);
    setText('methodology-download-link', methodology.downloadLinkText);
  }

  function render(data) {
    var experienceList = document.getElementById('experience-list');
    if (experienceList) renderExperience(data.experience, experienceList);

    var educationList = document.getElementById('education-list');
    if (educationList) renderEducation(data.education, educationList);

    renderSkills(
      data.skills,
      document.getElementById('skills-software'),
      document.getElementById('skills-languages')
    );

    var projectsGrid = document.getElementById('projects-grid');
    if (projectsGrid) renderProjects(data.projects, projectsGrid);
  }

  fetch(DATA_URL, { cache: 'no-cache' })
    .then(function (res) {
      if (!res.ok) throw new Error('Failed to load portfolio data: ' + res.status);
      return res.json();
    })
    .then(render)
    .catch(function (err) {
      // Leave containers empty; do not break other page scripts (site.js).
      if (window.console && console.error) console.error(err);
    });

  fetch(SITE_URL, { cache: 'no-cache' })
    .then(function (res) {
      if (!res.ok) throw new Error('Failed to load site data: ' + res.status);
      return res.json();
    })
    .then(renderSite)
    .catch(function (err) {
      // Leave the hardcoded/empty elements as-is; independent of the portfolio fetch.
      if (window.console && console.error) console.error(err);
    });
})();
