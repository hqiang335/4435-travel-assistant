@echo off
cd /d "%~dp0.."
echo Starting the A/B mobile design demos on port 4185.
echo Open http://127.0.0.1:4185/design-demos/ on this computer.
echo For a phone, use a Network address printed below on the same Wi-Fi.
node scripts/preview-design-demos.mjs --host 0.0.0.0
pause
