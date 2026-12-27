/* ==========================================================================
   EMI Manager — 1-Click GitHub OTA Updater
   • Places "App Version + Check for Update" directly inside ⚙️ -> Cloud Sync
     right below "📋 2-Minute Google Sheet Setup (Copy Code.gs)"
   • Calls notifyAppReady() on boot to prevent automatic rollback
   • Primary GitHub Pages + jsDelivr CDN mirror fallback + SHA-256 checksum
   ========================================================================== */

(function () {
  'use strict';

  const APP_NAME = 'EMI Manager';
  const PAGES_BASE = 'https://alphaautomobiless.github.io/emi-manager';
  const CDN_BASE = 'https://cdn.jsdelivr.net/gh/alphaautomobiless/emi-manager@gh-pages';
  const FALLBACK_VER = '1.0.0';

  function getPlugins() {
    return (window.Capacitor && window.Capacitor.Plugins) || {};
  }

  function getUpdater() {
    return getPlugins().CapacitorUpdater || null;
  }

  function isNewer(remoteVer, localVer) {
    const a = String(remoteVer || '0').replace(/^v/i, '').split('.').map(Number);
    const b = String(localVer || '0').replace(/^v/i, '').split('.').map(Number);
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
      const av = a[i] || 0;
      const bv = b[i] || 0;
      if (av > bv) return true;
      if (av < bv) return false;
    }
    return false;
  }

  let installedVer = FALLBACK_VER;
  let updateAvailableVer = '';
  let isChecking = false;

  function showToast(msg, type) {
    let el = document.getElementById('emi-ota-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'emi-ota-toast';
      document.body.appendChild(el);
    }
    el.className = 'emi-ota-toast ' + (type || 'info');
    el.textContent = msg;
    el.style.opacity = '1';
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.style.opacity = '0'; }, 3800);
  }

  function setStatusText(msg) {
    const el = document.getElementById('emi-ota-status');
    if (el) el.textContent = msg;
  }

  function refreshUI() {
    const vEl = document.getElementById('emi-ota-ver');
    if (vEl) vEl.textContent = 'Installed: v' + installedVer;

    document.querySelectorAll('.emi-ota-dot-indicator').forEach((dot) => {
      dot.style.display = updateAvailableVer ? 'block' : 'none';
    });

    const badge = document.getElementById('emi-ota-badge');
    if (badge) {
      if (updateAvailableVer) {
        badge.textContent = 'v' + updateAvailableVer + ' Ready';
        badge.className = 'emi-ota-badge ready';
      } else {
        badge.textContent = 'Up to Date';
        badge.className = 'emi-ota-badge';
      }
    }
  }

  async function detectInstalledVersion() {
    const Updater = getUpdater();
    if (Updater && typeof Updater.current === 'function') {
      try {
        const cur = await Updater.current();
        if (cur && cur.bundle && cur.bundle.id && cur.bundle.id !== 'builtin' && cur.bundle.version) {
          installedVer = String(cur.bundle.version).replace(/^v/i, '');
          refreshUI();
          return installedVer;
        }
      } catch (_) {}
    }
    try {
      const res = await fetch('app-version.json?t=' + Date.now(), { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        if (data && data.version) installedVer = String(data.version).replace(/^v/i, '');
      }
    } catch (_) {}
    refreshUI();
    return installedVer;
  }

  async function fetchRemoteManifest() {
    const urls = [
      `${PAGES_BASE}/ota/version.json?cb=${Date.now()}`,
      `${CDN_BASE}/ota/version.json?cb=${Date.now()}`
    ];
    let lastErr = null;
    for (const u of urls) {
      try {
        const res = await fetch(u, { cache: 'no-store' });
        if (res.ok) {
          const json = await res.json();
          if (json && json.version && json.url) return json;
        }
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error('Could not reach update server');
  }

  async function checkForUpdate(isManual) {
    if (isChecking) return;
    isChecking = true;
    const btn = document.getElementById('emi-ota-check-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = '⏳ Checking...';
    }

    try {
      await detectInstalledVersion();
      if (isManual) setStatusText('Checking GitHub for latest version...');

      const remote = await fetchRemoteManifest();
      const remoteVer = String(remote.version).replace(/^v/i, '');

      if (!isNewer(remoteVer, installedVer)) {
        updateAvailableVer = '';
        refreshUI();
        setStatusText(`Already up to date (v${installedVer})`);
        if (isManual) showToast(`✅ Already up to date (v${installedVer})`, 'success');
        return;
      }

      updateAvailableVer = remoteVer;
      refreshUI();

      const Updater = getUpdater();
      if (!Updater || typeof Updater.download !== 'function') {
        setStatusText(`New web version v${remoteVer} available`);
        if (isManual) {
          showToast(`🔄 Reloading v${remoteVer}...`, 'info');
          setTimeout(() => window.location.reload(true), 700);
        }
        return;
      }

      if (!isManual) {
        setStatusText(`v${remoteVer} ready — tap Check for Update to install`);
        return;
      }

      setStatusText(`⬇️ Downloading v${remoteVer}...`);
      showToast(`⬇️ Downloading v${remoteVer}...`, 'info');

      const primaryUrl = String(remote.url).split('?')[0];
      const mirrorUrl = String(remote.rawUrl || '').trim() ||
        `${CDN_BASE}/ota/bundle-${remoteVer}.zip`;

      const dlOpts = (u) => {
        const o = { url: u, version: remoteVer };
        if (remote.checksum) o.checksum = String(remote.checksum).trim();
        return o;
      };

      let bundle = null;
      try {
        bundle = await Updater.download(dlOpts(primaryUrl));
      } catch (_) {
        setStatusText(`🔄 Retrying v${remoteVer} via fast CDN mirror...`);
        await new Promise((r) => setTimeout(r, 1000));
        bundle = await Updater.download(dlOpts(mirrorUrl));
      }

      if (!bundle || !bundle.id) throw new Error('Downloaded bundle is invalid');

      setStatusText(`🔄 Installing v${remoteVer}...`);
      showToast(`✅ Installed v${remoteVer}! Reloading...`, 'success');
      await Updater.set({ id: bundle.id });
    } catch (err) {
      const msg = (err && err.message) ? err.message : String(err || 'Update failed');
      setStatusText('❌ ' + msg);
      if (isManual) showToast('❌ Update error: ' + msg, 'error');
    } finally {
      isChecking = false;
      if (btn) {
        btn.disabled = false;
        btn.textContent = '🔄 Check for Update';
      }
    }
  }

  function injectStyles() {
    if (document.getElementById('emi-ota-styles')) return;
    const style = document.createElement('style');
    style.id = 'emi-ota-styles';
    style.textContent = `
      .emi-ota-cloud-card {
        background: rgba(15, 23, 42, 0.72);
        border: 1px solid rgba(148, 163, 184, 0.28);
        border-radius: 16px;
        padding: 14px;
        margin-top: 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        font-family: system-ui, -apple-system, sans-serif;
        color: #f8fafc;
        box-sizing: border-box;
      }
      .emi-ota-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .emi-ota-title-line { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
      .emi-ota-title { font-size: 14.5px; font-weight: 800; color: #f8fafc; }
      .emi-ota-sub { font-size: 12.5px; color: #94a3b8; margin-top: 3px; font-weight: 600; }
      .emi-ota-badge {
        font-size: 10.5px; font-weight: 700; padding: 2px 9px;
        border-radius: 999px; background: rgba(30, 41, 59, 0.9);
        border: 1px solid rgba(148, 163, 184, 0.35); color: #cbd5e1;
      }
      .emi-ota-badge.ready {
        background: rgba(34, 197, 94, 0.18);
        border-color: rgba(34, 197, 94, 0.55);
        color: #86efac;
      }
      .emi-ota-btn {
        border: none; background: #2563eb; color: #ffffff;
        border-radius: 10px; padding: 10px 13px; font-size: 12.5px; font-weight: 800;
        cursor: pointer; white-space: nowrap; flex-shrink: 0;
      }
      .emi-ota-btn:active { transform: scale(0.97); }
      .emi-ota-btn:disabled { opacity: .65; }
      .emi-ota-status {
        padding: 9px 11px; border-radius: 10px;
        background: rgba(15, 23, 42, 0.65);
        border: 1px solid rgba(148, 163, 184, 0.22);
        color: #cbd5e1; font-size: 12px; font-weight: 600;
      }
      .emi-ota-dot-indicator {
        display: none; position: absolute; top: 4px; right: 4px;
        width: 9px; height: 9px; border-radius: 999px;
        background: #22c55e; border: 2px solid #0f172a;
        pointer-events: none;
      }
      .emi-ota-toast {
        position: fixed; top: 18px; left: 50%; transform: translateX(-50%);
        z-index: 99999; max-width: 90vw; padding: 10px 16px; border-radius: 12px;
        font-family: system-ui, sans-serif; font-size: 13px; font-weight: 700;
        color: #fff; background: #0f172a; border: 1px solid #334155;
        box-shadow: 0 10px 25px rgba(0,0,0,.45);
        transition: opacity .25s ease; pointer-events: none; opacity: 0; text-align: center;
      }
      .emi-ota-toast.success { background: #065f46; border-color: #22c55e; }
      .emi-ota-toast.error { background: #991b1b; border-color: #ef4444; }
    `;
    document.head.appendChild(style);
  }

  function findCloudSyncInsertionAnchor() {
    // 1. Primary: find "2-Minute Google Sheet Setup (Copy Code.gs)" inside Cloud Login & Auto-Backup
    const summaries = document.querySelectorAll('summary, details');
    for (const el of summaries) {
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (/2-minute\s+google\s+sheet\s+setup|copy\s+code\.gs/i.test(txt)) {
        const detailsEl = el.tagName === 'DETAILS' ? el : (el.closest('details') || el);
        const parentCard = detailsEl.parentElement;
        // Place cleanly right below the Google Drive Auto-Sync card (or right under the <details> block)
        if (
          parentCard &&
          parentCard.parentElement &&
          /google\s+drive\s+auto-sync/i.test(parentCard.textContent || '') &&
          /gmail\s+account\s+login/i.test(parentCard.parentElement.textContent || '')
        ) {
          return { mode: 'after', el: parentCard };
        }
        return { mode: 'after', el: detailsEl };
      }
    }

    // 2. Fallback: find "Cloud Login & Auto-Backup" modal header
    const headings = document.querySelectorAll('h1, h2, h3, h4, div');
    for (const h of headings) {
      if (h.children.length > 2) continue;
      const txt = (h.textContent || '').trim();
      if (txt.length <= 45 && /cloud\s+login\s*&\s*auto-backup/i.test(txt)) {
        const modal = h.closest('[id*="cloud" i], [class*="modal" i]') || h.parentElement;
        if (modal) {
          const body = modal.querySelector('.modal-body, [class*="body" i]');
          if (body) return { mode: 'append', el: body };
        }
      }
    }
    return null;
  }

  function attachStatusDots() {
    if (document.querySelector('.emi-ota-dot-indicator')) return;
    const buttons = document.querySelectorAll('button, [role="button"]');
    for (const b of buttons) {
      const id = (b.id || '').toLowerCase();
      const meta = ((b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '') + ' ' + (b.textContent || '')).toLowerCase();
      if (id.includes('setting') || id.includes('menu') || meta.includes('settings') || meta.includes('cloud sync')) {
        if (getComputedStyle(b).position === 'static') b.style.position = 'relative';
        const dot = document.createElement('span');
        dot.className = 'emi-ota-dot-indicator';
        b.appendChild(dot);
        b.addEventListener('click', () => setTimeout(() => { tryEmbedInCloudSync(); detectInstalledVersion(); }, 120));
      }
    }
  }

  function tryEmbedInCloudSync() {
    const oldFab = document.getElementById('emi-ota-fab');
    if (oldFab) oldFab.remove();
    const oldBackdrop = document.getElementById('emi-ota-backdrop');
    if (oldBackdrop) oldBackdrop.remove();

    attachStatusDots();

    if (document.getElementById('emi-ota-settings-card')) return true;
    const anchor = findCloudSyncInsertionAnchor();
    if (!anchor || !anchor.el) return false;

    const card = document.createElement('div');
    card.id = 'emi-ota-settings-card';
    card.className = 'emi-ota-cloud-card';
    card.innerHTML = `
      <div class="emi-ota-row">
        <div style="min-width:0;">
          <div class="emi-ota-title-line">
            <span class="emi-ota-title">📱 App Version</span>
            <span id="emi-ota-badge" class="emi-ota-badge">Up to Date</span>
          </div>
          <div id="emi-ota-ver" class="emi-ota-sub">Installed: v${installedVer}</div>
        </div>
        <button id="emi-ota-check-btn" type="button" class="emi-ota-btn">🔄 Check for Update</button>
      </div>
      <div id="emi-ota-status" class="emi-ota-status">${APP_NAME} — Pull latest GitHub edits in 1 tap.</div>
    `;

    if (anchor.mode === 'after') {
      anchor.el.insertAdjacentElement('afterend', card);
    } else {
      anchor.el.appendChild(card);
    }

    document.getElementById('emi-ota-check-btn').addEventListener('click', () => checkForUpdate(true));
    refreshUI();
    return true;
  }

  async function boot() {
    const Updater = getUpdater();
    if (Updater && typeof Updater.notifyAppReady === 'function') {
      try { await Updater.notifyAppReady(); } catch (_) {}
    }

    injectStyles();
    tryEmbedInCloudSync();
    await detectInstalledVersion();

    let obsTimer = null;
    const obs = new MutationObserver(() => {
      clearTimeout(obsTimer);
      obsTimer = setTimeout(tryEmbedInCloudSync, 150);
    });
    if (document.body) obs.observe(document.body, { childList: true, subtree: true });

    const CapApp = getPlugins().App;
    if (CapApp && typeof CapApp.addListener === 'function') {
      CapApp.addListener('backButton', ({ canGoBack }) => {
        if (canGoBack) window.history.back();
        else if (typeof CapApp.minimizeApp === 'function') CapApp.minimizeApp();
      });
    }

    setTimeout(() => checkForUpdate(false), 3000);
  }

  window.EmiUpdater = { check: () => checkForUpdate(true), embed: tryEmbedInCloudSync };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
