// Theme cold-boot — runs synchronously in <head> BEFORE the first paint so the
// splash and the document substrate match the resolved theme.
//
// The Deep is deep water only — there is no light/paper theme anymore. We
// always resolve to 'dark' (the living dye-bath water, the canonical Heirloom
// ground). Any legacy 'light'/'system' preference in localStorage is ignored.
//
// External (not inline) because the production CSP is `script-src 'self'` with
// no 'unsafe-inline' — an inline <script> is blocked. A same-origin file is
// allowed by 'self'. Mirrors the resolution logic in src/loom/theme.ts.
(function () {
  var resolved = 'dark';
  document.documentElement.setAttribute('data-theme', resolved);

  // A question link (/q/…) opened on a phone that has never asked anything is
  // the relative's: it opens on paper. A first guess for the first paint only;
  // src/lib/paper.ts and pages/AskAnswer.tsx settle it.
  var paper = false;
  try {
    paper = location.pathname.indexOf('/q/') === 0 && !localStorage.getItem('token') &&
      !Object.keys(localStorage).some(function (k) { return k.indexOf('heirloom-ask-keys') === 0; });
  } catch (e) {
    /* localStorage blocked: nobody has asked from here */
    paper = location.pathname.indexOf('/q/') === 0;
  }
  // The page a relative keeps (/p/…) is paper on every phone.
  if (location.pathname.indexOf('/p/') === 0) paper = true;
  if (paper) document.documentElement.setAttribute('data-paper', '');
  // The public site opens on its own pink and so does a member's own screen (src/site/Site.tsx, useSite, keeps this true afterwards).
  var site = /^\/(book-of-answers|login|signup|forgot-password|reset-password|verify-email|contact|terms|privacy|security|unsubscribe|join|gift\/redeem|settings|billing|delete-account|ask|ask\/(?!book\/?$).+)?\/?$/.test(location.pathname) ||
    (!paper && location.pathname.indexOf('/q/') === 0);
  if (site) document.documentElement.setAttribute('data-site', '');
  // Keep the mobile status-bar tint honest with the ground.
  try {
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', paper ? '#f4ecdc' : site ? '#f7b3c8' : '#070d14');
    var bar = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (bar) bar.setAttribute('content', 'black-translucent');
  } catch (e) {
    /* no-op */
  }
})();
