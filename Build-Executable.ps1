#Requires -Version 5.1
$ErrorActionPreference = "Stop"

$Root       = Split-Path -Parent $MyInvocation.MyCommand.Path
$AppSrc     = Join-Path $Root "app"
$ElectronIn = Join-Path $AppSrc "node_modules\electron\dist"
$RceditExe  = Join-Path $AppSrc "node_modules\rcedit\bin\rcedit-x64.exe"
$IconPath   = Join-Path $AppSrc "assets\icon.ico"
$BuildDir   = Join-Path $Root "build"
$OutDir     = Join-Path $Root "dist\GameLock"
$CscPath    = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"

if (-not (Test-Path $ElectronIn)) {
    Write-Host "Installing Electron dependencies in app\..." -ForegroundColor Cyan
    Push-Location $AppSrc
    npm install --no-audit --no-fund
    Pop-Location
}

New-Item -ItemType Directory -Force -Path $BuildDir | Out-Null

Write-Host "[1/4] Compiling native x64 services & lock prompt..." -ForegroundColor Cyan
$CoreExe     = Join-Path $BuildDir "GameLockCoreSvc.exe"
$WatchdogExe = Join-Path $BuildDir "GameLockWatchdogSvc.exe"
$PromptExe   = Join-Path $BuildDir "GameLockPrompt.exe"

$coreArgs = @("/nologo","/optimize+","/platform:x64","/out:$CoreExe","/r:System.dll","/r:System.Core.dll","/r:System.ServiceProcess.dll","/r:System.Security.dll","/r:System.Web.Extensions.dll",(Join-Path $Root "service\GameLockCoreSvc.cs"))
& $CscPath @coreArgs
if ($LASTEXITCODE -ne 0) { throw "Failed to compile GameLockCoreSvc.cs" }

$watchArgs = @("/nologo","/optimize+","/platform:x64","/out:$WatchdogExe","/r:System.dll","/r:System.ServiceProcess.dll",(Join-Path $Root "service\GameLockWatchdogSvc.cs"))
& $CscPath @watchArgs
if ($LASTEXITCODE -ne 0) { throw "Failed to compile GameLockWatchdogSvc.cs" }

$promptArgs = @("/nologo","/optimize+","/target:winexe","/platform:x64","/win32icon:$IconPath","/out:$PromptExe","/r:System.dll","/r:System.Drawing.dll","/r:System.Windows.Forms.dll","/r:System.Web.Extensions.dll",(Join-Path $Root "service\GameLockPrompt.cs"))
& $CscPath @promptArgs
if ($LASTEXITCODE -ne 0) { throw "Failed to compile GameLockPrompt.cs" }

Write-Host "[2/4] Preparing dist\GameLock bundle..." -ForegroundColor Cyan
$AppFiles = @("package.json", "main.js", "preload.js", "arena-preload.js", "video-preload.js", "curriculum-engine.js", "index.html", "styles.css", "renderer.js")
$ResAppDir  = Join-Path $OutDir "resources\app"
$ResDataDir = Join-Path $OutDir "resources\data"

$stillRunning = @(Get-Process -Name "GameLock" -ErrorAction SilentlyContinue)
if ($stillRunning.Count -gt 0 -and (Test-Path (Join-Path $OutDir "GameLock.exe"))) {
    New-Item -ItemType Directory -Force -Path $ResAppDir  | Out-Null
    New-Item -ItemType Directory -Force -Path $ResDataDir | Out-Null
    foreach ($f in $AppFiles) { Copy-Item -Force (Join-Path $AppSrc $f) (Join-Path $ResAppDir $f) }
    Copy-Item -Recurse -Force (Join-Path $AppSrc "assets") (Join-Path $ResAppDir "assets")
    Copy-Item -Force (Join-Path $Root "data\striver_dp_curriculum.json") (Join-Path $ResDataDir "striver_dp_curriculum.json")
Copy-Item -Force (Join-Path $Root "data\dsa_curriculum.json") (Join-Path $ResDataDir "dsa_curriculum.json")
    Copy-Item -Force (Join-Path $Root "data\dsa_curriculum.json") (Join-Path $ResDataDir "dsa_curriculum.json")
    Copy-Item -Force $CoreExe (Join-Path $OutDir "resources\GameLockCoreSvc.exe")
    Copy-Item -Force $WatchdogExe (Join-Path $OutDir "resources\GameLockWatchdogSvc.exe")
    Copy-Item -Force $PromptExe (Join-Path $OutDir "resources\GameLockPrompt.exe")
    Write-Host "Updated dist\GameLock resources in-place." -ForegroundColor Green
    exit 0
}

if (Test-Path $OutDir) { Remove-Item -Recurse -Force $OutDir }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
Copy-Item -Path "$ElectronIn\*" -Destination $OutDir -Recurse -Force
$DefaultAsar = Join-Path $OutDir "resources\default_app.asar"
if (Test-Path $DefaultAsar) { Remove-Item -Force $DefaultAsar }

New-Item -ItemType Directory -Force -Path $ResAppDir  | Out-Null
New-Item -ItemType Directory -Force -Path $ResDataDir | Out-Null
foreach ($f in $AppFiles) { Copy-Item -Force (Join-Path $AppSrc $f) (Join-Path $ResAppDir $f) }
Copy-Item -Recurse -Force (Join-Path $AppSrc "assets") (Join-Path $ResAppDir "assets")
Copy-Item -Force (Join-Path $Root "data\striver_dp_curriculum.json") (Join-Path $ResDataDir "striver_dp_curriculum.json")
Copy-Item -Force (Join-Path $Root "data\dsa_curriculum.json") (Join-Path $ResDataDir "dsa_curriculum.json")
Copy-Item -Force $CoreExe (Join-Path $OutDir "resources\GameLockCoreSvc.exe")
Copy-Item -Force $WatchdogExe (Join-Path $OutDir "resources\GameLockWatchdogSvc.exe")
Copy-Item -Force $PromptExe (Join-Path $OutDir "resources\GameLockPrompt.exe")

Write-Host "[3/4] Stamping custom icon & metadata onto GameLock.exe..." -ForegroundColor Cyan
$PackagedExe = Join-Path $OutDir "GameLock.exe"
Move-Item -Force (Join-Path $OutDir "electron.exe") $PackagedExe
& $RceditExe $PackagedExe --set-icon $IconPath --set-version-string "ProductName" "GameLock" --set-version-string "FileDescription" "GameLock" --set-file-version "2.0.0" --set-product-version "2.0.0"
if ($LASTEXITCODE -ne 0) { throw "rcedit failed" }

Write-Host "[4/4] Compiling root GameLock.exe launcher..." -ForegroundColor Cyan
$LauncherCs = Join-Path $env:TEMP ("GameLockRoot_" + [guid]::NewGuid().ToString("N") + ".cs")
$RootExe    = Join-Path $Root "GameLock.exe"
$LauncherCode = @"
using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
[assembly: AssemblyTitle("GameLock")]
[assembly: AssemblyProduct("GameLock")]
static class RootLauncher {
    [STAThread]
    static void Main(string[] args) {
        string targetExe = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, @"dist\GameLock\GameLock.exe");
        if (File.Exists(targetExe)) {
            ProcessStartInfo psi = new ProcessStartInfo(targetExe);
            psi.WorkingDirectory = Path.GetDirectoryName(targetExe);
            if (args != null && args.Length > 0) psi.Arguments = string.Join(" ", args);
            psi.UseShellExecute = false;
            Process.Start(psi);
        }
    }
}
"@
[System.IO.File]::WriteAllText($LauncherCs, $LauncherCode)
& $CscPath /nologo /optimize+ /target:winexe /platform:x64 "/win32icon:$IconPath" "/out:$RootExe" $LauncherCs
Remove-Item -Force $LauncherCs -ErrorAction SilentlyContinue
if ($LASTEXITCODE -ne 0) { throw "Failed to compile root launcher" }

Write-Host "Build complete: $RootExe" -ForegroundColor Green
