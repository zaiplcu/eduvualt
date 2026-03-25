/**
 * EduVault Security Module
 * - Screen recording / capture detection
 * - Content blur on capture
 * - Right-click / key-combo protection on protected content
 */

(function() {
  'use strict';

  // ── CONFIG (can be overridden before this script loads) ──────────
  const cfg = window.EDUVAULT_SECURITY || {
    blurOnRecord: true,       // blur content when screen recording detected
    blurOnHidden: true,       // blur when tab is hidden / focus lost
    protectKeys: true,        // block PrintScreen, F12, Ctrl+S etc.
    overlayMessage: 'Screen recording detected. Content is protected.',
    blurDelay: 400,           // ms before blur applies
    unblurDelay: 600,         // ms before unblur after recording stops
  };

  let isBlurred = false;
  let blurTimer = null;
  let overlay = null;

  // ── CREATE BLUR OVERLAY ──────────────────────────────────────────
  function createOverlay() {
    overlay = document.createElement('div');
    overlay.id = 'ev-security-overlay';
    overlay.style.cssText = `
      display: none;
      position: fixed;
      inset: 0;
      z-index: 99999;
      background: #0a1628;
      backdrop-filter: blur(20px) brightness(0.1);
      -webkit-backdrop-filter: blur(20px) brightness(0.1);
      align-items: center;
      justify-content: center;
      flex-direction: column;
      gap: 16px;
      text-align: center;
      padding: 32px;
      cursor: not-allowed;
      user-select: none;
    `;
    overlay.innerHTML = `
      <div style="font-size:56px;margin-bottom:4px;filter:drop-shadow(0 0 16px rgba(239,68,68,.5))">🔴</div>
      <div style="font-family:Inter,sans-serif;font-size:20px;font-weight:700;color:white;max-width:400px;line-height:1.4">${cfg.overlayMessage}</div>
      <div style="font-family:Inter,sans-serif;font-size:14px;color:rgba(255,255,255,.55);max-width:380px;line-height:1.6">Content is blurred to protect intellectual property. Please stop screen recording to continue viewing.</div>
      <div style="margin-top:8px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.15);border-radius:8px;padding:12px 24px;font-family:Inter,sans-serif;font-size:13px;color:rgba(255,255,255,.7)">🛡 Protected by EduVault · Powered by ZAI NOVA LTD</div>
    `;
    document.body.appendChild(overlay);
  }

  // ── APPLY / REMOVE BLUR ──────────────────────────────────────────
  function applyBlur(reason) {
    if (isBlurred) return;
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => {
      isBlurred = true;
      if (overlay) { overlay.style.display = 'flex'; }
      // Also blur any protected content areas
      document.querySelectorAll('.ev-protected, .pdf-area, .img-viewer, canvas').forEach(el => {
        el.style.filter = 'blur(24px) brightness(0.1)';
        el.style.userSelect = 'none';
        el.style.pointerEvents = 'none';
      });
      console.warn('[EduVault Security] Blur applied:', reason);
    }, cfg.blurDelay);
  }

  function removeBlur() {
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => {
      isBlurred = false;
      if (overlay) { overlay.style.display = 'none'; }
      document.querySelectorAll('.ev-protected, .pdf-area, .img-viewer, canvas').forEach(el => {
        el.style.filter = '';
        el.style.userSelect = '';
        el.style.pointerEvents = '';
      });
    }, cfg.unblurDelay);
  }

  // ── SCREEN RECORDING DETECTION ───────────────────────────────────
  // Method 1: MediaDevices — detect capture streams via getDisplayMedia
  let captureStreams = new Set();

  if (navigator.mediaDevices) {
    const origGetDisplayMedia = navigator.mediaDevices.getDisplayMedia?.bind(navigator.mediaDevices);
    if (origGetDisplayMedia) {
      navigator.mediaDevices.getDisplayMedia = async function(...args) {
        const stream = await origGetDisplayMedia(...args);
        captureStreams.add(stream);
        applyBlur('getDisplayMedia called');
        stream.getTracks().forEach(track => {
          track.addEventListener('ended', () => {
            captureStreams.delete(stream);
            if (captureStreams.size === 0) removeBlur();
          });
        });
        return stream;
      };
    }
  }

  // Method 2: Document visibility — tab hidden / switch away
  if (cfg.blurOnHidden) {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        applyBlur('tab hidden');
      } else {
        // Only remove blur if not screen recording
        if (captureStreams.size === 0) removeBlur();
      }
    });
  }

  // Method 3: window blur (focus lost — possible screen capture tool)
  // Only apply on viewer pages where content is sensitive
  if (cfg.blurOnHidden && document.body.classList.contains('ev-strict')) {
    window.addEventListener('blur', () => applyBlur('window blur'));
    window.addEventListener('focus', () => { if (captureStreams.size === 0) removeBlur(); });
  }

  // Method 4: CSS media query for screen capture (Chromium 94+)
  // @media (display-mode: standalone) doesn't help, but we can detect
  // using the -webkit-appearance and media features
  try {
    const mq = window.matchMedia('(display-mode: browser)');
    // In screen-capture contexts the display-mode can change
    // Limited but adds a layer
  } catch {}

  // ── KEYBOARD PROTECTION ──────────────────────────────────────────
  if (cfg.protectKeys) {
    document.addEventListener('keydown', function(e) {
      const isViewerPage = document.querySelector('.pdf-area, .img-viewer, .ev-protected');
      if (!isViewerPage) return;

      // Block: PrintScreen
      if (e.key === 'PrintScreen' || e.code === 'PrintScreen') {
        e.preventDefault();
        applyBlur('PrintScreen pressed');
        setTimeout(removeBlur, 3000);
        return;
      }
      // Block: F12 Dev Tools
      if (e.key === 'F12') { e.preventDefault(); return; }
      // Block: Ctrl+S (save), Ctrl+P (print), Ctrl+Shift+I (devtools), Ctrl+U (source)
      if (e.ctrlKey || e.metaKey) {
        if (['s','p','u'].includes(e.key.toLowerCase())) { e.preventDefault(); return; }
        if (e.shiftKey && ['i','j','c'].includes(e.key.toLowerCase())) { e.preventDefault(); return; }
      }
    });

    // Block right-click context menu on protected content
    document.addEventListener('contextmenu', function(e) {
      if (e.target.closest('.ev-protected, .pdf-area, .img-viewer, canvas')) {
        e.preventDefault();
      }
    });
  }

  // ── CSS — prevent text selection on protected content ────────────
  const style = document.createElement('style');
  style.textContent = `
    .ev-protected, .pdf-area canvas, .img-viewer img {
      -webkit-user-select: none;
      -moz-user-select: none;
      user-select: none;
      -webkit-touch-callout: none;
    }
    #ev-security-overlay { display: none; }
  `;
  document.head.appendChild(style);

  // ── INIT ─────────────────────────────────────────────────────────
  document.addEventListener('DOMContentLoaded', createOverlay);

  // Expose API
  window.EduVaultSecurity = { applyBlur, removeBlur, isBlurred: () => isBlurred };
})();
