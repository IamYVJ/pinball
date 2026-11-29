/* Visitor count footnote. Hidden until GoatCounter returns a real number;
   every failure (adblock, offline, counts disabled) leaves it hidden. */
(function () {
  'use strict';
  function showVisitorCount() {
    var box = document.querySelector('.visitor-counter');
    var out = document.getElementById('visitor-count');
    if (!box || !out) return;

    // Derive the host from the beacon tag so the site code lives in one place.
    var tag = document.querySelector('script[data-goatcounter]');
    var endpoint = tag && tag.getAttribute('data-goatcounter');
    if (!endpoint) return;

    // Per-path, NOT /counter/TOTAL.json (TOTAL sums every project on the site).
    // pathname only, deliberately without location.search: a visitor arriving with
    // tracking params is still shown the aggregate for the clean path.
    var path = window.location.pathname;

    // Fixed date that predates this project's first pageview. It is part of the response's
    // cache key, which sidesteps a 404 cached (up to ~4h) before any data existed.
    // Never a relative period (`week`, `year`): that would stop being an all-time count.
    var START = '2026-01-01';

    fetch(endpoint.replace(/\/count$/, '') + '/counter/' + encodeURIComponent(path) + '.json?start=' + START)
      .then(function (res) { return res.ok ? res.json() : Promise.reject(new Error('bad status')); })
      .then(function (data) {
        // `count` arrives pre-formatted ("1,234"); render as-is.
        if (data && data.count != null) {
          out.textContent = String(data.count);
          var wrap = box.closest('.fine'); if (wrap) wrap.hidden = false; // empty footer would still add a flex gap
          box.hidden = false;
          window.dispatchEvent(new Event('resize')); // the canvas re-fits around the new line
        }
      })
      .catch(function () { /* purely decorative */ });
  }
  showVisitorCount();
})();
