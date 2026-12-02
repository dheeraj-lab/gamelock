<p align="center">
  <img src="docs/logo.png" width="88" alt="GameLock Logo" />
</p>

<h1 align="center">GameLock</h1>

<p align="center">
  <b>Tamper-resistant Windows game blocker powered by LeetCode &amp; Striver DP.</b><br/>
  Locked Sunday–Friday · Unlocked only by solving 5 DP problems (until 1:30 AM, match-aware) · Open all Saturday.
</p>

---

## Screenshots

| Lock Overview | Practice Workspace |
|---|---|
| ![Lock Overview](docs/lock-overview.png) | ![Practice Workspace](docs/practice-arena.png) |

---

## Features

- **Zero-Password Strict Lock:** No override password or emergency toggle. Protected by dual mutual-watchdog `NT AUTHORITY\SYSTEM` Windows services (`GameLockCoreSvc` & `GameLockWatchdogSvc`) with hardened `SDDL` descriptors.
- **100% Riot Vanguard Safe:** Never hooks, modifies, or touches `vgc.exe` / `vgk.sys`. Intercepts user-mode launchers cleanly via Windows IFEO (`GameLockPrompt.exe`) while locked and removes all intercepts prior to launch when unlocked.
- **Striver DP + Spaced Repetition:** Built-in 42-problem **Striver A2Z Dynamic Programming** curriculum (`data/striver_dp_curriculum.json`). Automatically syncs with your LeetCode account to queue sequential **unsolved DP problems + related solved revision problems**.
- **6-Layer Coding Anti-Cheat:**
  - Blocks external clipboard paste (`Ctrl+V`, `Shift+Insert`, right-click paste, drag-and-drop) inside the embedded Practice editor.
  - Hides LeetCode *Editorial* and *Solutions* spoiler tabs.
  - Requires authentic keystroke telemetry (`65+` non-repeating keys, `12+` unique code tokens, `90s+` active coding time).
  - Randomized DP concept quick-check with wrong-answer cooldown.
  - Direct server-side `https://leetcode.com/graphql` verification from the `SYSTEM` service.
- **Match-Aware `1:30 AM` Cutoff:** Solving 5 problems unlocks games until `1:30 AM IST`. If you are mid-match (`INGAME`) at `1:30 AM`, GameLock reads Riot's local `lockfile` presence (`/chat/v4/presences`) and waits until your match returns to `MENUS` before locking.
- **Network TLS Time Oracle:** Verifies UTC/IST time against Google, Cloudflare, and LeetCode TLS `Date` headers — immune to changing the Windows system clock or timezone. Fails closed if offline.

---

## Quick Start (Windows 10 / 11 x64)

### Prerequisites
- Windows 10/11 (64-bit)
- [Node.js 18+](https://nodejs.org/) *(only needed when building from source; built-in `.NET Framework 4.8 csc.exe` is included with Windows)*

### 1. Clone & Install
Run in **PowerShell**:

```powershell
git clone https://github.com/dheeraj-lab/GameLock.git
cd GameLock
powershell -ExecutionPolicy Bypass -File .\Install-GameLock.ps1
```

*(Or double-click `Install-GameLock.bat` and approve the Administrator prompt.)*

### 2. Configure & Enable Lock
1. Open **GameLock** → **`Account`** tab → Sign in to **LeetCode** and click **`Sync Progress`**.
2. Go to **`Lock`** tab → Click **`+ Valorant`** (or `+ Exe` / `+ Folder` for any other game) and save your LeetCode username.
3. Click **`Enable Lock`**.

---

## Project Structure

```text
GameLock/
├── app/                     # Minimal Electron UI & Anti-Cheat Practice WebView
├── service/                 # C# Windows SYSTEM Services & Launch Intercept Popup
│   ├── GameLockCoreSvc.cs
│   ├── GameLockWatchdogSvc.cs
│   └── GameLockPrompt.cs
├── data/
│   └── striver_dp_curriculum.json
├── cloudflare-judge/        # Optional Serverless Remote Judge (Cloudflare Worker)
├── tests/
│   └── verify-all.js        # End-to-end verification suite
├── Build-Executable.ps1     # Compiles services & packages standalone GameLock.exe
└── Install-GameLock.ps1     # Installs hardened SYSTEM services & Desktop shortcut
```

## License

MIT © [dheeraj-lab](https://github.com/dheeraj-lab)
