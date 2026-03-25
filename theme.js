/**
 * EduVault Theme Loader
 * Fetches the active theme from /api/theme and applies it to :root CSS variables.
 * Drop <script src="/js/theme.js"></script> into the <head> of every page.
 */
(function () {
  const CACHE_KEY = 'ev_theme_v1';
  const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

  // Apply a theme object to :root CSS variables
  function applyTheme(t) {
    if (!t) return;
    const root = document.documentElement.style;

    // Primary palette (used as --blue-* across pages)
    if (t.primary900) root.setProperty('--blue-900', t.primary900);
    if (t.primary800) root.setProperty('--blue-800', t.primary800);
    if (t.primary700) root.setProperty('--blue-700', t.primary700);
    if (t.primary600) root.setProperty('--blue-600', t.primary600);
    if (t.primary500) root.setProperty('--blue-500', t.primary500);
    if (t.primary400) root.setProperty('--blue-400', t.primary400);
    if (t.primary300) root.setProperty('--blue-300', t.primary300);
    if (t.primary100) root.setProperty('--blue-100', t.primary100);
    if (t.primary50)  root.setProperty('--blue-50',  t.primary50);

    // Also map to short --b* vars used in newer pages
    if (t.primary900) root.setProperty('--b9', t.primary900);
    if (t.primary700) root.setProperty('--b7', t.primary700);
    if (t.primary600) root.setProperty('--b6', t.primary600);
    if (t.primary500) root.setProperty('--b5', t.primary500);
    if (t.primary400) root.setProperty('--b4', t.primary400);
    if (t.primary300) root.setProperty('--b3', t.primary300);
    if (t.primary100) root.setProperty('--b1', t.primary100);
    if (t.primary50)  root.setProperty('--b0', t.primary50);

    // Accent colour (used for buttons, badges)
    if (t.accent) {
      root.setProperty('--accent', t.accent);
      root.setProperty('--pink', t.accent);        // common-entrance uses --pink
    }
    if (t.accentLight) {
      root.setProperty('--accent-light', t.accentLight);
      root.setProperty('--pink-l', t.accentLight);
    }

    // Surface / background
    if (t.pageBg)      root.setProperty('--gray-50', t.pageBg);
    if (t.cardBg)      root.setProperty('--white', t.cardBg);
    if (t.borderColor) root.setProperty('--gray-200', t.borderColor);
    if (t.textPrimary) root.setProperty('--gray-800', t.textPrimary);
    if (t.textMuted)   root.setProperty('--gray-600', t.textMuted);
    if (t.textFaint)   root.setProperty('--gray-400', t.textFaint);

    // Nav overrides
    if (t.navBg)       root.setProperty('--nav-bg', t.navBg);
    if (t.navText)     root.setProperty('--nav-text', t.navText);

    // Hero gradient
    if (t.heroFrom)    root.setProperty('--hero-from', t.heroFrom);
    if (t.heroTo)      root.setProperty('--hero-to', t.heroTo);

    // Font family
    if (t.fontBody) {
      root.setProperty('--font-body', t.fontBody);
      document.body.style.fontFamily = t.fontBody + ', Inter, sans-serif';
    }
    if (t.fontHeading) {
      root.setProperty('--font-heading', t.fontHeading);
    }

    // Border radius scale
    if (t.radiusScale) {
      const r = parseFloat(t.radiusScale);
      root.setProperty('--radius-sm',  Math.round(4*r)+'px');
      root.setProperty('--radius-md',  Math.round(8*r)+'px');
      root.setProperty('--radius-lg',  Math.round(12*r)+'px');
      root.setProperty('--radius-xl',  Math.round(16*r)+'px');
    }

    // Custom CSS injection
    if (t.customCSS) {
      let existing = document.getElementById('ev-custom-css');
      if (!existing) {
        existing = document.createElement('style');
        existing.id = 'ev-custom-css';
        document.head.appendChild(existing);
      }
      existing.textContent = t.customCSS;
    }
  }

  // Try cache first for instant paint
  try {
    const cached = localStorage.getItem(CACHE_KEY);
    if (cached) {
      const { ts, theme } = JSON.parse(cached);
      if (Date.now() - ts < CACHE_TTL) {
        applyTheme(theme);
        return; // still fetch in background to refresh cache
      }
    }
  } catch {}

  // Fetch from server (tiny request, cached by browser too)
  fetch('/api/theme')
    .then(r => r.json())
    .then(t => {
      applyTheme(t);
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), theme: t })); }
      catch {}
    })
    .catch(() => {}); // fail silently — default theme stays
})();
