// The Release Tracker app: serves the page on this computer only and lets it add or remove a tool.
// node app.mjs, then open the address it shows; node app.mjs --open opens it in the browser.
// It takes the port of its last start when it is free (4321 the first time), else a free one; PORT=<port> asks for another one first.
import { execFile, spawn } from 'node:child_process';
import { watchFile } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeBackup, restoreBackup } from './backup-lib.mjs';
import { nameCompany, namesLike, priceOf } from './company-lib.mjs';
import { changeChoices, changeWords, isAvailable, notifyNews, readChoices, sendTest } from './notify-lib.mjs';
import { cleaned, readSaved, saveEntry, unsaveEntry } from './saved-lib.mjs';
import { discover, iconOf, iconOfCompany } from './site-lib.mjs';
import { canStart, setStartup, startsWithWindows } from './startup-lib.mjs';
import { asideTools, complete, editTool, fieldsOf, forgetTool, isBare, makeTool, pressSource, readTools, removedTools, removeTools, restoreTool, sameCompany, saveTools, setUsed } from './tools-lib.mjs';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const DIST = join(ROOT, 'dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.xml': 'application/atom+xml', '.png': 'image/png', '.ttf': 'font/ttf' };
// The browsers send release-tracker.localhost to this computer: the address names the app
const NAMES = ['release-tracker.localhost', '127.0.0.1', 'localhost'];
const PORT_FILE = join(ROOT, '.port');
let port = 0;
const address = () => `http://release-tracker.localhost:${port}/`;
let busy = false;
// The pages open in the browser, each with its stream of events: they reload when they are told
const pages = new Set();
const INDEX = join(DIST, 'index.html');
// The time a page left open takes to find the app again after it starts (it tries every second)
const WAIT = 2500;

// Rebuilds the page; only the tools of `only` are read again, the others come from the last build;
// without `only`, every tool is read again, and the pages open say so. Started without a window, the app must not open one for the build
let updating = false;
async function build(only) {
  if (only) return runBuild(only);
  await sayUpdating(true);
  try {
    return await runBuild();
  } finally {
    await sayUpdating(false);
  }
}
async function sayUpdating(value) {
  updating = value;
  const built = await builtAt().catch(() => 0);
  for (const page of pages) tell(page, { built, updating });
}
function runBuild(only) {
  const args = only ? ['build.mjs', `--only=${only.join(',')}`] : ['build.mjs'];
  return new Promise((resolve) => {
    execFile(process.execPath, args, { cwd: ROOT, timeout: 300_000, windowsHide: true }, (error, stdout, stderr) => resolve({ error, log: `${stdout}${stderr}` }));
  });
}

const readBuild = async () => JSON.parse(await readFile(join(DIST, 'data.json'), 'utf8'));
// Tells Windows what is important in the last build; a notification that fails does not stop the app
async function tellNews(isQuiet) {
  try {
    await notifyNews(await readBuild(), address(), isQuiet);
  } catch (error) {
    console.error(`The notification was not sent: ${error.message}`);
  }
}

// While the app runs, the page reads every tool again when its last build is an hour old:
// at the start, then every 10 minutes it checks (a computer that wakes up catches up at once)
const REFRESH = 60 * 60_000;
const CHECK = 10 * 60_000;
async function refresh() {
  const age = Date.now() - await builtAt().catch(() => 0);
  if (busy || age < REFRESH) return;
  busy = true;
  try {
    const { error } = await build();
    if (error) console.error('The page could not be updated: the app tries again in 10 minutes.');
    // One source that does not answer is an error too, but the others can have news
    await tellNews(false);
  } catch (error) {
    console.error(`The page could not be updated: ${error.message}. The app tries again in 10 minutes.`);
  } finally {
    busy = false;
  }
}

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

async function readBody(req, longest = 10_000) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > longest) throw new Error('The request is too long.');
  }
  return JSON.parse(body || '{}');
}

// Only this page may change the tools: another site open in the browser cannot (same host and origin)
const fromPage = (req) => NAMES.some((name) => req.headers.host === `${name}:${port}`) && req.headers.origin === `http://${req.headers.host}`;
const isAddress = (u) => typeof u === 'string' && u.startsWith('https://');

// The search of feeds for the page: Feedly does not let a page of another site ask it
async function searchFeeds(res, query) {
  try {
    const feedly = await fetch(`https://cloud.feedly.com/v3/search/feeds?count=6&query=${encodeURIComponent(decodeURIComponent(query))}`, { signal: AbortSignal.timeout(15_000) });
    if (!feedly.ok) return send(res, 502, { error: `Feedly answered ${feedly.status}: try again later.` });
    return send(res, 200, { results: (await feedly.json()).results ?? [] });
  } catch {
    return send(res, 502, { error: 'Feedly could not be reached: check the Internet connection.' });
  }
}

// The names proposed while one is typed, kept for the next time that the same letters are typed
const namesKept = new Map();
async function searchNames(res, query) {
  const words = decodeURIComponent(query).trim().toLowerCase();
  if (words.length < 2) return send(res, 200, { names: [] });
  if (!namesKept.has(words)) {
    const { names, isWhole } = await namesLike(words);
    if (!names.length || !isWhole) return send(res, 200, { names });
    if (namesKept.size >= 200) namesKept.clear();
    namesKept.set(words, names);
  }
  return send(res, 200, { names: namesKept.get(words) });
}

// The logo of a proposed French company, whose site the register does not give: its SIREN, then its name
const iconsKept = new Map();
async function searchIcon(res, query) {
  const [, siren, name] = /^(\d{9}) (.+)$/.exec(decodeURIComponent(query)) ?? [];
  if (!siren) return send(res, 400, { error: 'Give a SIREN and a name.' });
  if (iconsKept.size >= 200) iconsKept.clear();
  // Two pages that ask at once wait for the same answer; a failure is asked again
  if (!iconsKept.has(siren)) iconsKept.set(siren, iconOfCompany(name, siren).catch(() => { iconsKept.delete(siren); }));
  return send(res, 200, { icon: await iconsKept.get(siren) ?? null });
}

// The icon that Feedly knows for a feed
async function feedIcon(feed) {
  const stream = encodeURIComponent(`feed/${feed}`);
  const info = await fetch(`https://cloud.feedly.com/v3/feeds/${stream}`, { signal: AbortSignal.timeout(15_000) }).then((r) => r.json()).catch(() => ({}));
  return [info.iconUrl, info.visualUrl].find(isAddress);
}

// Without a repository, the icon that Feedly knows for the feed, or else the one of its site
async function addIcon(tool) {
  const feed = tool.sources.find((s) => s.type === 'feedly')?.feed;
  if (tool.logo || tool.logoUrl) return;
  const icon = (feed && await feedIcon(feed)) ?? (tool.site && await siteIcon(tool.site));
  if (icon) tool.logoUrl = icon;
}

async function siteIcon(site) {
  const address = `https://icons.duckduckgo.com/ip3/${new URL(site).host}.ico`;
  const isKnown = await fetch(address, { signal: AbortSignal.timeout(10_000) }).then((r) => r.ok).catch(() => false);
  // DuckDuckGo does not know the small sites (Flaminem)
  return isKnown ? address : iconOf(site).catch(() => undefined);
}

// Builds the page with a new tool, and counts its news
async function buildOne({ id }) {
  await build([id]);
  const data = JSON.parse(await readFile(join(DIST, 'data.json'), 'utf8'));
  return { data, count: data.entries.filter((e) => e.tool === id || e.also?.includes(id)).length };
}

async function addTool(req, res, tools) {
  let tool;
  let anyway;
  try {
    const body = await readBody(req);
    anyway = body.anyway === true;
    tool = makeTool(tools, body);
    if (isAddress(body.site)) tool.site = new URL(body.site).origin;
    await nameCompany(tool);
  } catch (error) {
    return send(res, 400, { error: error.message });
  }
  // With its name alone, its feed and its site are looked for
  const found = isBare(tool) && await discover(tool).catch(() => null);
  if (found) complete(tools, tool, found);
  // Its company is already followed: the page asks first, then the tools share one card of company
  const lastBuild = await readFile(join(DIST, 'data.json'), 'utf8').then(JSON.parse).catch(() => ({ tools: [] }));
  const same = sameCompany(tools, tool, Object.fromEntries(lastBuild.tools.map((t) => [t.id, t.company?.name])));
  if (same && !anyway) return send(res, 409, { error: same.text, ask: true });
  if (same) tool.company = same.company;
  await addIcon(tool);
  const aside = await asideTools();
  await saveTools([...tools, tool]);
  let { data, count } = await buildOne(tool);
  // Its site answered a moment ago: a failure that passes must not leave it for the press
  if (!count && found) ({ data, count } = await buildOne(tool));
  if (!count && found) {
    // What its name gave has no news: the articles of the press are left
    tool.sources = [pressSource(tool.name)];
    await saveTools([...tools, tool]);
    ({ data, count } = await buildOne(tool));
  }
  if (!count) {
    // Nothing could be read: the tool is not kept, and the tools set aside are as before
    await saveTools(tools, aside);
    await build([]);
    return send(res, 422, { error: `Nothing was found for ${tool.name} at these addresses: check them and try again.` });
  }
  const failed = data.tools.find((t) => t.id === tool.id).failed.map((f) => f.name);
  return send(res, 201, { name: tool.name, found: count, failed });
}

// Changes a tool that is followed; when one of its new sources cannot be read, the tool stays as it was
async function changeTool(req, res, tools, id) {
  const index = tools.findIndex((t) => t.id === id);
  if (index < 0) return send(res, 404, { error: 'This tool is no longer followed.' });
  let tool;
  try {
    tool = editTool(tools, id, await readBody(req));
    if (tool.siren !== tools[index].siren) await nameCompany(tool);
  } catch (error) {
    return send(res, 400, { error: error.message });
  }
  await addIcon(tool);
  await saveTools(tools.with(index, tool));
  await build([id]);
  const data = JSON.parse(await readFile(join(DIST, 'data.json'), 'utf8'));
  const failed = data.tools.find((t) => t.id === id).failed.map((f) => f.name);
  const wrong = tool.sources.find((s) => !tools[index].sources.includes(s) && failed.includes(s.name));
  if (wrong) {
    await saveTools(tools);
    await build([id]);
    return send(res, 422, { error: `${wrong.repo ?? wrong.feed ?? wrong.query} could not be read: ${tools[index].name} stays as it was. Check it and try again.` });
  }
  return send(res, 200, { name: tool.name, failed });
}

// The version of a tool that the user has: the page is built again from the last news, and the tool read only when its lines of versions are not known yet
async function changeVersion(req, res, tools, id) {
  if (!tools.some((t) => t.id === id)) return send(res, 404, { error: 'This tool is no longer followed.' });
  try {
    await setUsed(tools, id, (await readBody(req)).version);
  } catch (error) {
    return send(res, 400, { error: error.message });
  }
  const isKnown = (await readBuild()).tools.find((t) => t.id === id)?.lifecycle?.lines;
  await build(isKnown ? [] : [id]);
  return send(res, 200, { changed: true });
}

async function stopFollowing(res, tools, id) {
  const tool = tools.find((t) => t.id === id);
  if (!tool) return send(res, 404, { error: 'This tool is no longer followed.' });
  await removeTools(tools, [tool]);
  await build([]);
  return send(res, 200, { name: tool.name });
}
// Several at once, with one build; those that are no longer followed are left out
async function stopFollowingSeveral(req, res, tools) {
  let gone;
  try {
    const { ids } = await readBody(req);
    if (!Array.isArray(ids)) throw new Error('Give the tools to remove.');
    gone = tools.filter((t) => ids.includes(t.id));
  } catch (error) {
    return send(res, 400, { error: error.message });
  }
  if (!gone.length) return send(res, 404, { error: 'These tools are no longer followed.' });
  await removeTools(tools, gone);
  await build([]);
  return send(res, 200, { names: gone.map((t) => t.name) });
}

// Follows again a tool that was removed, as it was
async function followAgain(res, tools, id) {
  const tool = (await removedTools()).find((t) => t.id === id);
  if (!tool) return send(res, 404, { error: 'This tool is already followed.' });
  try {
    await restoreTool(tools, tool);
  } catch (error) {
    return send(res, 400, { error: error.message });
  }
  await build([id]);
  return send(res, 200, { name: tool.name });
}

// Forgets for good a tool added here, then removed
async function forget(res, id) {
  return await forgetTool(id) ? send(res, 200, { forgotten: true }) : send(res, 404, { error: 'This tool is already forgotten.' });
}

// Started without a window (the shortcut of the Desktop), the app stops from the page
// Once it has answered, the app stops at once and its port closes
function stop(res) {
  res.on('finish', () => process.exit(0));
  send(res, 200, { stopped: true });
}

// Reads every tool again now, without waiting for the next hour
async function updateNow(res) {
  const before = await builtAt().catch(() => 0);
  const { log } = await build();
  await tellNews(true);
  // One source that does not answer is an error of the build, but the page was built: it names this source
  if (await builtAt().catch(() => 0) > before) return send(res, 200, { updated: true });
  console.error(log);
  return send(res, 502, { error: 'No source could be read, the page keeps its last news: check the Internet connection.' });
}

// The data of another computer, or those of a day before, in the place of those of this one
const LONGEST_FILE = 20_000_000;
async function importAll(req, res) {
  let done;
  try {
    done = await restoreBackup(await readBody(req, LONGEST_FILE), await readBuild());
  } catch (error) {
    return send(res, 400, { error: error instanceof SyntaxError ? 'This file is not an export of Release Tracker.' : error.message });
  }
  await build(done.read);
  return send(res, 200, { tools: done.tools, saved: done.saved });
}

// What the page can change, by method and address; the id of the tool is in the address
const CHANGES = [
  ['POST', /^\/api\/tools$/, ({ req, res, tools }) => addTool(req, res, tools)],
  ['DELETE', /^\/api\/tools$/, ({ req, res, tools }) => stopFollowingSeveral(req, res, tools)],
  ['PUT', /^\/api\/backup$/, ({ req, res }) => importAll(req, res)],
  ['POST', /^\/api\/update$/, ({ res }) => updateNow(res)],
  ['POST', /^\/api\/stop$/, ({ res }) => stop(res)],
  ['DELETE', /^\/api\/tools\/([a-z0-9-]+)$/, ({ res, tools, id }) => stopFollowing(res, tools, id)],
  ['PUT', /^\/api\/tools\/([a-z0-9-]+)$/, ({ req, res, tools, id }) => changeTool(req, res, tools, id)],
  ['PUT', /^\/api\/tools\/([a-z0-9-]+)\/version$/, ({ req, res, tools, id }) => changeVersion(req, res, tools, id)],
  ['POST', /^\/api\/tools\/([a-z0-9-]+)\/restore$/, ({ res, tools, id }) => followAgain(res, tools, id)],
  ['DELETE', /^\/api\/removed\/([a-z0-9-]+)$/, ({ res, id }) => forget(res, id)],
];
function change(req, res, tools) {
  for (const [method, url, act] of CHANGES) {
    const match = req.method === method && url.exec(req.url);
    if (match) return act({ req, res, tools, id: match[1] });
  }
  return send(res, 404, { error: 'Unknown request.' });
}

// The prices of the shares now, for the page: asked again when the last ones are a minute old, however many pages are open
const MINUTE = 60_000;
let prices = { at: 0, list: {} };
async function readPrices() {
  if (Date.now() - prices.at < MINUTE) return prices.list;
  const { tools } = JSON.parse(await readFile(join(DIST, 'data.json'), 'utf8'));
  const symbols = [...new Set(tools.flatMap(({ company }) => [company?.symbol, ...(company?.coins ?? []).map((c) => c.symbol)]).filter(Boolean))];
  const found = await Promise.all(symbols.map(async (symbol) => [symbol, await priceOf(symbol).catch(() => prices.list[symbol])]));
  prices = { at: Date.now(), list: Object.fromEntries(found.filter(([, stock]) => stock)) };
  return prices.list;
}

const builtAt = async () => (await stat(INDEX)).mtimeMs;
const tell = (res, message) => res.write(`data: ${JSON.stringify(message)}\n\n`);

// The stream of a page: the time of the last build, then a message each time it should reload
async function events(req, res) {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
  res.write('retry: 1000\n\n');
  pages.add(res);
  req.on('close', () => pages.delete(res));
  tell(res, { built: await builtAt(), updating });
}

// Started again while it runs: the pages open reload, instead of a new tab
function showPages(res) {
  for (const page of pages) tell(page, { reload: true });
  return send(res, 200, { shown: pages.size });
}

async function listTools(res, tools) {
  const own = new Set((await asideTools()).map((t) => t.id));
  const removed = (await removedTools()).map(({ id, name, logo, logoUrl }) => ({ id, name, logo: logo ? `logos/${logo}` : logoUrl, own: own.has(id) }));
  return send(res, 200, { tools: tools.map(fieldsOf), removed });
}

// The news saved for later: read, saved or taken out
async function savedNews(req, res) {
  if (req.method === 'GET') return send(res, 200, { saved: await readSaved() });
  const act = req.method === 'PUT' ? saveEntry : unsaveEntry;
  let entry;
  try {
    entry = await readBody(req);
    if (req.method === 'PUT') entry = cleaned(entry);
  } catch (error) {
    return send(res, 400, { error: error.message });
  }
  await act(entry);
  return send(res, 200, { saved: req.method === 'PUT' });
}

// The notifications: what the user wants to be told, and a first one to see that they work
async function changeNotify(req, res) {
  if (!isAvailable) return send(res, 400, { error: 'The notifications need Windows.' });
  try {
    return send(res, 200, await changeChoices(await readBody(req), await readBuild()));
  } catch (error) {
    return send(res, 400, { error: error.message });
  }
}
async function watchWords(req, res) {
  try {
    return send(res, 200, await changeWords((await readBody(req)).words));
  } catch (error) {
    return send(res, 400, { error: error.message });
  }
}
async function testNotify(req, res) {
  if (!isAvailable) return send(res, 400, { error: 'The notifications need Windows.' });
  try {
    await sendTest(address());
    return send(res, 200, { sent: true });
  } catch (error) {
    return send(res, 502, { error: error.message });
  }
}

// The start with Windows
async function changeStartup(req, res) {
  if (!canStart) return send(res, 400, { error: 'The start with the computer needs Windows.' });
  try {
    return send(res, 200, { canStart, on: await setStartup((await readBody(req)).on === true) });
  } catch (error) {
    return send(res, 502, { error: error.message });
  }
}

const SEARCHES = { feeds: searchFeeds, names: searchNames, icon: searchIcon };
// The requests that do not change the tools: an update under way does not refuse them
const ANSWERS = {
  'GET /api/status': async (req, res) => send(res, 200, { app: 'release-tracker', built: await builtAt() }),
  'GET /api/prices': async (req, res) => send(res, 200, { prices: await readPrices() }),
  'GET /api/events': events,
  'GET /api/tools': async (req, res) => listTools(res, await readTools()),
  'POST /api/show': (req, res) => showPages(res),
  'GET /api/saved': savedNews,
  'PUT /api/saved': savedNews,
  'DELETE /api/saved': savedNews,
  'GET /api/notify': async (req, res) => send(res, 200, await readChoices()),
  'PUT /api/notify': changeNotify,
  'POST /api/notify/test': testNotify,
  'GET /api/backup': async (req, res) => send(res, 200, await makeBackup()),
  'PUT /api/words': watchWords,
  'GET /api/startup': async (req, res) => send(res, 200, { canStart, on: startsWithWindows() }),
  'PUT /api/startup': changeStartup,
};
async function api(req, res) {
  if (req.method !== 'GET' && !fromPage(req)) return send(res, 403, { error: 'Only the Release Tracker page can change the tools.' });
  const answer = ANSWERS[`${req.method} ${req.url}`];
  if (answer) return answer(req, res);
  const search = req.method === 'GET' && /^\/api\/(feeds|names|icon)\?q=([^&]{1,200})$/.exec(req.url);
  if (search) return SEARCHES[search[1]](res, search[2]);
  const tools = await readTools();
  if (busy) return send(res, 409, { error: 'The page is being updated: try again in a moment.' });
  busy = true;
  try {
    return await change(req, res, tools);
  } finally {
    busy = false;
  }
}

async function file(req, res) {
  const path = normalize(join(DIST, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (path !== DIST && !path.startsWith(DIST + sep)) return res.writeHead(404).end();
  try {
    const target = path === DIST || path.endsWith(sep) ? join(path, 'index.html') : path;
    const body = await readFile(target);
    res.writeHead(200, { 'content-type': TYPES[extname(target)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}

function openPage() {
  if (!process.argv.includes('--open')) return;
  const url = address();
  console.log(`Opening ${url} in the browser`);
  const [command, args] = { win32: ['cmd', ['/c', 'start', '', url]], darwin: ['open', [url]] }[process.platform] ?? ['xdg-open', [url]];
  execFile(command, args, { windowsHide: true }, () => {});
}

const server = createServer((req, res) => {
  (req.url.startsWith('/api/') ? api(req, res) : file(req, res)).catch((error) => {
    console.error(error);
    if (!res.headersSent) send(res, 500, { error: 'Something went wrong: start the app again and try once more.' });
  });
});
// Asks the app that runs to reload its pages; false when no page is open
async function showRunning(wanted) {
  try {
    const res = await fetch(`http://127.0.0.1:${wanted}/api/show`, { method: 'POST', headers: { origin: `http://127.0.0.1:${wanted}` }, signal: AbortSignal.timeout(2000) });
    return (await res.json()).shown > 0;
  } catch {
    return false;
  }
}

// Whether Release Tracker already answers on this port
async function runsOn(wanted) {
  try {
    const res = await fetch(`http://127.0.0.1:${wanted}/api/status`, { signal: AbortSignal.timeout(2000) });
    return (await res.json()).app === 'release-tracker';
  } catch {
    return false;
  }
}

const listen = (wanted) => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(wanted, '127.0.0.1', () => {
    server.off('error', reject);
    resolve(server.address().port);
  });
});

// The files of the app itself: build.mjs and the page (page.html, page.css, page.js) are read again at each build, these only when the app starts
const CODE = ['app.mjs', 'backup-lib.mjs', 'company-lib.mjs', 'incident-lib.mjs', 'notify-lib.mjs', 'saved-lib.mjs', 'site-lib.mjs', 'startup-lib.mjs', 'tools-lib.mjs', 'used-lib.mjs', 'words-lib.mjs'].map((name) => join(ROOT, name));
const isValid = (path) => new Promise((resolve) => {
  execFile(process.execPath, ['--check', path], { windowsHide: true }, (error) => resolve(!error));
});

// Its code has changed (an update): the app starts again by itself, and the pages open find it on the same port.
// It waits for the end of a change of the tools, and keeps running when the new code cannot be read
async function restart() {
  if (busy) return restartSoon();
  busy = true;
  if ((await Promise.all(CODE.map(isValid))).includes(false)) {
    busy = false;
    return console.error('The new code of the app has an error: the app keeps running with the old one.');
  }
  console.log('The code of the app has changed: it starts again.');
  server.close(() => {
    spawn(process.execPath, ['app.mjs'], { cwd: ROOT, detached: true, stdio: 'ignore', windowsHide: true }).unref();
    process.exit(0);
  });
  return server.closeAllConnections();
}
// Several files are often saved together: one start for all of them
let restarting;
function restartSoon() {
  clearTimeout(restarting);
  restarting = setTimeout(restart, 2000);
}

process.title = 'Release Tracker';
// The port of the last start, so that a page left open finds the app again
const wanted = Number(process.env.PORT) || Number(await readFile(PORT_FILE, 'utf8').catch(() => '')) || 4321;
if (await runsOn(wanted)) {
  // The app already runs: its pages reload, or one opens when there is none
  port = wanted;
  console.log(`Release Tracker already runs: ${address()}`);
  if (process.argv.includes('--open') && await showRunning(wanted)) console.log('Its page reloads in the browser');
  else openPage();
} else {
  try {
    port = await listen(wanted);
  } catch (error) {
    if (!['EADDRINUSE', 'EACCES'].includes(error.code)) throw error;
    // Another program uses this port: the system gives a free one
    port = await listen(0);
  }
  if (!process.env.PORT) await writeFile(PORT_FILE, `${port}\n`);
  console.log(`Release Tracker: ${address()}  (Ctrl+C, close this window or Stop the app in the page to stop)`);
  // The page built again (a tool added, node build.mjs): the pages reload
  watchFile(INDEX, { interval: 1000 }, (now, before) => {
    if (now.mtimeMs !== before.mtimeMs) for (const page of pages) tell(page, { built: now.mtimeMs, updating });
  });
  // A page left open finds the app again and reloads: no new tab then
  setTimeout(() => pages.size || openPage(), WAIT);
  for (const path of CODE) {
    watchFile(path, { interval: 2000 }, (now, before) => {
      if (now.mtimeMs !== before.mtimeMs) restartSoon();
    });
  }
  setInterval(refresh, CHECK);
  await refresh();
}
