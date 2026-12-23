@echo off
setlocal
cd /d "%~dp0"

if exist "C:\Program Files\nodejs" set "PATH=C:\Program Files\nodejs;%PATH%"

if not exist "client\dist\index.html" (
  echo Building frontend bundle...
  call npm run build
)

echo Starting DescriptionStudio on http://localhost:3001
if exist "C:\Program Files\Google\Chrome\Application\chrome.exe" (
  start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" "http://localhost:3001"
) else if exist "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" (
  start "" "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe" "http://localhost:3001"
) else (
  start "" "http://localhost:3001"
)

node server/index.js
