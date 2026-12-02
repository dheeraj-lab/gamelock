const { ipcRenderer } = require('electron');

let blockedPasteCount = 0;
let lastNotifiedAcceptedText = '';

function isOnProblemPage() {
  return /leetcode\.com\/problems\//i.test(window.location.href);
}

// Block external paste & drag-drop inside LeetCode problem pages
window.addEventListener('paste', (e) => {
  if (!isOnProblemPage()) return;
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();
  blockedPasteCount++;
  ipcRenderer.sendToHost('arena-paste-blocked', { blockedPasteCount });
}, true);

window.addEventListener('drop', (e) => {
  if (!isOnProblemPage()) return;
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();
  blockedPasteCount++;
  ipcRenderer.sendToHost('arena-paste-blocked', { blockedPasteCount });
}, true);

window.addEventListener('contextmenu', (e) => {
  if (!isOnProblemPage()) return;
  const inEditor = e.target && e.target.closest && e.target.closest('.monaco-editor, textarea, [contenteditable="true"]');
  if (inEditor) {
    e.preventDefault();
    e.stopPropagation();
  }
}, true);

// Detect Submit button click or Ctrl+Enter shortcut to trigger rapid background sync
window.addEventListener('click', (e) => {
  if (!isOnProblemPage()) return;
  const btn = e.target && e.target.closest && e.target.closest('button, [data-e2e-locator="console-submit-button"]');
  if (btn) {
    const label = (btn.textContent || '').trim().toLowerCase();
    const locator = btn.getAttribute('data-e2e-locator') || '';
    if (label === 'submit' || locator === 'console-submit-button') {
      lastNotifiedAcceptedText = '';
      ipcRenderer.sendToHost('arena-submit-triggered');
    }
  }
}, true);

window.addEventListener('keydown', (e) => {
  if (!isOnProblemPage()) return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    lastNotifiedAcceptedText = '';
    ipcRenderer.sendToHost('arena-submit-triggered');
  }
}, true);

// Watch DOM for LeetCode's green "Accepted" submission verdict
function checkAcceptedVerdict() {
  if (!isOnProblemPage()) return;
  const verdictEl = document.querySelector('[data-e2e-locator="submission-result"]');
  if (verdictEl) {
    const txt = (verdictEl.textContent || '').trim();
    if (/^accepted$/i.test(txt) && lastNotifiedAcceptedText !== window.location.href + '::Accepted') {
      lastNotifiedAcceptedText = window.location.href + '::Accepted';
      ipcRenderer.sendToHost('arena-accepted-detected');
    }
  }
}

function injectSpoilerShieldCss() {
  if (!window.location.hostname.includes('leetcode.com')) return;
  if (document.getElementById('irongate-anticheat-style')) return;
  const style = document.createElement('style');
  style.id = 'irongate-anticheat-style';
  style.textContent = `
    #solutions_tab,
    #editorial_tab,
    [data-layout-path*="solutions"],
    [data-layout-path*="editorial"],
    a[href*="/solutions"],
    a[href*="/editorial"] {
      display: none !important;
      pointer-events: none !important;
    }
  `;
  (document.head || document.documentElement).appendChild(style);
}

function hideDynamicSpoilerTabs() {
  if (!isOnProblemPage()) return;
  const tabs = document.querySelectorAll('.flexlayout__tab_button, [role="tab"]');
  tabs.forEach((tab) => {
    const txt = (tab.textContent || '').trim().toLowerCase();
    if (txt === 'editorial' || txt === 'solutions') {
      tab.style.setProperty('display', 'none', 'important');
    }
  });
}

window.addEventListener('DOMContentLoaded', () => {
  injectSpoilerShieldCss();
  hideDynamicSpoilerTabs();
});

setInterval(() => {
  injectSpoilerShieldCss();
  hideDynamicSpoilerTabs();
  checkAcceptedVerdict();
}, 1000);
