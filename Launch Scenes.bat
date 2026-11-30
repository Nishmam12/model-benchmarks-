@echo off
setlocal EnableDelayedExpansion
title Diorama Scenes Launcher
cd /d "%~dp0"

where npm >nul 2>nul || (echo Node.js is not installed or not on PATH. Get it from https://nodejs.org & pause & exit /b 1)

rem Optional argument: a scene number or A, e.g.  "Launch Scenes.bat" 3
if not "%~1"=="" (
  if /i "%~1"=="A" (for %%n in (1 2 3 4 5) do call :launch %%n) else (call :launch %~1)
  exit /b 0
)

:menu
cls
echo ==========================================
echo           Diorama Scenes Launcher
echo ==========================================
echo   1. Japanese House       (port 5170)
echo   2. Koi Zen Garden       (port 5172)
echo   3. Sakura River Park    (port 5171)
echo   4. Torii Shrine         (port 5174)
echo   5. Sakura Pavilion      (port 5175)
echo   A. All five
echo   Q. Quit
echo.
echo  In a scene: H hides the panel, L cycles looks, N toggles day/night.
echo.
set "choice="
set /p "choice=Pick a scene: "
if /i "%choice%"=="Q" exit /b 0
if /i "%choice%"=="A" (
  for %%n in (1 2 3 4 5) do call :launch %%n
  goto menu
)
call :launch %choice%
goto menu

:launch
set "dir=" & set "port="
if "%~1"=="1" (set "dir=scene-1-japanese-house" & set "port=5170")
if "%~1"=="2" (set "dir=scene-2-koi-zen-garden" & set "port=5172")
if "%~1"=="3" (set "dir=scene-3-sakura-river-park" & set "port=5171")
if "%~1"=="4" (set "dir=scene-4-torii-shrine" & set "port=5174")
if "%~1"=="5" (set "dir=scene-5-sakura-pavilion" & set "port=5175")
if not defined dir (echo Unknown choice "%~1". & timeout /t 2 >nul & exit /b 0)

rem Already running? Just open the browser.
netstat -ano | findstr /r /c:":%port% .*LISTENING" >nul
if not errorlevel 1 (
  echo %dir% is already running - opening http://localhost:%port%/
  start "" "http://localhost:%port%/"
  timeout /t 1 >nul
  exit /b 0
)

if not exist "%dir%\node_modules" (
  echo Installing packages for %dir% ^(first run only^)...
  pushd "%dir%" & call npm install & popd
)

echo Starting %dir% on http://localhost:%port%/ ...
start "%dir% (port %port%) - close this window to stop" /d "%~dp0%dir%" cmd /k npx vite --port %port% --strictPort --open
timeout /t 1 >nul
exit /b 0
