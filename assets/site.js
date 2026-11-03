(function () {
  function byId(id) {
    return document.getElementById(id);
  }

  // ─── Deferred embeds (PDF report, ArcGIS map) ───────────────────
  // Sources are fixed here, never read from the page, so a tampered
  // data-load-target can only pick one of these.
  var deferredSourceByFrameId = {
    'research-report-frame': 'cav-paris-ring-road-report.pdf',
    'bangladesh-report-frame': 'project-report.pdf',
    'bangladesh-map-frame': 'https://imperialcollege.maps.arcgis.com/apps/instant/atlas/index.html?appid=b4583745aeb949bb82099ee1c5dc8469'
  };
  var allowedLocalSources = {
    'cav-paris-ring-road-report.pdf': true,
    'project-report.pdf': true
  };

  function isAllowedDeferredSource(src) {
    if (!src) return false;
    if (allowedLocalSources[src]) return true;
    if (src.indexOf('https://') === 0) {
      try {
        return new URL(src).origin === 'https://imperialcollege.maps.arcgis.com';
      } catch (_) {
        return false;
      }
    }
    return false;
  }

  document.querySelectorAll('[data-load-target]').forEach(function (button) {
    button.addEventListener('click', function () {
      var frameId = button.getAttribute('data-load-target');
      var frame = byId(frameId);
      if (!frame) return;
      var src = deferredSourceByFrameId[frameId];
      if (!isAllowedDeferredSource(src)) return;

      frame.setAttribute('src', src);
      var wrapper = button.closest('.deferred-panel');
      if (wrapper) wrapper.hidden = true;
      frame.hidden = false;
    });
  });

  // ─── Language-aware back link on the project pages ──────────────
  // The project pages are English-only; send visitors back to the homepage
  // language they came from (same site only, no storage).
  var backLink = byId('research-back-link') || byId('methodology-back-link');
  if (backLink && document.referrer) {
    try {
      var ref = new URL(document.referrer);
      var dir = location.pathname.replace(/[^\/]*$/, '');
      if (ref.origin === location.origin && ref.pathname.indexOf(dir) === 0) {
        var page = ref.pathname.slice(dir.length);
        if (page === '') page = 'index.html';
        if (/^index(_fr|_no|_sv)?\.html$/.test(page)) {
          backLink.setAttribute('href', page + '#projects');
        }
      }
    } catch (_) {
      // Unparseable referrer: keep the default link.
    }
  }
})();
