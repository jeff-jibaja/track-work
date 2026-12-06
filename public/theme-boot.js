// Pre-paint theme bootstrap: painted before Angular boots so the right
// palette never flashes. Lives as an external file (not inline) so the CSP
// can stay hash-free and keep working under the file:// scheme of the
// packaged app (HU-014).
(function () {
  try {
    var t = localStorage.getItem('track-work-theme');
    if (t !== 'light' && t !== 'dark' && t !== 'purple' && t !== 'pink') {
      t = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    document.documentElement.setAttribute('data-theme', t);
  } catch (e) {
    document.documentElement.setAttribute('data-theme', 'light');
  }
})();
