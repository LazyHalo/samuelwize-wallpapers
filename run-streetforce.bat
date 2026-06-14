@echo off
title STREET FORCE - local test
set "SRC=C:\Users\lazy_\Claude\Projects\Samuelwize stream compile\desktop-app"
set "DEST=%USERPROFILE%\streetforce-desktop"
echo ================================================
echo  STREET FORCE - running from a normal local folder
echo  %DEST%
echo ================================================
echo.
echo [1/4] Copying app files (not node_modules)...
robocopy "%SRC%" "%DEST%" main.js preload.js package.json README.md >nul
robocopy "%SRC%\renderer" "%DEST%\renderer" /E >nul
robocopy "%SRC%\build" "%DEST%\build" /E >nul
cd /d "%DEST%"
echo.
echo [2/4] Clearing any cached broken Electron...
call npm cache clean --force >nul 2>&1
echo.
echo [3/4] Installing dependencies + Electron (~100 MB, one time)...
call npm install --no-audit --no-fund --foreground-scripts
echo.
echo [4/4] Launching the app...
call npm start
echo.
echo Done. If a red error remains above, copy this window's text and send it to me.
pause >nul
