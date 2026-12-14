const { app, BrowserWindow, ipcMain, dialog, session, Tray, Menu, nativeImage, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const {
  loadDsaCurriculum,
  selectDailyProblems,
  prepareRandomizedViva
} = require('./curriculum-engine');

const SERVICE_BASE = process.env.IRONGATE_SERVICE_URL || 'http://127.0.0.1:49871';
const ARENA_PARTITION = 'persist:irongate_arena';

let mainWindow = null;
let tray = null;
let lastSeenInterceptUnix = 0;
let fallbackServiceProc = null;
let isQuitting = false;
let lastInternalCopiedText = null;
let cachedSettings = {
  pasteMode: 'internal_only',
  blockSolutionsTabs: true,
  requireVideoWatch: true,
  requiredVideoSeconds: 300
};

function updateCachedSettingsFromStatus(st) {
  if (!st || !st.ok) return;
  if (st.pasteMode) cachedSettings.pasteMode = st.pasteMode;
  if (typeof st.blockSolutionsTabs === 'boolean') cachedSettings.blockSolutionsTabs = st.blockSolutionsTabs;
  if (typeof st.requireVideoWatch === 'boolean') cachedSettings.requireVideoWatch = st.requireVideoWatch;
  if (typeof st.requiredVideoSeconds === 'number') cachedSettings.requiredVideoSeconds = st.requiredVideoSeconds;
}

function normalizeClip(s) {
  return String(s || '').replace(/\r\n/g, '\n');
}

function checkPasteAllowed(pastedText) {
  const mode = cachedSettings.pasteMode || 'internal_only';
  if (mode === 'allow_all') return { allowed: true };
  if (mode === 'block_all') return { allowed: false, reason: 'Paste disabled in Settings' };
  const incoming = normalizeClip(pastedText);
  if (!incoming) return { allowed: true };
  if (lastInternalCopiedText !== null && incoming === normalizeClip(lastInternalCopiedText)) {
    return { allowed: true };
  }
  return { allowed: false, reason: 'External paste blocked — only in-app copy/paste allowed' };
}

ipcMain.on('arena:internal-copy', (_evt, text) => {
  if (typeof text === 'string' && text.length > 0) {
    lastInternalCopiedText = text;
  }
});

ipcMain.on('arena:capture-clipboard-as-internal', () => {
  try {
    const t = clipboard.readText();
    if (t) lastInternalCopiedText = t;
  } catch {}
});

ipcMain.on('arena:check-paste-sync', (evt, pastedText) => {
  evt.returnValue = checkPasteAllowed(pastedText);
});

const captureIdx = process.argv.indexOf('--capture-ui-preview');
const captureOutputDir = captureIdx !== -1 ? process.argv[captureIdx + 1] : null;
const startOnPractice = process.argv.includes('--open-practice');

const gotSingleLock = captureOutputDir ? true : app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
} else if (!captureOutputDir) {
  app.on('second-instance', (_event, argv) => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      if (Array.isArray(argv) && argv.includes('--open-practice')) {
        mainWindow.webContents.executeJavaScript(`if (window.switchTab) window.switchTab('arena');`);
      }
    }
  });
}

function getIconPath() {
  const ico = path.join(__dirname, 'assets', 'icon.ico');
  if (fs.existsSync(ico)) return ico;
  return path.join(__dirname, 'assets', 'logo.png');
}

async function callLockService(endpoint, method = 'GET', bodyObj = null) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' }
  };
  if (bodyObj !== null) {
    opts.body = JSON.stringify(bodyObj);
  }
  const resp = await fetch(`${SERVICE_BASE}${endpoint}`, opts);
  return await resp.json();
}

async function ensureServiceReachable() {
  try {
    await callLockService('/api/status');
    return true;
  } catch {
    const candidates = [
      path.join(process.resourcesPath || '', 'GameLockCoreSvc.exe'),
      path.join(__dirname, '..', 'build', 'GameLockCoreSvc.exe'),
      'C:\\Program Files\\IronGateLock\\GameLockCoreSvc.exe'
    ];
    for (const exe of candidates) {
      if (exe && fs.existsSync(exe) && !fallbackServiceProc) {
        fallbackServiceProc = spawn(exe, ['--console'], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true
        });
        fallbackServiceProc.unref();
        await new Promise(r => setTimeout(r, 1500));
        try {
          await callLockService('/api/status');
          return true;
        } catch {
          return false;
        }
      }
    }
    return false;
  }
}

function createTray() {
  const icon = nativeImage.createFromPath(getIconPath());
  tray = new Tray(icon);
  tray.setToolTip('GameLock');
  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open GameLock',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      }
    },
    {
      label: 'Quit GameLock UI',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(contextMenu);
  tray.on('click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'GameLock',
    icon: getIconPath(),
    backgroundColor: '#09090b',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#09090b',
      symbolColor: '#a1a1aa',
      height: 46
    },
    show: !captureOutputDir,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'index.html'));

  mainWindow.on('close', (e) => {
    if (!isQuitting && !captureOutputDir) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() === 'webview') {
    const isAllowedArenaUrl = (rawUrl) => {
      try {
        const u = new URL(rawUrl);
        const host = u.hostname.toLowerCase();
        const allowedHosts = [
          'leetcode.com',
          'www.leetcode.com',
          'assets.leetcode.com',
          'takeuforward.org',
          'www.takeuforward.org',
          'plus.takeuforward.org',
          'accounts.google.com',
          'github.com',
          'challenges.cloudflare.com',
          'youtube.com',
          'www.youtube.com',
          'm.youtube.com',
          'youtu.be',
          'youtube-nocookie.com',
          'www.youtube-nocookie.com',
          'googlevideo.com',
          'ytimg.com',
          'i.ytimg.com'
        ];
        const hostOk = allowedHosts.some(h => host === h || host.endsWith('.' + h));
        if (!hostOk) return false;

        if (cachedSettings.blockSolutionsTabs && host.includes('leetcode.com')) {
          if (/\/problems\/[^/]+\/(solutions|editorial|discuss)/i.test(u.pathname)) {
            return false;
          }
        }
        return true;
      } catch {
        return false;
      }
    };

    contents.on('will-navigate', (event, navUrl) => {
      if (!isAllowedArenaUrl(navUrl)) {
        event.preventDefault();
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('arena:navigation-blocked', navUrl);
        }
      }
    });

    contents.setWindowOpenHandler(({ url }) => {
      if (isAllowedArenaUrl(url)) {
        contents.loadURL(url);
      } else if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('arena:navigation-blocked', url);
      }
      return { action: 'deny' };
    });

    contents.on('before-input-event', (event, input) => {
      const currentUrl = contents.getURL() || '';
      const onProblemPage = /leetcode\.com\/problems\//i.test(currentUrl);
      const key = (input.key || '').toLowerCase();

      if (
        key === 'f12' ||
        ((input.control || input.meta) && input.shift && (key === 'i' || key === 'j' || key === 'c'))
      ) {
        event.preventDefault();
        return;
      }

      if (input.type === 'keyDown') {
        const isCopyOrCut = (input.control || input.meta) && (key === 'c' || key === 'x');
        if (isCopyOrCut) {
          setTimeout(() => {
            try {
              const t = clipboard.readText();
              if (t) lastInternalCopiedText = t;
            } catch {}
          }, 60);
        }

        if (onProblemPage) {
          const isCtrlV = (input.control || input.meta) && key === 'v';
          const isShiftIns = input.shift && key === 'insert';
          if (isCtrlV || isShiftIns) {
            const clip = clipboard.readText() || '';
            const res = checkPasteAllowed(clip);
            if (!res.allowed) {
              event.preventDefault();
              if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.webContents.send('arena:paste-blocked', res.reason);
              }
            }
          }
        }
      }
    });
  }
});

async function leetCodeAuthenticatedGraphQL(query, variables = {}) {
  const ses = session.fromPartition(ARENA_PARTITION);
  const cookies = await ses.cookies.get({ domain: 'leetcode.com' });
  const cookieHeader = cookies.map(c => `${c.name}=${c.value}`).join('; ');
  const csrf = cookies.find(c => c.name === 'csrftoken');

  const headers = {
    'Content-Type': 'application/json',
    'Referer': 'https://leetcode.com/',
    'Origin': 'https://leetcode.com',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) GameLock/2.0'
  };
  if (cookieHeader) headers['Cookie'] = cookieHeader;
  if (csrf) headers['x-csrftoken'] = csrf.value;

  const resp = await fetch('https://leetcode.com/graphql', {
    method: 'POST',
    headers,
    body: JSON.stringify({ query, variables })
  });

  if (!resp.ok) {
    throw new Error(`LeetCode HTTP ${resp.status}`);
  }
  return await resp.json();
}

async function fetchSignedInLeetCodeUserAndSolvedDpSlugs(curriculum) {
  const userRes = await leetCodeAuthenticatedGraphQL(`
    query globalData {
      userStatus {
        isSignedIn
        username
        avatar
      }
    }
  `);

  const status = userRes && userRes.data && userRes.data.userStatus;
  if (!status || !status.isSignedIn || !status.username) {
    return {
      isSignedIn: false,
      username: '',
      solvedDpSlugs: []
    };
  }

  const dpSlugSet = new Set(curriculum.problems.map(p => p.titleSlug.toLowerCase()));
  const solvedDpSlugs = new Set();

  try {
    const acRes = await leetCodeAuthenticatedGraphQL(
      `query userAcQuestions($categorySlug: String, $limit: Int, $skip: Int, $filters: QuestionListFilterInput) {
        problemsetQuestionList: questionList(
          categorySlug: $categorySlug
          limit: $limit
          skip: $skip
          filters: $filters
        ) {
          total: totalNum
          questions: data {
            titleSlug
            status
          }
        }
      }`,
      { categorySlug: '', skip: 0, limit: 2500, filters: { status: 'AC' } }
    );

    const qList = acRes?.data?.problemsetQuestionList?.questions || [];
    for (const q of qList) {
      if (q.titleSlug && dpSlugSet.has(q.titleSlug.toLowerCase())) {
        solvedDpSlugs.add(q.titleSlug.toLowerCase());
      }
    }
  } catch {
    for (const p of curriculum.problems) {
      try {
        const single = await leetCodeAuthenticatedGraphQL(
          `query qStatus($titleSlug: String!) { question(titleSlug: $titleSlug) { status } }`,
          { titleSlug: p.titleSlug }
        );
        if (single?.data?.question?.status === 'ac') {
          solvedDpSlugs.add(p.titleSlug.toLowerCase());
        }
      } catch {}
    }
  }

  return {
    isSignedIn: true,
    username: status.username,
    avatar: status.avatar || '',
    solvedDpSlugs: Array.from(solvedDpSlugs)
  };
}

ipcMain.handle('app:get-arena-preload-path', () => path.join(__dirname, 'arena-preload.js'));
ipcMain.handle('app:get-video-preload-path', () => path.join(__dirname, 'video-preload.js'));
ipcMain.handle('app:get-curriculum', () => loadDsaCurriculum());
ipcMain.handle('app:prepare-viva', (_evt, titleSlug) => {
  const cur = loadDsaCurriculum();
  const prob = cur.problems.find(p => p.titleSlug.toLowerCase() === String(titleSlug).toLowerCase());
  return prepareRandomizedViva(prob);
});

ipcMain.handle('service:status', async () => {
  const ok = await ensureServiceReachable();
  if (!ok) return { ok: false, error: 'Service offline' };
  const st = await callLockService('/api/status');
  updateCachedSettingsFromStatus(st);
  return st;
});

ipcMain.handle('service:detect-valorant', async () => {
  await ensureServiceReachable();
  return await callLockService('/api/detect-valorant');
});

ipcMain.handle('service:pick-game-files', async (_evt, pickFolder) => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: pickFolder ? 'Select Game Folder' : 'Select Executable',
    properties: pickFolder ? ['openDirectory'] : ['openFile', 'multiSelections'],
    filters: pickFolder ? [] : [{ name: 'Executables', extensions: ['exe'] }]
  });
  if (res.canceled) return { canceled: true, paths: [] };
  return { canceled: false, paths: res.filePaths };
});

ipcMain.handle('service:add-game', async (_evt, payload) => await callLockService('/api/add-game', 'POST', payload));
ipcMain.handle('service:remove-game', async (_evt, payload) => await callLockService('/api/remove-game', 'POST', payload));
ipcMain.handle('service:configure', async (_evt, payload) => await callLockService('/api/configure', 'POST', payload));
ipcMain.handle('service:activate-strict-lock', async () => await callLockService('/api/activate-strict-lock', 'POST', {}));
ipcMain.handle('service:start-problem', async (_evt, titleSlug) => await callLockService('/api/start-problem', 'POST', { titleSlug }));
ipcMain.handle('service:report-video-progress', async (_evt, payload) => await callLockService('/api/report-video-progress', 'POST', payload));
ipcMain.handle('service:verify-problem', async (_evt, payload) => await callLockService('/api/verify-problem', 'POST', payload));
ipcMain.handle('service:sync-submissions', async () => await callLockService('/api/sync-submissions', 'POST', {}));

ipcMain.handle('leetcode:sync-and-build-queue', async (_evt, forceRebuild = false) => {
  await ensureServiceReachable();
  const curriculum = loadDsaCurriculum();
  const lcInfo = await fetchSignedInLeetCodeUserAndSolvedDpSlugs(curriculum);
  const svcStatus = await callLockService('/api/status');
  updateCachedSettingsFromStatus(svcStatus);

  let effectiveUsername = svcStatus.leetCodeUsername || '';
  if (lcInfo.isSignedIn && lcInfo.username) {
    const cfgRes = await callLockService('/api/configure', 'POST', {
      leetCodeUsername: lcInfo.username,
      verifiedByArenaLogin: true
    });
    if (cfgRes && cfgRes.ok) {
      effectiveUsername = lcInfo.username;
    }
  }

  const vaultSolvedDates = svcStatus.solvedSlugDates || {};
  const mergedSolvedSet = new Set([
    ...lcInfo.solvedDpSlugs,
    ...Object.keys(vaultSolvedDates).map(s => s.toLowerCase())
  ]);

  const todayIso = (svcStatus.istNowIso && svcStatus.istNowIso !== 'UNVERIFIED')
    ? svcStatus.istNowIso.slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  const dailyTarget = Math.max(1, Math.min(10, Number(svcStatus.dailyTarget) || 5));
  const selectedTopics = Array.isArray(svcStatus.selectedTopics) ? svcStatus.selectedTopics : [];
  const mixMode = svcStatus.mixMode || 'mixed';

  let dailyQueue = svcStatus.dailyProblems || [];
  if (forceRebuild || dailyQueue.length !== dailyTarget) {
    const selected = selectDailyProblems(curriculum, mergedSolvedSet, vaultSolvedDates, todayIso, {
      dailyTarget,
      selectedTopics,
      mixMode
    });
    const regRes = await callLockService('/api/register-daily-queue', 'POST', {
      problems: selected,
      forceRebuild: Boolean(forceRebuild)
    });
    if (regRes.ok && regRes.dailyProblems) {
      dailyQueue = regRes.dailyProblems;
    }
  }

  // Also trigger immediate submission sync against LeetCode
  try {
    await callLockService('/api/sync-submissions', 'POST', {});
  } catch {}

  return {
    ok: true,
    isSignedIn: lcInfo.isSignedIn,
    detectedUsername: lcInfo.username || effectiveUsername,
    totalDpProblems: curriculum.problems.length,
    solvedDpCount: mergedSolvedSet.size,
    solvedDpSlugs: Array.from(mergedSolvedSet),
    dailyQueue
  };
});

function startInterceptWatcher() {
  setInterval(async () => {
    try {
      const status = await callLockService('/api/status');
      if (status && status.ok && status.lastInterceptUnixUtc > 0) {
        if (lastSeenInterceptUnix === 0) {
          lastSeenInterceptUnix = status.lastInterceptUnixUtc;
        } else if (status.lastInterceptUnixUtc > lastSeenInterceptUnix) {
          lastSeenInterceptUnix = status.lastInterceptUnixUtc;
          if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.setAlwaysOnTop(true);
            mainWindow.focus();
            mainWindow.webContents.send('service:game-intercepted', {
              processName: status.lastBlockedProcessName || 'VALORANT',
              mode: status.mode
            });
            setTimeout(() => {
              if (mainWindow && !mainWindow.isDestroyed()) {
                mainWindow.setAlwaysOnTop(false);
              }
            }, 3500);
          }
        }
      }
    } catch {}
  }, 1500);
}

app.whenReady().then(async () => {
  await ensureServiceReachable();
  try {
    if (path.basename(process.execPath).toLowerCase() === 'gamelock.exe') {
      await callLockService('/api/configure', 'POST', { uiExecutablePath: process.execPath });
    }
  } catch {}
  if (!captureOutputDir) {
    createTray();
  }
  createMainWindow();
  if (startOnPractice) {
    mainWindow.webContents.once('did-finish-load', () => {
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.executeJavaScript(`if (window.switchTab) window.switchTab('arena');`);
        }
      }, 600);
    });
  }
  startInterceptWatcher();
});

app.on('before-quit', () => {
  isQuitting = true;
});
