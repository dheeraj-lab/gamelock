let currentStatus = null;
let dailyQueue = [];
let activeProblem = null;
let arenaInitializedProblem = false;
let lastKnownSolvedCount = -1;

function showToast(msg, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = isError ? 'toast error' : 'toast';
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    el.classList.add('hidden');
  }, 3400);
}

function switchTab(tabId) {
  document.querySelectorAll('.seg-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === tabId);
  });
  document.querySelectorAll('.view').forEach(v => {
    v.classList.toggle('active', v.id === `tab-${tabId}`);
  });
  if (tabId === 'arena' && !arenaInitializedProblem && dailyQueue.length > 0) {
    const next = dailyQueue.find(p => !isDone(p)) || dailyQueue[0];
    openProblemInArena(next);
  }
}
window.switchTab = switchTab;

document.querySelectorAll('.seg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    switchTab(btn.dataset.tab);
  });
});

function getSlug(p) { return p.TitleSlug || p.titleSlug || ''; }
function getTitle(p) { return p.Title || p.title || ''; }
function getCategory(p) { return p.Category || p.category || 'DP'; }
function getDifficulty(p) { return p.Difficulty || p.difficulty || 'Medium'; }
function isRev(p) { return Boolean(p.IsRevision || p.isRevision); }
function isDone(p) { return Boolean(p.LeetCodeAcceptedOk); }

function checkIconHtml(done) {
  if (!done) return `<span class="check-circle"></span>`;
  return `<span class="check-circle checked"><svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>`;
}

async function triggerAutoSyncBurst() {
  const lbl = document.getElementById('auto-sync-label');
  if (lbl) lbl.textContent = 'Checking submission...';

  const res = await window.ironGate.syncSubmissions();
  await refreshStatus();

  if (lbl) {
    lbl.textContent = (res && res.unlockedNow) ? 'Unlocked' : 'Auto-verifies on Submit';
  }
}

async function initArenaWebview() {
  const preloadPath = await window.ironGate.getArenaPreloadPath();
  const arenaWv = document.getElementById('arena-webview');
  arenaWv.setAttribute('preload', `file:///${preloadPath.replace(/\\/g, '/')}`);

  arenaWv.addEventListener('ipc-message', (event) => {
    if (event.channel === 'arena-paste-blocked') {
      showToast('Paste disabled in Practice', true);
    } else if (event.channel === 'arena-accepted-detected') {
      // Instant check as soon as LeetCode displays "Accepted"!
      triggerAutoSyncBurst();
      setTimeout(triggerAutoSyncBurst, 2500);
    } else if (event.channel === 'arena-submit-triggered') {
      // Follow-up checks after Submit click while LeetCode runs test cases
      const lbl = document.getElementById('auto-sync-label');
      if (lbl) lbl.textContent = 'Waiting for Accepted...';
      setTimeout(triggerAutoSyncBurst, 3500);
      setTimeout(triggerAutoSyncBurst, 7500);
      setTimeout(triggerAutoSyncBurst, 12500);
    }
  });
}

window.ironGate.onPasteBlocked(() => showToast('Paste disabled in Practice', true));
window.ironGate.onNavigationBlocked(() => showToast('Solutions are hidden during lock', true));
window.ironGate.onGameIntercepted((info) => {
  showToast(`${info.processName} is locked`, true);
  switchTab('arena');
  if (!activeProblem && dailyQueue.length > 0) {
    openProblemInArena(dailyQueue.find(p => !isDone(p)) || dailyQueue[0]);
  }
});

async function openProblemInArena(prob) {
  arenaInitializedProblem = true;
  activeProblem = prob;
  const slug = getSlug(prob);
  document.getElementById('hud-problem-title').textContent = getTitle(prob);
  document.getElementById('hud-rev-pill').classList.toggle('hidden', !isRev(prob));

  await window.ironGate.startProblem(slug);

  const wv = document.getElementById('arena-webview');
  const targetUrl = `https://leetcode.com/problems/${slug}/description/`;
  if (!wv.getURL().toLowerCase().includes(`/problems/${slug.toLowerCase()}`)) {
    wv.loadURL(targetUrl);
  }

  renderProblemLists();
}

function renderProblemLists() {
  const dashList = document.getElementById('dashboard-queue-list');
  const sideList = document.getElementById('arena-problem-list');

  if (!dailyQueue || dailyQueue.length === 0) {
    dashList.innerHTML = `<div class="empty-row">Sync account to load problems</div>`;
    sideList.innerHTML = `<div class="empty-row">No problems</div>`;
    return;
  }

  dashList.innerHTML = '';
  sideList.innerHTML = '';

  dailyQueue.forEach((p) => {
    const slug = getSlug(p);
    const done = isDone(p);
    const rev = isRev(p);

    const row = document.createElement('div');
    row.className = `list-row clickable ${done ? 'done' : ''}`;
    row.innerHTML = `
      <div class="row-left">
        ${checkIconHtml(done)}
        <span class="row-title">${getTitle(p)}</span>
        ${rev ? `<span class="pill pill-amber">Rev</span>` : ''}
      </div>
      <div class="row-right">
        <span class="diff-label">${getCategory(p)} · ${getDifficulty(p)}</span>
      </div>
    `;
    row.addEventListener('click', () => {
      switchTab('arena');
      openProblemInArena(p);
    });
    dashList.appendChild(row);

    const sItem = document.createElement('div');
    const isActive = activeProblem && getSlug(activeProblem) === slug;
    sItem.className = `side-item ${isActive ? 'active' : ''}`;
    sItem.innerHTML = `
      ${checkIconHtml(done)}
      <span class="side-item-title">${getTitle(p)}</span>
      ${rev ? `<span class="pill pill-amber">R</span>` : ''}
    `;
    sItem.addEventListener('click', () => openProblemInArena(p));
    sideList.appendChild(sItem);
  });
}

async function refreshStatus() {
  const st = await window.ironGate.getStatus();
  if (!st || !st.ok) {
    document.getElementById('top-status-text').textContent = 'Offline';
    return;
  }

  currentStatus = st;
  document.getElementById('ist-clock').textContent = st.istNowIso !== 'UNVERIFIED'
    ? st.istNowIso.slice(11, 16)
    : '--:--';

  const solvedCount = st.solvedTodayCount || 0;
  if (lastKnownSolvedCount !== -1 && solvedCount > lastKnownSolvedCount) {
    if (solvedCount >= 5) {
      showToast('5 of 5 verified · Games unlocked until 1:30 AM');
    } else {
      showToast(`Verified ${solvedCount} of 5`);
      // Auto-advance to next unsolved problem in Practice!
      if (st.dailyProblems && st.dailyProblems.length === 5) {
        const nextPending = st.dailyProblems.find(p => !isDone(p));
        if (nextPending) openProblemInArena(nextPending);
      }
    }
  }
  lastKnownSolvedCount = solvedCount;

  const dot = document.getElementById('top-status-dot');
  const topText = document.getElementById('top-status-text');
  const headline = document.getElementById('status-headline');
  const subline = document.getElementById('status-subline');
  const heroBtn = document.getElementById('btn-hero-primary');

  const remaining = Math.max(0, 5 - solvedCount);

  if (!st.strictLockActive) {
    dot.className = 'dot dot-grace';
    topText.textContent = 'Setup';
    headline.textContent = 'Ready';
    subline.textContent = st.lockedGames && st.lockedGames.length > 0
      ? `${st.lockedGames.length} game selected`
      : 'Add Valorant to enable lock';
    heroBtn.disabled = false;
    heroBtn.textContent = 'Enable Lock';
    heroBtn.onclick = handleEnableLock;
  } else if (st.mode === 'UNLOCKED_SATURDAY') {
    dot.className = 'dot dot-open';
    topText.textContent = 'Saturday';
    headline.textContent = 'Unlocked';
    subline.textContent = 'Open all Saturday';
    heroBtn.disabled = true;
    heroBtn.textContent = 'Open';
  } else if (st.mode === 'UNLOCKED_CODING_UNTIL_0130') {
    dot.className = 'dot dot-open';
    topText.textContent = 'Open · 1:30 AM';
    headline.textContent = 'Unlocked';
    subline.textContent = 'Open until 1:30 AM';
    heroBtn.disabled = true;
    heroBtn.textContent = 'Unlocked';
  } else if (st.mode === 'GRACE_WAITING_MATCH_END') {
    dot.className = 'dot dot-grace';
    topText.textContent = 'In Match';
    headline.textContent = 'Finishing Match';
    subline.textContent = 'Locks automatically when match ends';
    heroBtn.disabled = true;
    heroBtn.textContent = 'In Match';
  } else {
    dot.className = 'dot dot-locked';
    topText.textContent = 'Locked';
    headline.textContent = 'Locked';
    subline.textContent = st.isAfterCutoffCurfew
      ? 'Curfew until 5:00 AM'
      : `${remaining} problem${remaining === 1 ? '' : 's'} remaining · Opens Saturday`;
    heroBtn.disabled = false;
    heroBtn.textContent = 'Start Practice';
    heroBtn.onclick = () => {
      switchTab('arena');
      if (!activeProblem && dailyQueue.length > 0) {
        openProblemInArena(dailyQueue.find(p => !isDone(p)) || dailyQueue[0]);
      }
    };
  }

  document.getElementById('nav-progress-badge').textContent = `${solvedCount}/5`;
  document.getElementById('stat-today-solved').textContent = `${solvedCount} of 5`;
  const arenaSolvedPill = document.getElementById('arena-solved-pill');
  if (arenaSolvedPill) arenaSolvedPill.textContent = `${solvedCount} of 5`;

  const lcInput = document.getElementById('input-lc-username');
  const saveBtn = document.getElementById('btn-save-username');
  if (st.leetCodeUsername && document.activeElement !== lcInput) {
    lcInput.value = st.leetCodeUsername;
  }
  if (st.strictLockActive && st.leetCodeUsername) {
    lcInput.disabled = true;
    saveBtn.classList.add('hidden');
  } else {
    lcInput.disabled = false;
    saveBtn.classList.remove('hidden');
  }

  const gamesContainer = document.getElementById('locked-games-list');
  if (st.lockedGames && st.lockedGames.length > 0) {
    gamesContainer.innerHTML = st.lockedGames
      .map(
        g => `
        <div class="list-row">
          <div class="row-left">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#a1a1aa" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
            <span class="row-title">${g.Name}</span>
          </div>
          <div class="row-right">
            <span class="diff-label">${(g.ExecutablePaths || []).length} binaries</span>
          </div>
        </div>
      `
      )
      .join('');
  }

  if (st.dailyProblems && st.dailyProblems.length === 5) {
    dailyQueue = st.dailyProblems;
    if (activeProblem) {
      const updated = dailyQueue.find(p => getSlug(p) === getSlug(activeProblem));
      if (updated) activeProblem = updated;
    }
    renderProblemLists();
  }
}

async function handleEnableLock() {
  const confirmed = window.confirm('Enable permanent lock? Games will only open on Saturday or after solving 5 problems.');
  if (!confirmed) return;

  const res = await window.ironGate.activateStrictLock();
  if (res.ok) {
    showToast('Lock enabled');
    await syncLeetCodeAndQueue();
    await refreshStatus();
  } else {
    showToast(res.error, true);
  }
}

document.getElementById('btn-add-valorant').addEventListener('click', async () => {
  const res = await window.ironGate.addGame({ name: 'VALORANT', isValorant: true, executablePaths: [] });
  if (res.ok) {
    showToast('VALORANT added');
    await refreshStatus();
  } else {
    showToast(res.error || 'Could not detect VALORANT', true);
  }
});

document.getElementById('btn-pick-exe').addEventListener('click', async () => {
  const pick = await window.ironGate.pickGameFiles(false);
  if (pick.canceled || !pick.paths.length) return;
  const gameName = pick.paths[0].split('\\').pop().replace(/\.exe$/i, '');
  const res = await window.ironGate.addGame({ name: gameName, isValorant: false, executablePaths: pick.paths });
  if (res.ok) {
    showToast(`${gameName} added`);
    await refreshStatus();
  } else {
    showToast(res.error, true);
  }
});

document.getElementById('btn-pick-folder').addEventListener('click', async () => {
  const pick = await window.ironGate.pickGameFiles(true);
  if (pick.canceled || !pick.paths.length) return;
  const folderName = pick.paths[0].split('\\').filter(Boolean).pop();
  const res = await window.ironGate.addGame({ name: folderName, isValorant: false, executablePaths: pick.paths });
  if (res.ok) {
    showToast(`${folderName} added`);
    await refreshStatus();
  } else {
    showToast(res.error, true);
  }
});

document.getElementById('btn-save-username').addEventListener('click', async () => {
  const val = document.getElementById('input-lc-username').value.trim();
  if (!val) return showToast('Enter username', true);
  const res = await window.ironGate.configure({ leetCodeUsername: val });
  if (res.ok) {
    showToast('Saved');
    await syncLeetCodeAndQueue();
  } else {
    showToast(res.error, true);
  }
});

async function syncLeetCodeAndQueue() {
  try {
    const sync = await window.ironGate.syncAndBuildQueue();
    if (sync && sync.ok) {
      document.getElementById('stat-dp-solved').textContent = `${sync.solvedDpCount}/${sync.totalDpProblems} DP`;
      document.getElementById('login-sync-status').textContent = sync.isSignedIn
        ? `@${sync.detectedUsername} · ${sync.solvedDpCount}/${sync.totalDpProblems} DP`
        : '';

      if (sync.dailyQueue && sync.dailyQueue.length === 5) {
        dailyQueue = sync.dailyQueue;
        renderProblemLists();
      }
      await refreshStatus();
    }
  } catch (e) {
    showToast(e.message, true);
  }
}

document.getElementById('btn-sync-top').addEventListener('click', async () => {
  await triggerAutoSyncBurst();
  await syncLeetCodeAndQueue();
});
document.getElementById('btn-rebuild-queue').addEventListener('click', async () => {
  await triggerAutoSyncBurst();
});
document.getElementById('btn-sync-accounts').addEventListener('click', async () => {
  await syncLeetCodeAndQueue();
  showToast('Synced');
});

const btnLc = document.getElementById('btn-open-lc-login');
const btnSt = document.getElementById('btn-open-striver');
btnLc.addEventListener('click', () => {
  btnLc.classList.add('active');
  btnSt.classList.remove('active');
  document.getElementById('accounts-webview').loadURL('https://leetcode.com/problemset/');
});
btnSt.addEventListener('click', () => {
  btnSt.classList.add('active');
  btnLc.classList.remove('active');
  document.getElementById('accounts-webview').loadURL('https://takeuforward.org/strivers-a2z-dsa-course/strivers-a2z-dsa-course-sheet-2');
});

(async function boot() {
  await initArenaWebview();
  await refreshStatus();
  await syncLeetCodeAndQueue();
  await triggerAutoSyncBurst();
  setInterval(refreshStatus, 2500);
})();
