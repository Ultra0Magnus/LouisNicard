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
})();
