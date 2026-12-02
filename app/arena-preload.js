const { ipcRenderer } = require('electron');

let authenticKeystrokes = 0;
let blockedPasteCount = 0;
let activeCodingSeconds = 0;
let lastKeystrokeEpochMs = 0;
let tokenBuffer = '';
const uniqueTokens = new Set();

function isOnProblemPage() {
  return /leetcode\.com\/problems\//i.test(window.location.href);
}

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

window.addEventListener('keydown', (e) => {
  if (!isOnProblemPage()) return;
  if (e.repeat) return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  const key = e.key || '';
  const ignored = [
    'Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Tab', 'Escape',
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
    'Home', 'End', 'PageUp', 'PageDown', 'Insert', 'NumLock'
  ];
  if (ignored.includes(key) || key.startsWith('F')) return;

  const inEditor =
    (document.activeElement &&
      document.activeElement.closest &&
      document.activeElement.closest('.monaco-editor, [data-mode-id], textarea')) ||
    key.length === 1 ||
    key === 'Enter' ||
    key === 'Backspace';

  if (!inEditor) return;

  authenticKeystrokes++;
  lastKeystrokeEpochMs = Date.now();

  if (/^[a-zA-Z0-9_]$/.test(key)) {
    tokenBuffer += key;
    if (tokenBuffer.length >= 2) {
      uniqueTokens.add(tokenBuffer.slice(0, 16));
    }
  } else {
    if (tokenBuffer.length >= 1) {
      uniqueTokens.add(tokenBuffer);
      tokenBuffer = '';
    }
    if (/^[+\-*/%=<>!&|[\]{}()]$/.test(key)) {
      uniqueTokens.add('op_' + key);
    }
  }
}, true);

setInterval(() => {
  if (!isOnProblemPage()) return;
  if (Date.now() - lastKeystrokeEpochMs < 25000) {
    activeCodingSeconds++;
  }

  ipcRenderer.sendToHost('arena-telemetry', {
    url: window.location.href,
    authenticKeystrokes,
    uniqueTokenCount: uniqueTokens.size,
    activeCodingSeconds,
    blockedPasteCount
  });
}, 1000);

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
}, 1200);

ipcRenderer.on('reset-problem-telemetry', () => {
  authenticKeystrokes = 0;
  blockedPasteCount = 0;
  activeCodingSeconds = 0;
  lastKeystrokeEpochMs = 0;
  tokenBuffer = '';
  uniqueTokens.clear();
});
