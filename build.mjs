// Reads the official release notes of each tool and writes the page and its feed in dist/.
// No dependency: node build.mjs (Node.js 20 or later).
// node build.mjs --only=<id>,<id> reads only these tools again and keeps the others from the last build
// (dist/data.json), as the app does after a tool is added or removed.
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';

const FEED_ENTRIES = 100;
const now = new Date();

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (all, e) => {
  if (e[0] !== '#') return ENTITIES[e] ?? all;
  return String.fromCodePoint(/^#x/i.test(e) ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1)));
});
// Each tag becomes a space; a < without its > stays as it is
function stripTags(html) {
  let out = '';
  let from = 0;
  let open = html.indexOf('<');
  while (open >= 0) {
    const close = html.indexOf('>', open + 1);
    if (close < 0) break;
    if (close > open + 1) {
      out += `${html.slice(from, open)} `;
      from = close + 1;
    }
    open = html.indexOf('<', close + 1);
  }
  return out + html.slice(from);
}
// The zero-width spaces of some titles go away
const text = (html) => decode(stripTags(html)).replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.codePointAt(0)};`);
const shorten = (s, max = 220) => (s.length <= max ? s : `${s.slice(0, s.lastIndexOf(' ', max))}…`);
const day = (s) => new Date(`${s} UTC`);
const isAddress = (u) => typeof u === 'string' && u.startsWith('https://');

async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { 'user-agent': 'release-tracker' } });
  if (!res.ok) throw Object.assign(new Error(`${url} answered ${res.status}`), { status: res.status });
  return res;
}

// The feed of Claude only holds the latest entries: the pages of the changelog hold all of them.
async function claude() {
  const entries = [];
  for (let page = 1; page <= 200; page += 1) {
    let html;
    try {
      html = await (await get(`https://claude.com/changelog?page=${page}`)).text();
    } catch (error) {
      if (error.status === 404 && page > 1) break;
      throw error;
    }
    const posts = html.match(/<article[^>]*data-post[\s\S]*?<\/article>/g) ?? [];
    if (!posts.length) break;
    for (const post of posts) {
      const [, path, title] = /<h2[^>]*>\s*<a href="(\/changelog\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(post) ?? [];
      if (!path) continue;
      entries.push({
        title: text(title),
        url: `https://claude.com${path}`,
        date: day(/[A-Z][a-z]{2} \d{1,2}, \d{4}/.exec(post)?.[0]),
        summary: shorten(text(/<p[^>]*>([\s\S]*?)<\/p>/.exec(post)?.[1] ?? '')),
        stage: /\?stage=(\w+)/.exec(post)?.[1],
      });
    }
  }
  return entries;
}

// ChatGPT has no feed: its help page has one <h1> per day, then one <h2> per change.
async function chatgpt() {
  const url = 'https://help.openai.com/en/articles/6825453-chatgpt-release-notes';
  const html = await (await get(url)).text();
  const days = html.split(/<h1>(?=[A-Z][a-z]+ \d{1,2}, \d{4}<\/h1>)/).slice(1);
  return days.flatMap((part) => {
    const date = day(part.slice(0, part.indexOf('</h1>')));
    return part.split(/<h2[^>]*>/).slice(1).map((change) => {
      const [title, body = ''] = change.split('</h2>');
      const name = text(title);
      // The browser scrolls to the title on the page, where every change has the same address.
      const target = encodeURIComponent(name).replaceAll('-', '%2D');
      return { title: name, url: `${url}#:~:text=${target}`, date, summary: shorten(text(/<p[^>]*>([\s\S]*?)<\/p>/.exec(body)?.[1] ?? '')) };
    });
  });
}

// The Gemini app has no feed: its page has one <h2> per day (2026.12.15), then one <h3> per change.
async function gemini() {
  const url = 'https://gemini.google/release-notes/';
  const html = await (await get(`${url}?hl=en`)).text();
  return html.split('<h2').slice(1).flatMap((part) => {
    const date = /^[^>]*>(\d{4})\.(\d{2})\.(\d{2})<\/h2>/.exec(part);
    if (!date) return [];
    return part.split('<h3').slice(1).map((change) => {
      const title = text(/^[^>]*>([\s\S]*?)<\/h3>/.exec(change)?.[1] ?? '');
      const target = encodeURIComponent(title).replaceAll('-', '%2D');
      const summary = text(/<p[^>]*>([\s\S]*?)<\/p>/.exec(change)?.[1] ?? '').replace(/^What: /, '');
      return { title, url: `${url}#:~:text=${target}`, date: new Date(`${date[1]}-${date[2]}-${date[3]}T00:00:00Z`), summary: shorten(summary) };
    });
  });
}

async function dotnet() {
  const index = await (await get('https://builds.dotnet.microsoft.com/dotnet/release-metadata/releases-index.json')).json();
  const lists = await Promise.all(index['releases-index'].map(async (channel) => {
    const { releases } = await (await get(channel['releases.json'])).json();
    return releases.map((r) => {
      const fixes = r['cve-list']?.length ?? 0;
      return {
        title: `${channel.product} ${r['release-version']}`,
        url: r['release-notes'] ?? 'https://dotnet.microsoft.com/download/dotnet',
        date: day(r['release-date']),
        summary: [r.sdk?.version && `SDK ${r.sdk.version}`, fixes && `${fixes} security ${fixes > 1 ? 'fixes' : 'fix'}`].filter(Boolean).join(', '),
        stage: r.security || fixes ? 'security' : undefined,
      };
    });
  }));
  return lists.flat();
}

// Every version of python.org, with the address of its notes (the install manager included)
async function python() {
  const releases = await (await get('https://www.python.org/api/v2/downloads/release/?is_published=true')).json();
  return releases.map((r) => ({
    title: r.name,
    url: r.release_notes_url || `https://www.python.org/downloads/release/${r.slug}/`,
    date: new Date(r.release_date),
    summary: '',
    stage: r.pre_release ? 'beta' : undefined,
  }));
}

// A picture at twice the size it is shown: a browser that shrinks a picture of 2400 pixels
// to a thumbnail makes it blurry. The image services of Claude and OpenAI resize on request.
const THUMB_WIDTH = 480;
function thumbnail(address) {
  const url = new URL(address);
  // The pictures of anthropic.com keep their proportions when only the width is given
  if (['www-cdn.anthropic.com', 'cdn.sanity.io'].includes(url.host)) {
    url.searchParams.set('w', THUMB_WIDTH);
    return url.href;
  }
  if (!['assets.claude.com', 'images.ctfassets.net'].includes(url.host)) return address;
  const width = Number(url.searchParams.get('w'));
  const height = Number(url.searchParams.get('h'));
  url.searchParams.set('w', THUMB_WIDTH);
  url.searchParams.set('h', width && height ? Math.round((THUMB_WIDTH * height) / width) : Math.round((THUMB_WIDTH * 9) / 16));
  if (!url.searchParams.has('fit')) url.searchParams.set('fit', 'fill');
  return url.href;
}

// The minutes an article takes to read, at 230 words a minute, when the feed gives its whole text
function readingTime(html) {
  if (!html) return undefined;
  return Math.max(1, Math.round(text(html).split(' ').length / 230));
}

// Feedly reads the feeds of the sites every few minutes and keeps their pictures: its public API
// gives the latest 50 entries of a feed without an account.
function feedly(feed, type) {
  return async () => {
    const stream = encodeURIComponent(`feed/${feed}`);
    const api = `https://cloud.feedly.com/v3/streams/contents?count=100&streamId=${stream}`;
    const { items = [] } = await (await get(api)).json();
    return items.map((item) => ({
      title: text(item.title ?? ''),
      url: item.canonicalUrl ?? item.alternate?.[0]?.href ?? '',
      date: new Date(item.published),
      summary: shorten(text(item.summary?.content ?? item.content?.content ?? '')),
      image: isAddress(item.visual?.url) ? thumbnail(item.visual.url) : undefined,
      read: type ? readingTime(item.content?.content) : undefined,
      type,
    }));
  };
}

// The releases of a GitHub repository, from its Atom feed
async function github(repo) {
  const xml = await (await get(`https://github.com/${repo}/releases.atom`)).text();
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, entry]) => ({
    title: text(/<title>([\s\S]*?)<\/title>/.exec(entry)?.[1] ?? ''),
    url: /<link[^>]*href="([^"]+)"/.exec(entry)?.[1] ?? '',
    date: new Date(/<updated>([^<]+)/.exec(entry)?.[1]),
    summary: shorten(text(decode(/<content[^>]*>([\s\S]*?)<\/content>/.exec(entry)?.[1] ?? ''))),
  }));
}

// The kinds of source a tool of tools.json can use. A feed of articles gives the "article" type;
// "kind": "release" sorts its entries like release notes.
const READERS = {
  'claude-changelog': () => claude(),
  'chatgpt-release-notes': () => chatgpt(),
  'dotnet-releases': () => dotnet(),
  'python-releases': () => python(),
  'gemini-release-notes': () => gemini(),
  feedly: (source) => feedly(source.feed, source.kind === 'release' ? undefined : 'article')(),
  github: (source) => github(source.repo),
};

// The tools to follow: add or remove one with tools.mjs (node tools.mjs help)
const TOOLS = JSON.parse(await readFile(new URL('./tools.json', import.meta.url), 'utf8'));
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',').filter(Boolean);
const LAST = new URL('./dist/data.json', import.meta.url);
const lastBuild = existsSync(LAST) ? JSON.parse(await readFile(LAST, 'utf8')) : { tools: [], entries: [] };
const last = only ? lastBuild : { tools: [], entries: [] };

const MODEL = /\b(GPT-?\d|GPT-Live|o[1-9]\b|DALL.E|(Opus|Sonnet|Haiku|Fable|Mythos|Gemini) \d)/;
function typeOf({ title, summary = '', stage }) {
  if (stage === 'deprecated' || /\b(retir|sunset|deprecat|discontinu)/i.test(title)) return 'retired';
  if (stage === 'security' || /\bsecurity (release|fix|update)/i.test(`${title} ${summary}`)) return 'security';
  if (MODEL.test(title)) return 'model';
  if (stage === 'beta' || (/\b(alpha|beta|preview|rc)\b/i.test(title) && !/\bout of\b/i.test(title))) return 'beta';
  return 'update';
}

// The same page found twice (on its site and on Feedly) makes one entry, with the picture of Feedly.
const key = ({ url, title }) => `${url.split('?')[0].replace(/\/$/, '')} ${title}`.toLowerCase();

// Reads one source of a tool into found; throws when it gives nothing
async function readSource(tool, source, found) {
  const read = READERS[source.type];
  if (!read) throw new Error(`unknown type of source "${source.type}" in tools.json`);
  const list = (await read(source)).filter((e) => e.title && e.url.startsWith('https://') && e.date <= now);
  if (!list.length) throw new Error('no entry found, the format of the source may have changed');
  for (const e of list) {
    const known = found.get(key(e));
    if (known) {
      known.image ??= e.image;
      known.read ??= e.read;
      continue;
    }
    found.set(key(e), {
      tool: tool.id, type: e.type ?? typeOf(e), title: e.title, url: e.url,
      date: e.date.toISOString().slice(0, 10), summary: e.summary, image: e.image, read: e.read,
    });
  }
  console.log(`${tool.name}, ${source.name}: ${list.length} entries`);
}

// Its picture in assets/logos, or the picture found on the web when it was added (its GitHub account,
// the icon of its feed); without one, the page shows the initial of the tool
function logoOf(logo, logoUrl) {
  if (logo && existsSync(new URL(`./assets/logos/${logo}`, import.meta.url))) return `logos/${logo}`;
  return isAddress(logoUrl) ? logoUrl : null;
}

const results = await Promise.all(TOOLS.map(async ({ sources, logo, logoUrl, ...tool }) => {
  const kept = only && !only.includes(tool.id) && last.tools.find((t) => t.id === tool.id);
  if (kept) return { tool: { ...kept, name: tool.name, color: tool.color }, entries: last.entries.filter((e) => e.tool === tool.id) };
  const found = new Map();
  const failed = [];
  for (const source of sources) {
    try {
      await readSource(tool, source, found);
    } catch (error) {
      console.error(`${tool.name}, ${source.name}: ${error.message}`);
      process.exitCode = 1;
      failed.push({ name: source.name, url: source.url });
    }
  }
  return { tool: { ...tool, logo: logoOf(logo, logoUrl), failed }, entries: [...found.values()] };
}));
// The part of a page between its first <tag and its last </tag>
function inside(html, tag) {
  const start = html.indexOf(`<${tag}`);
  const end = html.lastIndexOf(`</${tag}>`);
  return start >= 0 && end > start ? html.slice(start, end) : '';
}
// The page without its scripts and styles, whose code is not read
function withoutCode(html) {
  let out = html;
  for (const tag of ['script', 'style']) {
    let start = out.indexOf(`<${tag}`);
    while (start >= 0) {
      const end = out.indexOf(`</${tag}>`, start);
      if (end < 0) break;
      out = out.slice(0, start) + out.slice(end + tag.length + 3);
      start = out.indexOf(`<${tag}`, start);
    }
  }
  return out;
}
// The reading time of an article whose feed gives only a summary, from its page; 0 when the page cannot be read
async function pageReadingTime(url) {
  try {
    const html = withoutCode(await (await get(url)).text());
    // A newsletter (JavaScript Weekly) has neither: its whole page is the issue
    const body = inside(html, 'article') || inside(html, 'main') || inside(html, 'body');
    return body ? readingTime(body) : 0;
  } catch {
    return 0;
  }
}
// Each page is read once: its time is kept from the last build; a page that could not be read is tried again
const knownTimes = new Map(lastBuild.entries.filter((e) => e.read > 0).map((e) => [e.url, e.read]));
const toTime = results.flatMap((r) => r.entries).filter((e) => e.type === 'article' && e.read === undefined);
for (let i = 0; i < toTime.length; i += 6) {
  await Promise.all(toTime.slice(i, i + 6).map(async (e) => {
    e.read = knownTimes.get(e.url) ?? await pageReadingTime(e.url);
  }));
}

const entries = results.flatMap((r) => r.entries).sort((a, b) => b.date.localeCompare(a.date));
const tools = results.map((r) => r.tool);

const icons = new URL('./assets/icons/', import.meta.url);
const symbols = await Promise.all((await readdir(icons)).filter((f) => f.endsWith('.svg')).map(async (file) => {
  const svg = await readFile(new URL(file, icons), 'utf8');
  return `<symbol id="i-${file.slice(0, -4)}" viewBox="0 0 20 20">${svg.replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, '')}</symbol>`;
}));

const json = JSON.stringify({ updated: now.toISOString(), tools, entries });
const data = json.replaceAll('<', String.raw`\u003c`);
const page = (await readFile(new URL('./page.html', import.meta.url), 'utf8'))
  .replace('<!-- icons -->', () => symbols.join(''))
  .replace('<!-- data -->', () => data)
  .replace('/* tool colors */', () => tools.map((t) => `.t-${t.id} { --tool: ${/^#[\da-f]{3,8}$/i.test(t.color ?? '') ? t.color : '#B9C3DA'}; }`).join(' '));

const names = Object.fromEntries(tools.map((t) => [t.id, t.name]));
function feedEntry(e) {
  const label = `${names[e.tool]}: ${e.title}`;
  const title = escape(label);
  return `<entry><id>urn:release-tracker:${e.tool}:${e.date}:${encodeURIComponent(e.title)}</id><title>${title}</title><link href="${escape(e.url)}"/><updated>${e.date}T00:00:00Z</updated><summary>${escape(e.summary)}</summary></entry>`;
}
const feed = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<id>urn:release-tracker</id><title>Release Tracker</title><author><name>Release Tracker</name></author><updated>${now.toISOString()}</updated>
${entries.slice(0, FEED_ENTRIES).map(feedEntry).join('\n')}
</feed>
`;

const out = new URL('./dist/', import.meta.url);
await mkdir(out, { recursive: true });
for (const folder of ['fonts', 'logos']) await cp(new URL(`./assets/${folder}/`, import.meta.url), new URL(`${folder}/`, out), { recursive: true });
await writeFile(new URL('index.html', out), page);
await writeFile(new URL('feed.xml', out), feed);
await writeFile(new URL('data.json', out), json);
