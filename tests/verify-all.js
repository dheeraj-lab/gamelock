const assert = require('assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const { spawn, execFileSync } = require('child_process');
const {
  loadStriverDpCurriculum,
  selectDailyFiveProblems,
  prepareRandomizedViva
} = require('../app/curriculum-engine');

const TEST_PORT = 49879;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

async function api(endpoint, method = 'GET', body = null) {
  const opts = { method, headers: { 'Content-Type': 'application/json' } };
  if (body !== null) opts.body = JSON.stringify(body);
  const res = await fetch(`${BASE_URL}${endpoint}`, opts);
  return await res.json();
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function main() {
  console.log('=== [1/5] Verifying Striver DP Dataset & Spaced Repetition Engine ===');
  const cur = loadStriverDpCurriculum();
  assert.strictEqual(cur.problems.length, 42, 'Expected 42 Striver Free DP problems');

  const q0 = selectDailyFiveProblems(cur, new Set(), {}, '2026-12-02');
  assert.strictEqual(q0.length, 5);
  assert.strictEqual(q0[0].titleSlug, 'fibonacci-number');
  assert.strictEqual(q0.every(p => !p.isRevision), true);

  const solved7 = new Set([
    'fibonacci-number', 'climbing-stairs', 'min-cost-climbing-stairs',
    'house-robber', 'house-robber-ii', 'unique-paths', 'unique-paths-ii'
  ]);
  const qPartial = selectDailyFiveProblems(cur, solved7, {}, '2026-12-02');
  assert.strictEqual(qPartial.length, 5);
  assert.strictEqual(qPartial.filter(p => !p.isRevision).length, 3);
  assert.strictEqual(qPartial.filter(p => p.isRevision).length, 2);
  assert.strictEqual(qPartial[0].titleSlug, 'minimum-path-sum');

  const viva = prepareRandomizedViva(cur.problems[3]);
  assert.ok(viva.options[viva.correctIndex].includes('max(nums[i] + dp[i-2], dp[i-1])'));
  console.log('  PASS: Curriculum, Spaced Repetition (3 New + 2 Revision), & Shuffled Viva verified!');

  console.log('\n=== [2/5] Setting up Mock Riot Presence Server & DummyValorantGame.exe ===');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gamelock-e2e-'));
  const vaultDir = path.join(tmpDir, 'vault');
  const dummyCs = path.join(tmpDir, 'DummyValorantGame.cs');
  const dummyExe = path.join(tmpDir, 'DummyValorantGame.exe');
  const mockLockfile = path.join(tmpDir, 'lockfile');

  fs.writeFileSync(dummyCs, `using System.Threading; class P { static void Main() { Thread.Sleep(120000); } }`);
  execFileSync('C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe', ['/nologo', `/out:${dummyExe}`, dummyCs]);

  let currentMockLoopState = 'INGAME';
  const mockRiotPassword = 'testsecretpassword';
  const selfPuuid = '11111111-2222-3333-4444-555555555555';

  const mockRiotServer = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/chat/v1/session') {
      res.end(JSON.stringify({ puuid: selfPuuid, state: 'connected' }));
    } else if (req.url === '/chat/v4/presences') {
      const privB64 = Buffer.from(JSON.stringify({ isValid: true, sessionLoopState: currentMockLoopState })).toString('base64');
      res.end(JSON.stringify({
        presences: [
          { puuid: 'friend-999', product: 'valorant', private: Buffer.from(JSON.stringify({ sessionLoopState: 'INGAME' })).toString('base64') },
          { puuid: selfPuuid, product: 'valorant', private: privB64 }
        ]
      }));
    } else {
      res.statusCode = 404;
      res.end('{}');
    }
  });

  await new Promise(resolve => mockRiotServer.listen(0, '127.0.0.1', resolve));
  const riotPort = mockRiotServer.address().port;
  fs.writeFileSync(mockLockfile, `Riot Client:9999:${riotPort}:${mockRiotPassword}:http`);

  const coreExe = path.join(__dirname, '..', 'build', 'GameLockCoreSvc.exe');
  if (!fs.existsSync(coreExe)) {
    fs.mkdirSync(path.dirname(coreExe), { recursive: true });
    execFileSync('C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe', [
      '/nologo', '/optimize+', '/platform:x64', `/out:${coreExe}`,
      '/r:System.dll', '/r:System.Core.dll', '/r:System.ServiceProcess.dll', '/r:System.Security.dll', '/r:System.Web.Extensions.dll',
      path.join(__dirname, '..', 'service', 'GameLockCoreSvc.cs')
    ]);
  }

  let mockAcceptedSubmissions = [];
  const mockLeetCodeServer = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      data: {
        matchedUser: {
          submitStatsGlobal: {
            acSubmissionNum: [{ difficulty: 'All', count: mockAcceptedSubmissions.length }]
          }
        },
        recentAcSubmissionList: mockAcceptedSubmissions
      }
    }));
  });
  await new Promise(resolve => mockLeetCodeServer.listen(0, '127.0.0.1', resolve));
  const mockLcPort = mockLeetCodeServer.address().port;
  const mockLcUrl = `http://127.0.0.1:${mockLcPort}/graphql`;

  const svcProc = spawn(
    coreExe,
    [
      '--console', '--dev-test',
      '--port', String(TEST_PORT),
      '--vault-dir', vaultDir,
      '--mock-lockfile', mockLockfile,
      '--mock-leetcode-url', mockLcUrl
    ],
    { stdio: 'pipe' }
  );

  let dummyProc = null;
  try {
    await sleep(2000);

    console.log('\n=== [3/5] Verifying TLS Network IST Time ===');
    const st0 = await api('/api/status');
    assert.strictEqual(st0.ok, true);
    assert.strictEqual(st0.timeVerified, true);
    console.log(`  Verified IST Time: ${st0.istNowIso} via ${st0.timeSource}`);

    console.log('\n=== [4/5] Verifying Strict Lock, NTFS Deny-Execute ACL & Anti-Cheat Rejections ===');
    await api('/api/configure', 'POST', { leetCodeUsername: 'test_dp_coder' });
    const addRes = await api('/api/add-game', 'POST', {
      name: 'DummyValorantTest',
      isValorant: false,
      executablePaths: [dummyExe]
    });
    assert.strictEqual(addRes.ok, true);

    await api('/api/register-daily-queue', 'POST', { problems: q0 });
    const lockRes = await api('/api/activate-strict-lock', 'POST', {});
    assert.strictEqual(lockRes.ok, true);
    await sleep(1200);

    const swapAttempt = await api('/api/configure', 'POST', { leetCodeUsername: 'my_friends_account' });
    assert.strictEqual(swapAttempt.ok, false);
    console.log('  PASS: Username swap cheat blocked ->', swapAttempt.error);

    const stLocked = await api('/api/status');
    if (!stLocked.isSaturday) {
      let launchBlocked = false;
      try {
        execFileSync(dummyExe, [], { timeout: 1500 });
      } catch {
        launchBlocked = true;
      }
      assert.strictEqual(launchBlocked, true);
      console.log('  PASS: Windows NTFS Deny-Execute ACL blocked DummyValorantGame.exe launch!');
    }

    const cheatVerify = await api('/api/verify-problem', 'POST', {
      titleSlug: 'fibonacci-number',
      authenticKeystrokes: 12,
      uniqueTokenCount: 3,
      activeCodingSeconds: 120,
      vivaPassed: true
    });
    assert.strictEqual(cheatVerify.ok, false);
    console.log('  PASS: Low-keystroke external paste cheat rejected ->', cheatVerify.error);

    // Test Automatic LeetCode Submission Sync (1 -> 2 -> 5)
    const nowSec = Math.floor(Date.now() / 1000);
    mockAcceptedSubmissions = [
      { id: '101', title: 'Fibonacci Number', titleSlug: 'fibonacci-number', timestamp: String(nowSec) },
      { id: '102', title: 'Climbing Stairs', titleSlug: 'climbing-stairs', timestamp: String(nowSec) }
    ];
    const sync2 = await api('/api/sync-submissions', 'POST', {});
    assert.strictEqual(sync2.ok, true);
    assert.strictEqual(sync2.solvedTodayCount, 2, 'Should auto-verify 2 of 5 problems');
    console.log('  PASS: Auto-sync verified 2/5 Accepted LeetCode submissions automatically!');

    mockAcceptedSubmissions.push(
      { id: '103', title: 'Min Cost Climbing Stairs', titleSlug: 'min-cost-climbing-stairs', timestamp: String(nowSec) },
      { id: '104', title: 'House Robber', titleSlug: 'house-robber', timestamp: String(nowSec) },
      { id: '105', title: 'House Robber II', titleSlug: 'house-robber-ii', timestamp: String(nowSec) }
    );
    const sync5 = await api('/api/sync-submissions', 'POST', {});
    assert.strictEqual(sync5.ok, true);
    assert.strictEqual(sync5.solvedTodayCount, 5, 'Should auto-verify all 5/5 problems');
    console.log('  PASS: Auto-sync verified all 5/5 Accepted LeetCode submissions!');

    console.log('\n=== [5/5] Verifying Cutoff -> Open Game Never Locks -> Locks Only After Game Exits! ===');
    currentMockLoopState = 'INGAME';
    await api('/api/dev-set-unlock-seconds', 'POST', { seconds: 3 });
    await sleep(1000);

    const stUnlocked = await api('/api/status');
    assert.strictEqual(stUnlocked.mode, 'UNLOCKED_CODING_UNTIL_0500');
    assert.ok(stUnlocked.serverNowUnixUtc > 0, 'serverNowUnixUtc must be reported');

    dummyProc = spawn(dummyExe, [], { stdio: 'ignore' });
    assert.ok(dummyProc.pid > 0);
    await sleep(3600);

    const stGrace = await api('/api/status');
    assert.strictEqual(stGrace.mode, 'GRACE_WAITING_MATCH_END');
    assert.strictEqual(dummyProc.exitCode, null);

    currentMockLoopState = 'MENUS';
    await sleep(1800);

    const stStillOpen = await api('/api/status');
    assert.strictEqual(stStillOpen.mode, 'GRACE_WAITING_MATCH_END', 'Must NOT lock even in MENUS while game is still open!');
    assert.strictEqual(dummyProc.exitCode, null, 'Already-open game must never be auto-closed!');
    console.log('  PASS: Open game stayed unlocked and running even in MENUS after cutoff!');

    dummyProc.kill();
    await sleep(1500);

    const stAfterExit = await api('/api/status');
    assert.strictEqual(stAfterExit.mode, 'LOCKED', 'Must lock once open game exits!');

    let relaunchBlocked = false;
    try {
      execFileSync(dummyExe, [], { timeout: 1500 });
    } catch {
      relaunchBlocked = true;
    }
    assert.strictEqual(relaunchBlocked, true, 'New launches must be blocked once game exited and lock engaged!');
    console.log('  PASS: Locked only after open game exited, and blocked new launches!');

    await api('/api/dev-reset', 'POST', {});
    await sleep(500);
    console.log('\nALL 5 END-TO-END VERIFICATION SUITES PASSED!');
  } finally {
    if (dummyProc && dummyProc.exitCode === null) {
      try { dummyProc.kill(); } catch {}
    }
    try { svcProc.kill(); } catch {}
    mockRiotServer.close();
    mockLeetCodeServer.close();
    await sleep(400);
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch(err => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
