@echo off
rem Starts Release Tracker without a window and opens it in the browser; Stop the app, under the gear of the page, stops it.
where node >nul 2>nul || (echo Release Tracker needs Node.js 20 or later: install it from https://nodejs.org, then try again. & pause & exit /b 1)
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process node -ArgumentList 'app.mjs','--open' -WorkingDirectory '%~dp0.' -WindowStyle Hidden"
