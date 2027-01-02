// The start with Windows: a shortcut in the Startup folder of this account, where Windows and its Task Manager show it too.
// The app then starts without a window and without opening the page
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const ICON = join(ROOT, 'assets', 'release-tracker.ico');
const WINDOWS = process.env.SystemRoot ?? String.raw`C:\Windows`;
const POWERSHELL = join(WINDOWS, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
export const canStart = process.platform === 'win32' && Boolean(process.env.APPDATA);
const STARTUP = canStart ? join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup') : '';
const linkIn = (folder) => join(folder, 'Release Tracker.lnk');

// The paths go through the environment, so that a quote in one is never read as a command
const SCRIPT = `
$ErrorActionPreference = 'Stop'
$link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:LINK_FILE)
$link.TargetPath = $env:LINK_TARGET
$link.Arguments = $env:LINK_ARGUMENTS
$link.WorkingDirectory = $env:LINK_FOLDER
$link.IconLocation = $env:LINK_ICON
$link.Description = 'Starts Release Tracker without a window'
$link.WindowStyle = 7
$link.Save()
`;
// What the shortcut runs: PowerShell, minimized, that starts Node.js without a window and ends
const inQuotes = (path) => `'${path.replaceAll("'", "''")}'`;
function argumentsOf(node, folder) {
  return `-NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath ${inQuotes(node)} -ArgumentList 'app.mjs' -WorkingDirectory ${inQuotes(folder.replace(/\\$/, ''))} -WindowStyle Hidden"`;
}
function writeLink(file) {
  const env = { ...process.env, LINK_FILE: file, LINK_TARGET: POWERSHELL, LINK_ARGUMENTS: argumentsOf(process.execPath, ROOT), LINK_FOLDER: ROOT, LINK_ICON: ICON };
  const args = ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')];
  return new Promise((resolve, reject) => {
    execFile(POWERSHELL, args, { env, windowsHide: true, timeout: 30_000 }, (error) => {
      if (error) reject(new Error('Windows did not accept the shortcut in its Startup folder.'));
      else resolve();
    });
  });
}

export const startsWithWindows = (folder = STARTUP) => canStart && existsSync(linkIn(folder));
export async function setStartup(isOn, folder = STARTUP) {
  if (isOn) await writeLink(linkIn(folder));
  else await rm(linkIn(folder), { force: true });
  return startsWithWindows(folder);
}
