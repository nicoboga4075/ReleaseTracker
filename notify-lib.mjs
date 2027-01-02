// The notifications of Windows: what is important in the news that an update has just found.
// The choices are in notify.json, that Git ignores, with what was already told
import { execFile } from 'node:child_process';
import { readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanWords, finderOf } from './words-lib.mjs';

const FILE = new URL('./notify.json', import.meta.url);
const DRAFT = new URL('./notify.json.tmp', import.meta.url);
const ICON = fileURLToPath(new URL('./assets/release-tracker.ico', import.meta.url));
const KINDS = { model: 'New model', incident: 'Hack or leak', security: 'Security fix', retired: 'Retired', deadline: 'Ends soon', ceo: 'Change of CEO' };
// An end is told a week before
const SOON = 7;
export const isAvailable = process.platform === 'win32';

// Nothing is sent until it is turned on in My tools
// known: the kinds that existed at the last choice, so that a new one is told without being ticked
const FIRST = ['model', 'security', 'retired', 'deadline', 'ceo'];
const START = { on: false, kinds: Object.keys(KINDS), known: Object.keys(KINDS), muted: [], words: [], at: '', ceos: {}, told: [] };
async function readNotify() {
  try {
    const kept = { ...START, known: FIRST, ...JSON.parse(await readFile(FILE, 'utf8')) };
    return { ...kept, kinds: [...kept.kinds, ...START.known.filter((k) => !kept.known.includes(k))], known: START.known };
  } catch (error) {
    if (error.code === 'ENOENT') return { ...START };
    throw error;
  }
}
async function save(settings) {
  await writeFile(DRAFT, `${JSON.stringify(settings, null, 2)}\n`);
  await rename(DRAFT, FILE);
}
// One change after the other: an update that ends must not undo a click
let last = Promise.resolve();
function inTurn(act) {
  const done = last.then(act);
  last = done.catch(() => {});
  return done;
}

const choicesOf = ({ on, kinds, muted, words }) => ({ isAvailable, on, kinds, muted, words });
export const readChoices = async () => choicesOf(await readNotify());

const keyOf = (t, d) => `${t.id} ${d.date} ${d.name}`;
function endsSoon(tools) {
  const today = new Date().toISOString().slice(0, 10);
  const limit = new Date(Date.now() + SOON * 864e5).toISOString().slice(0, 10);
  // "Not before" is not a day when something ends
  return tools.flatMap((t) => (t.deadlines ?? []).filter((d) => d.kind !== 'earliest' && d.date >= today && d.date <= limit).map((d) => ({ tool: t, ...d })));
}
// The press can date or name the same hack otherwise a few hours later: one of the same company and the same days is the same
const harmOf = (tools) => [...new Map(tools.flatMap((t) => (t.company?.events ?? []).filter((e) => e.kind === 'incident').map((e) => [`hack ${t.company.name} ${e.date}`, { company: t.company.name, ...e }]))).entries()];
const dayIn = (key) => Date.parse(key.slice(-10));
const isTold = (key, told) => told.some((o) => o.slice(0, -10) === key.slice(0, -10) && Math.abs(dayIn(o) - dayIn(key)) <= SOON * 864e5);
// All that this build holds is known: only what comes later will be told. A CEO that could not be read keeps the last name
function upTo(settings, { updated, tools }) {
  const ceos = Object.fromEntries(tools.filter((t) => t.company?.ceo).map((t) => [t.company.name, t.company.ceo.name]));
  return { ...settings, at: updated, ceos: { ...settings.ceos, ...ceos }, told: [...endsSoon(tools).map((d) => keyOf(d.tool, d)), ...harmOf(tools).map(([key]) => key)] };
}

export function changeChoices(body, data) {
  const words = (list) => (Array.isArray(list) ? list.filter((w) => typeof w === 'string').slice(0, 500) : []);
  return inTurn(async () => {
    const before = await readNotify();
    const wanted = { ...before, on: body.on === true, kinds: words(body.kinds).filter((k) => Object.hasOwn(KINDS, k)), muted: words(body.muted) };
    // Just turned on: what is already in the page is not told
    const settings = wanted.on && !before.on ? upTo(wanted, data) : wanted;
    await save(settings);
    return choicesOf(settings);
  });
}

// The words to watch, which the page marks too, even without the notifications
export function changeWords(list) {
  const words = cleanWords(list);
  return inTurn(async () => {
    const settings = { ...await readNotify(), words };
    await save(settings);
    return choicesOf(settings);
  });
}

// What to tell of a build, by kind, for the tools that are not muted. A word to watch is told whatever the kind of its news
function importantIn({ tools, entries }, { at, kinds, muted, words, ceos, told }) {
  const wordsIn = finderOf(words);
  const heard = tools.filter((t) => !muted.includes(t.id));
  const names = new Map(heard.map((t) => [t.id, t.name]));
  const news = entries.filter((e) => e.found > at).flatMap((e) => {
    const id = [e.tool, ...(e.also ?? [])].find((i) => names.has(i));
    if (!id) return [];
    const [word] = kinds.includes(e.type) ? [] : wordsIn(e);
    return [{ kind: e.type, word, text: `${names.get(id)}: ${e.title}` }];
  });
  const ends = endsSoon(heard).filter((d) => !told.includes(keyOf(d.tool, d))).map((d) => ({ kind: 'deadline', text: `${d.tool.name}: ${d.name} (${d.date})` }));
  const changed = new Map(heard.map((t) => t.company).filter((c) => c?.ceo && ceos[c.name] && ceos[c.name] !== c.ceo.name).map((c) => [c.name, c.ceo.name]));
  const heads = [...changed].map(([company, name]) => ({ kind: 'ceo', text: `${company}: ${name}, after ${ceos[company]}` }));
  // Older ones were only found late
  const harm = harmOf(heard).filter(([key]) => Date.now() - dayIn(key) < SOON * 864e5 && !isTold(key, told)).map(([, e]) => ({ kind: 'incident', text: `${e.company}: ${e.title}` }));
  return [...news, ...harm, ...ends, ...heads].filter((n) => n.word || kinds.includes(n.kind));
}

const labelOf = ({ kind, word }) => (word ? `Word to watch: ${word}` : KINDS[kind]);
// Windows shows a title and two texts: the first ones, then how many others there are
const SHOWN = 3;
function linesOf(list) {
  if (list.length === 1) return [labelOf(list[0]), list[0].text];
  const more = list.length - SHOWN;
  const texts = list.slice(0, SHOWN).map((n) => `${labelOf(n)}. ${n.text}`);
  return [`${list.length} important pieces of news`, [...texts, ...(more > 0 ? [`and ${more} more`] : [])].join('\n')];
}

// Windows asks a name and an icon for the program that notifies: they are written for this account only.
// The text goes through the environment, so that a title is never read as a command
const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$key = 'HKCU:\Software\Classes\AppUserModelId\ReleaseTracker'
if (-not (Test-Path $key)) { New-Item $key -Force | Out-Null }
Set-ItemProperty $key DisplayName 'Release Tracker'
Set-ItemProperty $key IconUri $env:TOAST_ICON
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime] | Out-Null
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml($env:TOAST_XML)
$notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('ReleaseTracker')
$notifier.Show((New-Object Windows.UI.Notifications.ToastNotification $xml))
[Console]::Out.Write($notifier.Setting)
`;
const inXml = (s) => s.replaceAll(/[&<>"']/g, (c) => `&#${c.codePointAt(0)};`).replaceAll(/(?!\n)\p{Cc}/gu, ' ');
function toast(lines, url) {
  const texts = lines.map((l) => `<text>${inXml(l)}</text>`).join('');
  const xml = `<toast activationType="protocol" launch="${inXml(url)}"><visual><binding template="ToastGeneric">${texts}</binding></visual></toast>`;
  const powershell = join(process.env.SystemRoot ?? String.raw`C:\Windows`, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const args = ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SCRIPT, 'utf16le').toString('base64')];
  return new Promise((resolve, reject) => {
    execFile(powershell, args, { env: { ...process.env, TOAST_XML: xml, TOAST_ICON: ICON }, windowsHide: true, timeout: 30_000 }, (error, stdout) => {
      if (error) reject(new Error('Windows did not take the notification.'));
      else if (stdout.trim() !== 'Enabled') reject(new Error('Windows blocks the notifications of Release Tracker: allow them in Settings, System, Notifications.'));
      else resolve();
    });
  });
}
export const sendTest = (url) => toast(['Release Tracker', 'The notifications work. A click opens the page.'], url);

// After an update: one notification for all that is important in it. isQuiet: the user is in front of the page, nothing is sent
export function notifyNews(data, url, isQuiet = false) {
  return inTurn(async () => {
    const settings = await readNotify();
    if (!isAvailable || !settings.on || data.updated <= settings.at) return;
    const list = isQuiet ? [] : importantIn(data, settings);
    // Written first: a notification that fails is not sent again every hour
    await save(upTo(settings, data));
    if (list.length) await toast(linesOf(list), list.every((n) => n.kind === 'deadline') ? `${url}#deadlines` : url);
  });
}
