@echo off
cd /d "%~dp0"
if not exist agent.env (
 echo Missing private agent.env. Configure using the documented settings first.
 pause
 exit /b 1
)
set "NODE=C:\ANIMitra\WPPConnect\.runtime\node-v22.22.2-win-x64\node.exe"
if not exist "%NODE%" (
 echo Dedicated WPPConnect Node runtime missing.
 pause
 exit /b 1
)
"%NODE%" --env-file=agent.env agent.mjs
pause
