// ─── EduVault Shared Utilities ───────────────────────────────────────────────
// Include: <script src="/js/edu.js"></script>

const EDU = {
  // ── Auth ──────────────────────────────────────────────────────
  getToken() { return localStorage.getItem('edutoken'); },
  getUser() { try { return JSON.parse(localStorage.getItem('eduuser')); } catch { return null; } },
  isLoggedIn() { return !!this.getToken(); },
  isPremium() { const u = this.getUser(); return u && (u.role === 'premium' || u.role === 'admin'); },
  logout() { localStorage.removeItem('edutoken'); localStorage.removeItem('eduuser'); window.location.reload(); },

  // ── Require login gate ─────────────────────────────────────────
  requireLogin(redirectTo) {
    if (!this.isLoggedIn()) {
      window.location.href = `/auth.html?redirect=${encodeURIComponent(redirectTo || window.location.pathname)}`;
      return false;
    }
    return true;
  },

  // ── Settings cache ─────────────────────────────────────────────
  _settings: null,
  async getSettings() {
    if (this._settings) return this._settings;
    try {
      const r = await fetch('/api/settings');
      this._settings = await r.json();
    } catch { this._settings = {}; }
    return this._settings;
  },

  // ── Initials ──────────────────────────────────────────────────
  initials(name) {
    return (name || 'U').split(' ').map(n => n[0]).join('').slice(0,2).toUpperCase();
  },

  // ── Format price ──────────────────────────────────────────────
  fmtPrice(p) { return p > 0 ? `₦${parseInt(p).toLocaleString()}` : 'FREE'; },

  // ── Update nav auth area across all pages ─────────────────────
  async updateNav() {
    const user = this.getUser();
    const area = document.getElementById('navAuthArea');
    if (!area) return;
    if (user) {
      const initials = this.initials(user.name);
      area.innerHTML = `
        <div style="display:flex;align-items:center;gap:8px">
          <a href="/account.html" style="display:flex;align-items:center;gap:7px;text-decoration:none;background:var(--blue-50,#eff6ff);border:1.5px solid var(--blue-200,#bfdbfe);padding:6px 14px;border-radius:100px;font-size:13px;color:var(--blue-700,#1d4ed8);font-weight:600;transition:all .2s" onmouseover="this.style.background='var(--blue-100,#dbeafe)'" onmouseout="this.style.background='var(--blue-50,#eff6ff)'">
            <span style="width:26px;height:26px;border-radius:50%;background:#1d4ed8;color:white;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700">${initials}</span>
            ${user.name.split(' ')[0]}
          </a>
          ${user.role === 'premium' || user.role === 'admin' ? '<span style="background:#fef3c7;color:#d97706;font-size:10px;font-weight:700;padding:3px 9px;border-radius:100px">👑 Premium</span>' : ''}
        </div>`;
    } else {
      area.innerHTML = `<a class="nav-auth-btn" href="/auth.html" style="display:flex;align-items:center;gap:6px;background:#1d4ed8;color:white;padding:8px 16px;border-radius:8px;font-size:13px;font-weight:600;text-decoration:none">Sign In</a>`;
    }
  }
};

// Auto-update nav on load
document.addEventListener('DOMContentLoaded', () => EDU.updateNav());
