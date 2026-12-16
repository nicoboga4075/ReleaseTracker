// The Release Tracker app: serves the page on this computer only and lets it add or remove a tool.
// node app.mjs, then open the address it shows (PORT=4321 by default); node app.mjs --open opens it in the browser.
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findTool, makeTool, readTools, saveTools } from './tools-lib.mjs';

const PORT = Number(process.env.PORT) || 4321;
const ROOT = fileURLToPath(new URL('.', import.meta.url));
const DIST = join(ROOT, 'dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.xml': 'application/atom+xml', '.png': 'image/png', '.ttf': 'font/ttf' };
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
let busy = false;

// Rebuilds the page; only the tools of `only` are read again, the others come from the last build
function build(only) {
  return new Promise((resolve) => {
    execFile(process.execPath, ['build.mjs', `--only=${only.join(',')}`], { cwd: ROOT, timeout: 300_000 }, (error, stdout, stderr) => resolve({ error, log: `${stdout}${stderr}` }));
  });
}

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

async function readBody(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 10_000) throw new Error('The request is too long.');
  }
  return JSON.parse(body || '{}');
}

// Only this page may change the tools: another site open in the browser cannot (same host and origin)
const fromPage = (req) => HOSTS.has(req.headers.host) && req.headers.origin === `http://${req.headers.host}`;
const isAddress = (u) => typeof u === 'string' && u.startsWith('https://');

// The search of feeds for the page: Feedly lets only a page opened as a file ask it directly
async function searchFeeds(res, query) {
  try {
    const feedly = await fetch(`https://cloud.feedly.com/v3/search/feeds?count=6&query=${encodeURIComponent(decodeURIComponent(query))}`, { signal: AbortSignal.timeout(15_000) });
    if (!feedly.ok) return send(res, 502, { error: `Feedly answered ${feedly.status}: try again later.` });
    return send(res, 200, { results: (await feedly.json()).results ?? [] });
  } catch {
    return send(res, 502, { error: 'Feedly could not be reached: check the Internet connection.' });
  }
}

// The icon that Feedly knows for a feed
async function feedIcon(feed) {
  const stream = encodeURIComponent(`feed/${feed}`);
  const info = await fetch(`https://cloud.feedly.com/v3/feeds/${stream}`, { signal: AbortSignal.timeout(15_000) }).then((r) => r.json()).catch(() => ({}));
  return [info.iconUrl, info.visualUrl].find(isAddress);
}

async function addTool(req, res, tools) {
  let tool;
  try {
    tool = makeTool(tools, await readBody(req));
  } catch (error) {
    return send(res, 400, { error: error.message });
  }
  // Without a repository, the icon that Feedly knows for the feed
  const feed = tool.sources.find((s) => s.type === 'feedly')?.feed;
  if (!tool.logoUrl && feed) {
    const icon = await feedIcon(feed);
    if (icon) tool.logoUrl = icon;
  }
  await saveTools([...tools, tool]);
  await build([tool.id]);
  const data = JSON.parse(await readFile(join(DIST, 'data.json'), 'utf8'));
  const found = data.entries.filter((e) => e.tool === tool.id).length;
  if (!found) {
    // Nothing could be read: the tool is not kept
    await saveTools(tools);
    await build([]);
    return send(res, 422, { error: `Nothing was found for ${tool.name} at these addresses: check them and try again.` });
  }
  const failed = data.tools.find((t) => t.id === tool.id).failed.map((f) => f.name);
  return send(res, 201, { name: tool.name, found, failed });
}

async function removeTool(res, tools, word) {
  const index = findTool(tools, word);
  if (index < 0) return send(res, 404, { error: 'This tool is no longer followed.' });
  const [removed] = tools.splice(index, 1);
  await saveTools(tools);
  await build([]);
  return send(res, 200, { name: removed.name });
}

// Started without a window (the shortcut of the Desktop), the app stops from the page
function stop(res) {
  send(res, 200, { stopped: true });
  setTimeout(() => process.exit(0), 200);
}

function change(req, res, tools) {
  if (req.method === 'POST' && req.url === '/api/tools') return addTool(req, res, tools);
  if (req.method === 'POST' && req.url === '/api/stop') return stop(res);
  const match = req.method === 'DELETE' && /^\/api\/tools\/([a-z0-9-]+)$/.exec(req.url);
  if (match) return removeTool(res, tools, match[1]);
  return send(res, 404, { error: 'Unknown request.' });
}

async function api(req, res) {
  if (req.method !== 'GET' && !fromPage(req)) return send(res, 403, { error: 'Only the Release Tracker page can change the tools.' });
  const search = req.method === 'GET' && /^\/api\/feeds\?q=([^&]{1,200})$/.exec(req.url);
  if (search) return searchFeeds(res, search[1]);
  const tools = await readTools();
  if (req.method === 'GET' && req.url === '/api/tools') return send(res, 200, { tools: tools.map(({ id, name }) => ({ id, name })) });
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
  const url = `http://127.0.0.1:${PORT}/`;
  const [command, args] = { win32: ['cmd', ['/c', 'start', '', url]], darwin: ['open', [url]] }[process.platform] ?? ['xdg-open', [url]];
  execFile(command, args, () => {});
}

const server = createServer((req, res) => {
  (req.url.startsWith('/api/') ? api(req, res) : file(req, res)).catch((error) => {
    console.error(error);
    if (!res.headersSent) send(res, 500, { error: 'Something went wrong: start the app again and try once more.' });
  });
});
server.on('error', (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  // The app already runs: its page opens again
  console.log(`Release Tracker already runs: http://127.0.0.1:${PORT}`);
  openPage();
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Release Tracker: http://127.0.0.1:${PORT}  (Ctrl+C, close this window or Stop the app in the page to stop)`);
  openPage();
});
