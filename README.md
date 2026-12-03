<p align="center">
  <img src="docs/logo.png" width="88" alt="GameLock Logo" />
</p>

<h1 align="center">GameLock</h1>

<p align="center">
  <b>Tamper-resistant Windows game blocker powered by LeetCode &amp; Striver DP.</b><br/>
  Locked Sunday–Friday · Auto-unlocks only after solving 5 DP problems (until 1:30 AM, match-aware) · Open all Saturday.
</p>

---

> [!WARNING]
> **Read Before Enabling Strict Lock:**
> - **No Password / No Emergency Bypass:** Once you click **`Enable Lock`**, there is **no password, no override button, and no secret reset**. The lock only opens when you solve your 5 assigned problems or on **Saturday**.
> - **Night Curfew (`1:30 AM – 5:00 AM IST`):** Games stay locked between `1:30 AM` and `5:00 AM`. If you are mid-match in Valorant at `1:30 AM`, GameLock waits until your match returns to the lobby (`MENUS`) and then locks immediately.
> - **Public LeetCode Profile Required:** Your LeetCode profile must be public (not hidden/private) so the background `SYSTEM` service can verify your `Accepted` submissions via `leetcode.com/graphql`.
> - **Windows Administrator Required:** Installing the background `NT AUTHORITY\SYSTEM` services requires Administrator approval (UAC).

---

## Screenshots

| Lock Overview | Practice Workspace |
|---|---|
| ![Lock Overview](docs/lock-overview.png) | ![Practice Workspace](docs/practice-arena.png) |

---

## How It Works

1. **Zero-Password Strict Lock:** Protected by dual mutual-watchdog `NT AUTHORITY\SYSTEM` Windows services (`GameLockCoreSvc` & `GameLockWatchdogSvc`) with hardened `SDDL` descriptors that block `SERVICE_STOP` from Task Manager or `services.msc`.
2. **100% Riot Vanguard Safe:** Never hooks, modifies, or touches `vgc.exe` or `vgk.sys`. While locked, user-mode launchers (`RiotClientServices.exe`, `VALORANT.exe`, `VALORANT-Win64-Shipping.exe`) are intercepted cleanly via Windows IFEO (`GameLockPrompt.exe`) to show a `"VALORANT is Locked"` popup with a **`Solve Problems`** button. When unlocked, all intercepts are removed before the game runs.
3. **Striver DP + Spaced Repetition:** Includes all 42 free **Striver A2Z Dynamic Programming** problems (`data/striver_dp_curriculum.json`). Syncs with your LeetCode account to assign sequential **unsolved DP problems + related solved revision problems** each day.
4. **Auto-Verify on Submit (`1/5 → 5/5`):**
   - Paste (`Ctrl+V`, `Shift+Insert`, right-click paste, drag-and-drop) and LeetCode *Solutions* / *Editorial* tabs are disabled inside the **Practice** editor.
   - Simply type your solution and click **`Submit`** on LeetCode. As soon as your submission is **`Accepted`**, GameLock's background `SYSTEM` service automatically verifies it (`1 of 5` → `2 of 5` → ... → `5 of 5`), advances to the next problem, and unlocks your games automatically at `5/5`.
5. **Network TLS Time Oracle:** Verifies UTC/IST time against Google, Cloudflare, and LeetCode TLS `Date` headers — immune to changing the Windows system clock or timezone. Fails closed if offline.

---

## How to Install & Use (Windows 10 / 11 x64)

### Option A: Download Pre-Built Release (Easiest)
1. Download `GameLock-Windows-x64.zip` from the [Releases](../../releases) page and extract it.
2. Double-click **`Install-GameLock.bat`** (or run `Install-GameLock.ps1` in PowerShell) and approve the Administrator prompt.

### Option B: Build from Source
**Prerequisites:** Windows 10/11 (64-bit) and [Node.js 18+](https://nodejs.org/) *(built-in `.NET Framework 4.8 csc.exe` is included with Windows)*.

```powershell
git clone https://github.com/dheeraj-lab/GameLock.git
cd GameLock
powershell -ExecutionPolicy Bypass -File .\Install-GameLock.ps1
```

### First-Time Setup
1. Open **GameLock** from your Desktop shortcut (`GameLock.lnk`).
2. Go to the **`Account`** tab → Sign in to **LeetCode** → Click **`Sync Progress`**.
3. Go to the **`Lock`** tab → Click **`+ Valorant`** (or `+ Exe` / `+ Folder` for any other game) and verify your LeetCode username.
4. Click **`Enable Lock`** and confirm.

### Daily Usage
- **Sunday – Friday:**
  - Opening **VALORANT** or **Riot Client** shows the **`VALORANT is Locked`** popup → click **`Solve Problems`**.
  - Solve the 5 assigned DP problems inside the **`Practice`** tab. Each `Accepted` submission auto-verifies (`1/5` to `5/5`).
  - Once `5/5` are verified, games unlock until **`1:30 AM IST`** (with match-end grace if you are `INGAME` at `1:30 AM`).
- **Saturday:**
  - Automatically unlocked for **24 hours** (`12:00 AM – 11:59 PM IST`) with no problem requirement.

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
