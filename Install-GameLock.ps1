#Requires -Version 5.1
$ErrorActionPreference = "Stop"
$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path

$currentPrincipal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $currentPrincipal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host "Requesting Administrator privileges..." -ForegroundColor Yellow
    Start-Process powershell.exe -Verb RunAs -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$PSCommandPath`"")
    exit 0
}

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "                 GAMELOCK — SYSTEM INSTALLER              " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

$InstallDir = "C:\Program Files\IronGateLock"
$VaultDir   = "C:\ProgramData\IronGateLock"
$BuildDir   = Join-Path $ProjectRoot "build"
$CscPath    = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
$IconFile   = Join-Path $ProjectRoot "app\assets\icon.ico"

if (-not (Test-Path $CscPath)) {
    throw "64-bit C# compiler not found at $CscPath"
}

if (-not (Test-Path (Join-Path $ProjectRoot "app\node_modules\electron\dist\electron.exe"))) {
    Write-Host "[0/6] Installing Node/Electron dependencies..." -ForegroundColor Cyan
    Push-Location (Join-Path $ProjectRoot "app")
    npm install --no-audit --no-fund
    Pop-Location
}

New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
New-Item -ItemType Directory -Force -Path $VaultDir   | Out-Null
New-Item -ItemType Directory -Force -Path $BuildDir   | Out-Null

Write-Host "[1/6] Compiling native x64 Windows Services & Prompt..." -ForegroundColor Green
$StageDir         = Join-Path $env:TEMP ("gamelock-stage-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $StageDir | Out-Null
$StageCoreExe     = Join-Path $StageDir "GameLockCoreSvc.exe"
$StageWatchdogExe = Join-Path $StageDir "GameLockWatchdogSvc.exe"
$StagePromptExe   = Join-Path $StageDir "GameLockPrompt.exe"

$coreArgs = @("/nologo","/optimize+","/platform:x64","/out:$StageCoreExe","/r:System.dll","/r:System.Core.dll","/r:System.ServiceProcess.dll","/r:System.Security.dll","/r:System.Web.Extensions.dll",(Join-Path $ProjectRoot "service\GameLockCoreSvc.cs"))
& $CscPath @coreArgs
if ($LASTEXITCODE -ne 0) { throw "Failed to compile GameLockCoreSvc.cs" }

$watchArgs = @("/nologo","/optimize+","/platform:x64","/out:$StageWatchdogExe","/r:System.dll","/r:System.ServiceProcess.dll",(Join-Path $ProjectRoot "service\GameLockWatchdogSvc.cs"))
& $CscPath @watchArgs
if ($LASTEXITCODE -ne 0) { throw "Failed to compile GameLockWatchdogSvc.cs" }

$promptArgs = @("/nologo","/optimize+","/target:winexe","/platform:x64","/win32icon:$IconFile","/out:$StagePromptExe","/r:System.dll","/r:System.Drawing.dll","/r:System.Windows.Forms.dll","/r:System.Web.Extensions.dll",(Join-Path $ProjectRoot "service\GameLockPrompt.cs"))
& $CscPath @promptArgs
if ($LASTEXITCODE -ne 0) { throw "Failed to compile GameLockPrompt.cs" }

Write-Host "[2/6] Stopping existing unlocked processes if running..." -ForegroundColor Green
icacls $InstallDir /grant "SYSTEM:(OI)(CI)F" "Administrators:(OI)(CI)F" | Out-Null

Get-Process -Name "GameLock", "electron" -ErrorAction SilentlyContinue | ForEach-Object {
    try { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue } catch {}
}

foreach ($svcName in @("GameLockWatchdogSvc", "GameLockCoreSvc")) {
    if (Get-Service -Name $svcName -ErrorAction SilentlyContinue) {
        try { & sc.exe failure $svcName reset= 0 actions= "" | Out-Null } catch {}
    }
}

foreach ($svcName in @("GameLockWatchdogSvc", "GameLockCoreSvc")) {
    $svc = Get-Service -Name $svcName -ErrorAction SilentlyContinue
    if ($svc -and $svc.Status -ne 'Stopped') {
        try {
            Stop-Service -Name $svcName -Force -ErrorAction Stop
            $svc.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(8))
        } catch {
            Write-Host "Notice: $svcName is protected ($($_.Exception.Message))" -ForegroundColor DarkYellow
        }
    }
}

Get-Process -Name "GameLockWatchdogSvc", "GameLockCoreSvc", "GameLockPrompt" -ErrorAction SilentlyContinue | ForEach-Object {
    try { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue } catch {}
}
Start-Sleep -Milliseconds 800

Write-Host "[3/6] Installing service binaries..." -ForegroundColor Green
$CoreExe     = Join-Path $InstallDir "GameLockCoreSvc.exe"
$WatchdogExe = Join-Path $InstallDir "GameLockWatchdogSvc.exe"
$PromptExe   = Join-Path $InstallDir "GameLockPrompt.exe"
$DistExe     = Join-Path $ProjectRoot "dist\GameLock\GameLock.exe"

Copy-Item -Force $StageCoreExe $CoreExe
Copy-Item -Force $StageWatchdogExe $WatchdogExe
Copy-Item -Force $StagePromptExe $PromptExe
Copy-Item -Force $IconFile (Join-Path $InstallDir "icon.ico")
[System.IO.File]::WriteAllText((Join-Path $InstallDir "ui_path.txt"), $DistExe)

Copy-Item -Force $StageCoreExe (Join-Path $BuildDir "GameLockCoreSvc.exe")
Copy-Item -Force $StageWatchdogExe (Join-Path $BuildDir "GameLockWatchdogSvc.exe")
Copy-Item -Force $StagePromptExe (Join-Path $BuildDir "GameLockPrompt.exe")
Remove-Item -Recurse -Force $StageDir -ErrorAction SilentlyContinue

if (-not (Test-Path $DistExe)) {
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $ProjectRoot "Build-Executable.ps1")
}

Write-Host "[4/6] Registering SYSTEM Services & Instant Recovery..." -ForegroundColor Green
$quotedCore  = "`"$CoreExe`""
$quotedWatch = "`"$WatchdogExe`""

if (-not (Get-Service -Name "GameLockCoreSvc" -ErrorAction SilentlyContinue)) {
    New-Service -Name "GameLockCoreSvc" -BinaryPathName $quotedCore -DisplayName "GameLock Core Service" -StartupType Automatic | Out-Null
} else {
    & sc.exe config GameLockCoreSvc binPath= $quotedCore start= auto obj= LocalSystem DisplayName= "GameLock Core Service" | Out-Null
}
& sc.exe failure GameLockCoreSvc reset= 0 actions= restart/1000/restart/1000/restart/1000 | Out-Null

if (-not (Get-Service -Name "GameLockWatchdogSvc" -ErrorAction SilentlyContinue)) {
    New-Service -Name "GameLockWatchdogSvc" -BinaryPathName $quotedWatch -DisplayName "GameLock Watchdog Service" -StartupType Automatic | Out-Null
} else {
    & sc.exe config GameLockWatchdogSvc binPath= $quotedWatch start= auto obj= LocalSystem DisplayName= "GameLock Watchdog Service" | Out-Null
}
& sc.exe failure GameLockWatchdogSvc reset= 0 actions= restart/1000/restart/1000/restart/1000 | Out-Null

Write-Host "[5/6] Hardening directory permissions & starting services..." -ForegroundColor Green
icacls $InstallDir /inheritance:r /grant:r "SYSTEM:(OI)(CI)F" "Administrators:(OI)(CI)RX" "Users:(OI)(CI)RX" | Out-Null

Start-Service -Name "GameLockCoreSvc"
Start-Service -Name "GameLockWatchdogSvc"

Write-Host "[6/6] Creating Desktop Shortcut & Startup Entry..." -ForegroundColor Green
$DesktopPath = [Environment]::GetFolderPath("Desktop")
$WshShell = New-Object -ComObject WScript.Shell
$Shortcut = $WshShell.CreateShortcut((Join-Path $DesktopPath "GameLock.lnk"))
$Shortcut.TargetPath       = $DistExe
$Shortcut.WorkingDirectory = (Split-Path -Parent $DistExe)
$Shortcut.IconLocation     = "$IconFile,0"
$Shortcut.Description      = "GameLock"
$Shortcut.Save()

Set-ItemProperty -Path "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run" `
    -Name "GameLockUI" `
    -Value "`"$DistExe`""

Write-Host ""
Write-Host "SUCCESS! GameLock is installed and running." -ForegroundColor Green
Start-Process -FilePath $DistExe
