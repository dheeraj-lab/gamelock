let currentStatus = null;
let dailyQueue = [];
let activeProblem = null;
let arenaInitializedProblem = false;
let lastKnownSolvedCount = -1;
let currentArenaMode = 'code'; // 'code' | 'video'
let loadedVideoSlug = '';
let videoWatchedLocal = {};
let videoSyncCounter = 0;
let availableTopics = [];
let settingsDirty = false;
let draftSelectedTopics = [];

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
  if (tabId === 'settings' && currentStatus) {
    settingsDirty = false;
    syncSettingsFormFromStatus(currentStatus);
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
function getCategory(p) { return p.Category || p.category || 'DSA'; }
function getDifficulty(p) { return p.Difficulty || p.difficulty || 'Medium'; }
function isRev(p) { return Boolean(p.IsRevision || p.isRevision); }
function isVideoRequired() { return currentStatus ? Boolean(currentStatus.requireVideoWatch) : true; }
function getRequiredVideoSecs() { return (currentStatus && currentStatus.requiredVideoSeconds) ? currentStatus.requiredVideoSeconds : 300; }
function isVideoDone(p) { return !isVideoRequired() || Boolean(p.VideoWatchedOk); }
function isDone(p) { return Boolean(p.LeetCodeAcceptedOk) && isVideoDone(p); }

function formatMmSs(secs) {
  const s = Math.max(0, Math.floor(secs || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

function updateVideoStatusPill() {
  const pill = document.getElementById('video-status-pill');
  if (!pill) return;
  if (!isVideoRequired()) {
    pill.classList.add('hidden');
    return;
  }
  pill.classList.remove('hidden');
  if (!activeProblem) {
    pill.className = 'pill pill-amber';
    pill.textContent = `Video 0:00 / ${formatMmSs(getRequiredVideoSecs())}`;
    return;
  }
  const slug = getSlug(activeProblem);
  const reqSecs = getRequiredVideoSecs();
  const watched = Math.max(activeProblem.VideoWatchedSeconds || 0, videoWatchedLocal[slug] || 0);
  if (activeProblem.VideoWatchedOk || watched >= reqSecs) {
    pill.className = 'pill pill-green';
    pill.textContent = 'Video ✓';
  } else {
    pill.className = 'pill pill-amber';
    pill.textContent = `Video ${formatMmSs(watched)} / ${formatMmSs(reqSecs)}`;
  }
}

function setArenaMode(mode) {
  currentArenaMode = mode;
  const btnCode = document.getElementById('btn-arena-code');
  const btnVideo = document.getElementById('btn-arena-video');
  const arenaWv = document.getElementById('arena-webview');
  const videoWv = document.getElementById('video-webview');

  if (btnCode) btnCode.classList.toggle('active', mode === 'code');
  if (btnVideo) btnVideo.classList.toggle('active', mode === 'video');
  if (arenaWv) arenaWv.classList.toggle('hidden', mode !== 'code');
  if (videoWv) videoWv.classList.toggle('hidden', mode !== 'video');

  if (mode === 'video' && activeProblem) {
    const slug = getSlug(activeProblem);
    if (loadedVideoSlug !== slug && videoWv) {
      loadedVideoSlug = slug;
      const query = encodeURIComponent(`${getTitle(activeProblem)} leetcode explanation`);
      videoWv.loadURL(`https://www.youtube.com/results?search_query=${query}`);
    }
  }
}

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
      const info = event.args && event.args[0];
      showToast((info && info.reason) || 'External paste blocked — only in-app copy/paste allowed', true);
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

  const videoPreloadPath = await window.ironGate.getVideoPreloadPath();
  const videoWv = document.getElementById('video-webview');
  if (videoWv) {
    videoWv.setAttribute('preload', `file:///${videoPreloadPath.replace(/\\/g, '/')}`);
    videoWv.addEventListener('ipc-message', async (event) => {
      if (event.channel !== 'video-watch-tick' || !activeProblem || currentArenaMode !== 'video') return;
      const payload = (event.args && event.args[0]) || {};
      const slug = getSlug(activeProblem);
      const reqSecs = getRequiredVideoSecs();
      const prev = Math.max(activeProblem.VideoWatchedSeconds || 0, videoWatchedLocal[slug] || 0);
      const nextSecs = prev + (payload.delta || 0);
      videoWatchedLocal[slug] = nextSecs;

      const shortVideoTarget = (payload.duration && payload.duration > 30 && payload.duration < reqSecs)
        ? Math.floor(payload.duration * 0.8)
        : reqSecs;
      const justCompleted = !activeProblem.VideoWatchedOk && (
        nextSecs >= shortVideoTarget ||
        (payload.ended && nextSecs >= Math.min(30, shortVideoTarget))
      );

      updateVideoStatusPill();
      videoSyncCounter++;
      if (justCompleted || videoSyncCounter % 5 === 0) {
        const res = await window.ironGate.reportVideoProgress({
          titleSlug: slug,
          watchedSeconds: nextSecs,
          completed: justCompleted
        });
        if (res && res.ok) {
          activeProblem.VideoWatchedSeconds = res.videoWatchedSeconds;
          activeProblem.VideoWatchedOk = res.videoWatchedOk;
          updateVideoStatusPill();
          if (justCompleted) {
            showToast(`Video verified for ${getTitle(activeProblem)}`);
            await refreshStatus();
          }
        }
      }
    });
  }

  const btnCode = document.getElementById('btn-arena-code');
  const btnVideo = document.getElementById('btn-arena-video');
  if (btnCode) btnCode.addEventListener('click', () => setArenaMode('code'));
  if (btnVideo) btnVideo.addEventListener('click', () => setArenaMode('video'));
}

window.ironGate.onPasteBlocked((reason) => showToast(reason || 'External paste blocked — only in-app copy/paste allowed', true));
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

  updateVideoStatusPill();
  if (currentArenaMode === 'video') {
    setArenaMode('video');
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

    const needsVideo = Boolean(p.LeetCodeAcceptedOk) && !isVideoDone(p);
    const row = document.createElement('div');
    row.className = `list-row clickable ${done ? 'done' : ''}`;
    row.innerHTML = `
      <div class="row-left">
        ${checkIconHtml(done)}
        <span class="row-title">${getTitle(p)}</span>
        ${rev ? `<span class="pill pill-amber">Rev</span>` : ''}
        ${needsVideo ? `<span class="pill pill-amber">Watch Video</span>` : ''}
      </div>
      <div class="row-right">
        <span class="diff-label">${getCategory(p)} · ${getDifficulty(p)}</span>
      </div>
    `;
    row.addEventListener('click', () => {
      switchTab('arena');
      openProblemInArena(p);
      if (needsVideo) setArenaMode('video');
    });
    dashList.appendChild(row);

    const sItem = document.createElement('div');
    const isActive = activeProblem && getSlug(activeProblem) === slug;
    sItem.className = `side-item ${isActive ? 'active' : ''}`;
    sItem.innerHTML = `
      ${checkIconHtml(done)}
      <span class="side-item-title">${getTitle(p)}</span>
      ${needsVideo ? `<span class="pill pill-amber">Vid</span>` : (rev ? `<span class="pill pill-amber">R</span>` : '')}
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
  const clockEl = document.getElementById('ist-clock');
  clockEl.textContent = st.istNowIso !== 'UNVERIFIED'
    ? st.istNowIso.slice(11, 16)
    : '--:--';
  clockEl.title = st.istNowIso !== 'UNVERIFIED'
    ? `Server IST: ${st.istNowIso} (${st.timeSource})`
    : 'Offline';

  const dailyTarget = Math.max(1, Math.min(10, Number(st.dailyTarget) || 5));
  const solvedCount = st.solvedTodayCount || 0;
  if (lastKnownSolvedCount !== -1 && solvedCount > lastKnownSolvedCount) {
    if (solvedCount >= dailyTarget) {
      showToast(`${dailyTarget} of ${dailyTarget} verified · Games unlocked until ${st.unlockedUntilIst || '24h'}`);
    } else {
      showToast(`Verified ${solvedCount} of ${dailyTarget}`);
      // Auto-advance to next unsolved problem in Practice!
      if (st.dailyProblems && st.dailyProblems.length === dailyTarget) {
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

  const remaining = Math.max(0, dailyTarget - solvedCount);
  const freeDays = Array.isArray(st.freeDays) ? st.freeDays : ['Saturday'];
  const freeDaysShort = freeDays.length > 0
    ? freeDays.map(d => d.slice(0, 3)).join(', ')
    : 'None';
  const canCustomize = Boolean(st.canCustomize);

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
  } else if (st.mode === 'UNLOCKED_FREE_DAY' || st.mode === 'UNLOCKED_SATURDAY') {
    dot.className = 'dot dot-open';
    topText.textContent = st.dayOfWeek || 'Free Day';
    headline.textContent = 'Unlocked';
    subline.textContent = `Open all ${st.dayOfWeek || 'Free Day'} · You can customize games & days`;
    heroBtn.disabled = true;
    heroBtn.textContent = 'Open';
  } else if (st.mode === 'UNLOCKED_CODING_UNTIL_0500' || st.mode === 'UNLOCKED_CODING_UNTIL_0130') {
    dot.className = 'dot dot-open';
    topText.textContent = 'Unlocked';
    headline.textContent = 'Unlocked';
    subline.textContent = st.unlockedUntilIst
      ? `Open until ${st.unlockedUntilIst} IST`
      : 'Open for 24 hours';
    heroBtn.disabled = true;
    heroBtn.textContent = 'Unlocked';
  } else if (st.mode === 'GRACE_WAITING_MATCH_END') {
    dot.className = 'dot dot-grace';
    topText.textContent = 'Game Open';
    headline.textContent = 'Unlocked While Open';
    let graceLine = 'Game stays open · locks automatically after you exit';
    if (st.graceStartedUnixUtc && st.serverNowUnixUtc) {
      const mins = Math.max(0, Math.floor((st.serverNowUnixUtc - st.graceStartedUnixUtc) / 60));
      graceLine = `Game open (${mins}m after cutoff) · locks after you exit`;
    }
    subline.textContent = graceLine;
    heroBtn.disabled = true;
    heroBtn.textContent = 'Game Open';
  } else {
    dot.className = 'dot dot-locked';
    topText.textContent = 'Locked';
    headline.textContent = 'Locked';
    subline.textContent = `${remaining} problem${remaining === 1 ? '' : 's'} remaining · Free days: ${freeDaysShort}`;
    heroBtn.disabled = false;
    heroBtn.textContent = 'Start Practice';
    heroBtn.onclick = () => {
      switchTab('arena');
      if (!activeProblem && dailyQueue.length > 0) {
        openProblemInArena(dailyQueue.find(p => !isDone(p)) || dailyQueue[0]);
      }
    };
  }

  document.getElementById('nav-progress-badge').textContent = `${solvedCount}/${dailyTarget}`;
  document.getElementById('stat-today-solved').textContent = `${solvedCount} of ${dailyTarget}`;
  const arenaSolvedPill = document.getElementById('arena-solved-pill');
  if (arenaSolvedPill) arenaSolvedPill.textContent = `${solvedCount} of ${dailyTarget}`;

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
            ${canCustomize ? `<button class="btn-remove-game" data-game-id="${g.Id}" data-game-name="${g.Name}">Remove</button>` : ''}
          </div>
        </div>
      `
      )
      .join('');

    if (canCustomize) {
      gamesContainer.querySelectorAll('.btn-remove-game').forEach(btn => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.gameId;
          const name = btn.dataset.gameName;
          const res = await window.ironGate.removeGame({ id, name });
          if (res && res.ok) {
            showToast(`${name} removed`);
            await refreshStatus();
          } else {
            showToast((res && res.error) || 'Could not remove game', true);
          }
        });
      });
    }
  } else {
    gamesContainer.innerHTML = `<div class="empty-row">No games selected</div>`;
  }

  const customizeHint = document.getElementById('customize-hint');
  if (customizeHint) {
    customizeHint.textContent = canCustomize ? 'Editable now' : 'Unlock to customize';
  }
  const freeDaysLower = new Set(freeDays.map(d => d.toLowerCase()));
  document.querySelectorAll('#free-days-picker .day-chip').forEach(chip => {
    const day = chip.dataset.day;
    chip.classList.toggle('active', freeDaysLower.has(day.toLowerCase()));
    chip.disabled = !canCustomize;
  });

  if (st.dailyProblems && st.dailyProblems.length > 0) {
    dailyQueue = st.dailyProblems;
    if (activeProblem) {
      const updated = dailyQueue.find(p => getSlug(p) === getSlug(activeProblem));
      if (updated) activeProblem = updated;
    }
    renderProblemLists();
    updateVideoStatusPill();
  }

  if (!settingsDirty) {
    syncSettingsFormFromStatus(st);
  }
}

function renderTopicsPicker(canCustomize) {
  const container = document.getElementById('topics-picker');
  const hint = document.getElementById('topics-count-hint');
  if (!container) return;

  const selectedLower = new Set(draftSelectedTopics.map(t => t.toLowerCase()));
  const isAll = draftSelectedTopics.length === 0;
  if (hint) {
    hint.textContent = isAll ? 'All DSA Topics' : `${draftSelectedTopics.length} selected`;
  }

  const chips = [
    `<button class="day-chip ${isAll ? 'active' : ''}" data-topic="__ALL__" ${canCustomize ? '' : 'disabled'}>All Topics</button>`,
    ...availableTopics.map(t =>
      `<button class="day-chip ${selectedLower.has(t.toLowerCase()) ? 'active' : ''}" data-topic="${t}" ${canCustomize ? '' : 'disabled'}>${t}</button>`
    )
  ];
  container.innerHTML = chips.join('');

  container.querySelectorAll('.day-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!currentStatus || !currentStatus.canCustomize) {
        return showToast('Unlock GameLock to change topics', true);
      }
      settingsDirty = true;
      const topic = btn.dataset.topic;
      if (topic === '__ALL__') {
        draftSelectedTopics = [];
      } else {
        const idx = draftSelectedTopics.findIndex(x => x.toLowerCase() === topic.toLowerCase());
        if (idx >= 0) draftSelectedTopics.splice(idx, 1);
        else draftSelectedTopics.push(topic);
      }
      renderTopicsPicker(true);
    });
  });
}

function syncSettingsFormFromStatus(st) {
  if (!st) return;
  const canCustomize = Boolean(st.canCustomize);
  const banner = document.getElementById('settings-lock-banner');
  if (banner) {
    banner.textContent = canCustomize
      ? 'Unlocked — customize rules and click Save Settings'
      : 'Locked — solve today\'s problems or wait for a Free Day to edit settings';
  }

  const elTarget = document.getElementById('set-daily-target');
  const elMix = document.getElementById('set-mix-mode');
  const elUnlock = document.getElementById('set-unlock-hours');
  const elReqVid = document.getElementById('set-require-video');
  const elVidSecs = document.getElementById('set-video-seconds');
  const elPaste = document.getElementById('set-paste-mode');
  const elBlockSol = document.getElementById('set-block-solutions');
  const elSave = document.getElementById('btn-save-settings');

  if (elTarget) { elTarget.value = String(st.dailyTarget || 5); elTarget.disabled = !canCustomize; }
  if (elMix) { elMix.value = st.mixMode || 'mixed'; elMix.disabled = !canCustomize; }
  if (elUnlock) { elUnlock.value = String(st.unlockDurationHours ?? 0); elUnlock.disabled = !canCustomize; }
  if (elReqVid) { elReqVid.checked = Boolean(st.requireVideoWatch); elReqVid.disabled = !canCustomize; }
  if (elVidSecs) { elVidSecs.value = String(st.requiredVideoSeconds || 300); elVidSecs.disabled = !canCustomize; }
  if (elPaste) { elPaste.value = st.pasteMode || 'internal_only'; elPaste.disabled = !canCustomize; }
  if (elBlockSol) { elBlockSol.checked = Boolean(st.blockSolutionsTabs); elBlockSol.disabled = !canCustomize; }
  if (elSave) { elSave.disabled = !canCustomize; }

  draftSelectedTopics = Array.isArray(st.selectedTopics) ? [...st.selectedTopics] : [];
  renderTopicsPicker(canCustomize);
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

document.querySelectorAll('#free-days-picker .day-chip').forEach(chip => {
  chip.addEventListener('click', async () => {
    if (!currentStatus || !currentStatus.canCustomize) {
      return showToast('Unlock GameLock to change free days', true);
    }
    const day = chip.dataset.day;
    const currentDays = Array.isArray(currentStatus.freeDays) ? [...currentStatus.freeDays] : ['Saturday'];
    const idx = currentDays.findIndex(d => d.toLowerCase() === day.toLowerCase());
    if (idx >= 0) {
      currentDays.splice(idx, 1);
    } else {
      currentDays.push(day);
    }
    const res = await window.ironGate.configure({ freeDays: currentDays });
    if (res && res.ok) {
      showToast(currentDays.length ? `Free days: ${currentDays.map(d => d.slice(0, 3)).join(', ')}` : 'No free days set');
      await refreshStatus();
    } else {
      showToast((res && res.error) || 'Failed to update free days', true);
    }
  });
});

['set-daily-target', 'set-mix-mode', 'set-unlock-hours', 'set-require-video', 'set-video-seconds', 'set-paste-mode', 'set-block-solutions'].forEach(id => {
  const el = document.getElementById(id);
  if (el) el.addEventListener('change', () => { settingsDirty = true; });
});

const btnSaveSettings = document.getElementById('btn-save-settings');
if (btnSaveSettings) {
  btnSaveSettings.addEventListener('click', async () => {
    if (!currentStatus || !currentStatus.canCustomize) {
      return showToast('Unlock GameLock to save settings', true);
    }
    const payload = {
      dailyTarget: Number(document.getElementById('set-daily-target').value) || 5,
      mixMode: document.getElementById('set-mix-mode').value || 'mixed',
      unlockDurationHours: Number(document.getElementById('set-unlock-hours').value),
      requireVideoWatch: document.getElementById('set-require-video').checked,
      requiredVideoSeconds: Number(document.getElementById('set-video-seconds').value) || 300,
      pasteMode: document.getElementById('set-paste-mode').value || 'internal_only',
      blockSolutionsTabs: document.getElementById('set-block-solutions').checked,
      selectedTopics: draftSelectedTopics
    };
    const res = await window.ironGate.configure(payload);
    if (res && res.ok) {
      settingsDirty = false;
      showToast('Settings saved');
      await syncLeetCodeAndQueue(true);
      await refreshStatus();
    } else {
      showToast((res && res.error) || 'Failed to save settings', true);
    }
  });
}

async function syncLeetCodeAndQueue(forceRebuild = false) {
  try {
    const sync = await window.ironGate.syncAndBuildQueue(forceRebuild);
    if (sync && sync.ok) {
      document.getElementById('stat-dp-solved').textContent = `${sync.solvedDpCount}/${sync.totalDpProblems} DSA`;
      document.getElementById('login-sync-status').textContent = sync.isSignedIn
        ? `@${sync.detectedUsername} · ${sync.solvedDpCount}/${sync.totalDpProblems} DSA`
        : '';

      if (sync.dailyQueue && sync.dailyQueue.length > 0) {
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
  try {
    const cur = await window.ironGate.getCurriculum();
    if (cur && Array.isArray(cur.topics)) {
      availableTopics = cur.topics;
    }
  } catch {}
  await initArenaWebview();
  await refreshStatus();
  await syncLeetCodeAndQueue();
  await triggerAutoSyncBurst();
  setInterval(refreshStatus, 2500);
})();
