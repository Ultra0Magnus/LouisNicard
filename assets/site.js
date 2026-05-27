(function () {
  function byId(id) {
    return document.getElementById(id);
  }

  var yearNode = byId('current-year');
  if (yearNode) yearNode.textContent = String(new Date().getFullYear());

  var endpointMeta = document.querySelector('meta[name="analytics-endpoint"]');
  var endpoint = endpointMeta ? endpointMeta.content.trim() : '';

  function track(eventName, details) {
    var payload = {
      event: eventName,
      details: details || {},
      page: location.pathname,
      lang: document.documentElement.lang || 'en',
      at: new Date().toISOString()
    };

    try {
      var key = 'portfolio_analytics_queue';
      var queue = JSON.parse(localStorage.getItem(key) || '[]');
      queue.push(payload);
      localStorage.setItem(key, JSON.stringify(queue.slice(-100)));
    } catch (_) {
      // no-op
    }

    if (!endpoint) return;

    var body = JSON.stringify(payload);
    if (navigator.sendBeacon) {
      navigator.sendBeacon(endpoint, body);
      return;
    }

    fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body,
      keepalive: true
    }).catch(function () {});
  }

  document.addEventListener('click', function (event) {
    var target = event.target.closest('[data-track]');
    if (!target) return;
    track(target.getAttribute('data-track') || 'click', {
      href: target.getAttribute('href') || '',
      label: target.textContent.trim().slice(0, 120)
    });
  });

  var deferredButtons = document.querySelectorAll('[data-load-target]');
  deferredButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      var frameId = button.getAttribute('data-load-target');
      var frame = byId(frameId);
      if (!frame) return;
      var deferredSrc = frame.getAttribute('data-deferred-src');
      if (!deferredSrc) return;

      frame.setAttribute('src', deferredSrc);
      frame.removeAttribute('data-deferred-src');
      var wrapper = button.closest('.deferred-panel');
      if (wrapper) wrapper.hidden = true;
      frame.hidden = false;
      track('embed_loaded', { target: frameId, src: deferredSrc });
    });
  });

  track('page_view');
})();
