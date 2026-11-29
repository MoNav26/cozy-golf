@echo off
setlocal
set "HTML_PATH=%~dp0index.html"
if not exist "%HTML_PATH%" (
  echo Could not find "%HTML_PATH%".
  pause
  exit /b 1
)

set "EDGE1=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
set "EDGE2=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
set "CHROME1=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
set "CHROME2=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"

if exist "%EDGE1%" (
  start "" "%EDGE1%" --app="file:///%HTML_PATH:\=/%"
  exit /b 0
)
if exist "%EDGE2%" (
  start "" "%EDGE2%" --app="file:///%HTML_PATH:\=/%"
  exit /b 0
)
if exist "%CHROME1%" (
  start "" "%CHROME1%" --app="file:///%HTML_PATH:\=/%"
  exit /b 0
)
if exist "%CHROME2%" (
  start "" "%CHROME2%" --app="file:///%HTML_PATH:\=/%"
  exit /b 0
)

start "" "%HTML_PATH%"
exit /b 0
