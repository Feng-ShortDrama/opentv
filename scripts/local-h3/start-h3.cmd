@echo off
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-h3.ps1" %*
if errorlevel 1 (
  echo.
  echo [start-h3] Local MiniMax H3 did not become ready in time. Review the output above.
  pause
)
