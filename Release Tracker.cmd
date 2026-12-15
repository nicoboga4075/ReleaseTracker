@echo off
rem Starts Release Tracker and opens it in the browser. Close this window to stop it.
title Release Tracker
node "%~dp0app.mjs" --open
if errorlevel 1 pause
