// Reads the official release notes of each tool and writes the page and its feed in dist/.
// No dependency: node build.mjs (Node.js 20 or later).
// node build.mjs --only=<id>,<id> reads only these tools again and keeps the others from the last build
// (dist/data.json), as the app does after a tool is added or removed.
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { agentsInNews, agentsInPress, productsInNews, retiredIn } from './agents-lib.mjs';
import { closesOf, coinsOf, companyOf, isSoftware, lowerWords, oneOf, originOf, priceOf, search, shareAround } from './company-lib.mjs';
import { deadlinesOf, lifecycleOf, productNamed } from './deadlines-lib.mjs';
import { articlesOf, catalogOf, hasDomain, productsOfSite, productsOfWikipedia, siteOfProduct } from './site-lib.mjs';
import { isHarmless, isIncident } from './incident-lib.mjs';
import { readTools } from './tools-lib.mjs';
import { usedOf } from './used-lib.mjs';

// The version of the app, as on its GitHub release: the one of package.json
const { version: VERSION } = JSON.parse(await readFile(new URL('./package.json', import.meta.url), 'utf8'));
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

const ask = (url) => fetch(url, { signal: AbortSignal.timeout(30_000), headers: { 'user-agent': 'release-tracker' } });
// How long to wait before asking a site again, or nothing when it would answer the same.
// GitHub takes 10 searches a minute, and says when the next ones can start
function waitAfter(res) {
  if (!res || res.status >= 500) return 3000;
  if (![403, 429].includes(res.status) || res.headers.get('x-ratelimit-remaining') !== '0') return undefined;
  const wait = Number(res.headers.get('x-ratelimit-reset')) * 1000 - Date.now() + 1000;
  return wait <= 65_000 ? Math.max(wait, 1000) : undefined;
}
async function get(url) {
  let res = await ask(url).catch(() => null);
  const wait = res?.ok ? undefined : waitAfter(res);
  if (wait) {
    await new Promise((resolve) => { setTimeout(resolve, wait); });
    res = await ask(url);
  }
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
// Feedly can stop reading a feed without a word (the one of Bassetti, for six months): when its last article is
// two weeks old, the feed is read on its site too, for the articles that came out since
const LATE = 14 * 86_400_000;
async function withNewest(feed, type, items) {
  const newest = Math.max(0, ...items.map((e) => e.date.getTime()));
  if (now - newest < LATE) return items;
  const own = await rss(feed).catch((error) => {
    // Feedly has nothing either: the source could not be read
    if (!items.length) throw error;
    return [];
  });
  return [...own.filter((e) => e.date.getTime() > newest).map((e) => ({ ...e, type })), ...items];
}
function feedly(feed, type) {
  return async () => {
    const stream = encodeURIComponent(`feed/${feed}`);
    const api = `https://cloud.feedly.com/v3/streams/contents?count=100&streamId=${stream}`;
    const { items = [] } = await (await get(api)).json();
    return withNewest(feed, type, items.map((item) => ({
      title: text(item.title ?? ''),
      url: item.canonicalUrl ?? item.alternate?.[0]?.href ?? '',
      date: new Date(item.published),
      summary: shorten(text(item.summary?.content ?? item.content?.content ?? '')),
      image: isAddress(item.visual?.url) ? thumbnail(item.visual.url) : undefined,
      read: type ? readingTime(item.content?.content) : undefined,
      type,
    })));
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

// The new repositories of a GitHub account that got noticed: some projects come out there without an article (Rattle, of Anthropic).
// Created in the last year, with at least 1000 stars
const STARS = 1000;
const ON_GITHUB = 'New on GitHub: ';
const YEAR = 365 * 86_400_000;
// What could not be read, on one line: a name or the answer of a site could hold line breaks
const warn = (message) => console.error(message.replace(/[\n\r]+/g, ' '));
const signless = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
async function githubAccount(account) {
  const since = new Date(now - YEAR).toISOString().slice(0, 10);
  const query = encodeURIComponent(`org:${account} created:>=${since} stars:>=${STARS}`);
  const { items } = await (await get(`https://api.github.com/search/repositories?per_page=50&sort=stars&q=${query}`)).json();
  return Promise.all(items.map(async (repo) => {
    const readme = await get(`https://raw.githubusercontent.com/${repo.full_name}/HEAD/README.md`).then((r) => r.text()).catch(() => '');
    // Its name as its README writes it (Rattle for rattle)
    const heading = /^# (.+)$/m.exec(readme)?.[1].trim() ?? '';
    const name = signless(heading) === signless(repo.name) ? heading : repo.name;
    return {
      title: `${ON_GITHUB}${name}`,
      url: repo.html_url,
      date: new Date(repo.created_at),
      summary: shorten(text(repo.description || presentation(readme, name))),
      image: `https://opengraph.githubassets.com/1/${repo.full_name}`,
      stage: /\b(?:research preview|experimental)\b/i.test(`${repo.description ?? ''} ${readme.slice(0, 600)}`) ? 'beta' : undefined,
    };
  }));
}
// The paragraph of a README that says what the project is ("Rattle is a..."), or else its first one
function presentation(readme, name) {
  const paragraphs = readme.split(/\r?\n\s*\r?\n/).map((p) => p.trim()).filter((p) => /^[\p{L}*_`[]/u.test(p) && !p.startsWith('[!'))
    .map((p) => p.replace(/\[([^[\]]*)\]\([^()]*\)/g, '$1').replace(/[*_`]/g, ''));
  return (paragraphs.find((p) => p.toLowerCase().startsWith(`${name.toLowerCase()} is `)) ?? paragraphs[0] ?? '').replace(/(?: with the following \w+)?:$/, '.');
}

// One field of an RSS item, without its CDATA wrapper
function field(xml, tag) {
  const start = xml.indexOf(`<${tag}>`);
  const end = xml.indexOf(`</${tag}>`, start);
  if (start < 0 || end < 0) return '';
  return xml.slice(start + tag.length + 2, end).replace('<![CDATA[', '').replace(']]>', '');
}

// The articles of an RSS feed read directly, for a site that Feedly does not know or no longer reads
async function rss(feed) {
  const xml = await (await get(feed)).text();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => {
    const image = decode(/<(?:media:content|enclosure)[^>]*url="([^"]+)"/.exec(item)?.[1] ?? '');
    return {
      title: text(decode(field(item, 'title'))),
      url: decode(field(item, 'link')).trim(),
      date: new Date(field(item, 'pubDate')),
      summary: shorten(text(decode(field(item, 'description')))),
      image: isAddress(image) ? image : undefined,
      type: 'article',
    };
  });
}

// A page made by the changelog plugin of WordPress (Soft Concept): one block for each version of a product
async function wordpressChangelog(url) {
  const html = await (await get(url)).text();
  return withoutCode(html).split('<div class="cha-release-item"').slice(1).map((block) => {
    const part = (pattern) => text(pattern.exec(block)?.[1] ?? '');
    const image = /<img[^>]* src="([^"]+)"/.exec(block)?.[1];
    return {
      title: `${part(/class="cha-release-title">([\s\S]*?)<\/h2>/)} ${part(/class="cha-version-badge">([^<]*)/)}`,
      url: decode(/class="cha-release-title"><a href="([^"]+)"/.exec(block)?.[1] ?? url),
      date: day(part(/class="cha-release-date">([^<]*)/)),
      summary: shorten(part(/<p>([\s\S]*?)<\/p>/)),
      image: isAddress(image) ? image : undefined,
    };
  });
}

// The articles of a site without a feed (Galadrim), each read on its page once: its title, its day, its summary and its picture
const metaOf = (html, name) => {
  const tag = (html.match(/<meta\s[^<>]*>/g) ?? []).find((m) => m.includes(`"${name}"`));
  return text(decode(/content="([^"]*)"/.exec(tag ?? '')?.[1] ?? ''));
};
async function siteArticles(address, tool) {
  const known = new Map(lastBuild.entries.filter((e) => e.tool === tool.id).map((e) => [e.url, e]));
  const list = await Promise.all((await articlesOf(address)).map(async ({ url, changed }) => {
    const before = known.get(url);
    if (before) return { ...before, date: new Date(before.date) };
    const html = await get(url).then((r) => r.text()).catch(() => '');
    const published = /"datePublished"\s*:\s*"([^"]+)"/.exec(html)?.[1] || metaOf(html, 'article:published_time') || (/\/20\d\d\/\d{1,2}\//.test(url) && html && changed);
    const image = metaOf(html, 'og:image');
    return published && { title: metaOf(html, 'og:title'), url, date: new Date(published), summary: shorten(metaOf(html, 'og:description')), image: isAddress(image) ? image : undefined, read: readingTime(inside(withoutCode(html), 'article')), type: 'article' };
  }));
  const articles = list.filter(Boolean);
  if (list.length && !articles.length) throw new Error(`no article of ${address} could be read`);
  return articles;
}

// The articles of the press whose title has this name, for a tool without a feed; their pages are behind
// Google News, so their reading time is not known (0)
const pressKept = new Set();
async function press({ query, french }, tool) {
  // Several words (all the cryptocurrencies) are already a search
  const isSearch = query.startsWith('intitle:');
  const words = isSearch ? query : `intitle:"${query}"`;
  // The name of a French company is searched in both languages
  const languages = french && !isSearch ? [true, false] : [Boolean(french)];
  const articles = await Promise.all(languages.map((inFrench) => search(words, rss, 183, inFrench))).then((lists) => lists.flat()).catch((error) => {
    // Refused for now: those of the last build
    const kept = lastBuild.entries.filter((e) => e.tool === tool.id && e.site);
    if (!kept.length) throw error;
    pressKept.add(tool.id);
    return kept;
  });
  const inTitle = namedIn(query);
  return articles.filter((a) => isSearch || inTitle.test(a.title)).map((a) => ({ title: a.title, url: a.url, date: new Date(a.date), summary: '', site: a.site, read: 0, type: 'article' }));
}

// A feed that several tools use is read only once
const reads = new Map();
function once(name, read) {
  if (!reads.has(name)) reads.set(name, read());
  return reads.get(name);
}

// The kinds of source a tool of tools.json can use. A feed of articles gives the "article" type;
// "kind": "release" sorts its entries like release notes. "match" keeps only the entries whose title matches it,
// for a feed about several tools; "upcoming": true makes its articles about what is prepared or tested "upcoming".
const READERS = {
  'claude-changelog': () => claude(),
  'chatgpt-release-notes': () => chatgpt(),
  'dotnet-releases': () => dotnet(),
  'python-releases': () => python(),
  'gemini-release-notes': () => gemini(),
  feedly: (source) => once(`feedly ${source.kind} ${source.feed}`, feedly(source.feed, source.kind === 'release' ? undefined : 'article')),
  rss: (source) => once(`rss ${source.feed}`, () => rss(source.feed)),
  github: (source) => github(source.repo),
  'github-account': (source) => githubAccount(source.account),
  'wordpress-changelog': (source) => wordpressChangelog(source.url),
  'site-articles': (source, tool) => siteArticles(source.url, tool),
  press: (source, tool) => press(source, tool),
};

// The tools to follow: add or remove one with tools.mjs (node tools.mjs help)
const TOOLS = await readTools();
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',').filter(Boolean);
const LAST = new URL('./dist/data.json', import.meta.url);
const lastBuild = existsSync(LAST) ? JSON.parse(await readFile(LAST, 'utf8')) : { tools: [], entries: [] };
const isArticle = (e) => ['article', 'upcoming'].includes(e.type);
// The hacks and leaks are found again at the end of each build
for (const e of lastBuild.entries) if (e.type === 'incident') e.type = 'article';
const last = only ? lastBuild : { tools: [], entries: [] };

const MODELS = [/\b(?:GPT-?\d|GPT-Live|o[1-9]\b|DALL.E)/, /\b(?:Opus|Sonnet|Haiku|Fable|Mythos) \d/, /\bGemini (?:[A-Z][a-z]+ ){0,3}\d/];
function typeOf({ title, summary = '', stage }) {
  if (stage === 'deprecated' || /\b(retir|sunset|deprecat|discontinu)/i.test(title)) return 'retired';
  if (stage === 'security' || /\bsecurity (release|fix|update)/i.test(`${title} ${summary}`)) return 'security';
  if (MODELS.some((m) => m.test(title))) return 'model';
  if (stage === 'beta' || (/\b(alpha|beta|preview|rc)\b/i.test(title) && !/\bout of\b/i.test(title))) return 'beta';
  return 'update';
}
// An article of a news site about what a company prepares or tests, before it is announced
const UPCOMING = new Set(['prepare', 'prepares', 'preparing', 'prep', 'preps', 'tests', 'testing', 'develop', 'develops', 'developing',
  'spotted', 'rumor', 'rumors', 'rumour', 'rumours', 'leak', 'leaks', 'prépare', 'bientôt', 'prochain', 'prochains']);
const UPCOMING_PHRASES = ['to get', 'to release', 'to launch', 'to add', 'is adding', 'working on', 'coming soon'];
function isUpcoming(title) {
  const words = title.toLowerCase().split(/[^\p{L}]+/u);
  const line = ` ${words.join(' ')} `;
  return words.some((w) => UPCOMING.has(w)) || UPCOMING_PHRASES.some((p) => line.includes(` ${p} `));
}
const typeFor = (e, source) => (source.upcoming && e.type === 'article' && isUpcoming(e.title) ? 'upcoming' : e.type ?? typeOf(e));

// The same page found twice (on its site and on Feedly) makes one entry, with the picture of Feedly.
const key = ({ url, title }) => `${url.split('?')[0].replace(/\/$/, '')} ${title}`.toLowerCase();

// Reads one source of a tool into found; throws when it gives nothing
async function readSource(tool, source, found) {
  const read = READERS[source.type];
  if (!read) throw new Error(`unknown type of source "${source.type}" in tools.json`);
  const all = (await read(source, tool)).filter((e) => e.title && e.url.startsWith('https://') && e.date <= now);
  if (!all.length && source.type === 'github') {
    // Its page was read: the repository has no release, which is not an error
    console.log(`${tool.name}, ${source.name}: no release yet`);
    return;
  }
  if (!all.length) throw new Error('no entry found, the format of the source may have changed');
  const list = source.match ? all.filter((e) => new RegExp(source.match, 'i').test(e.title)) : all;
  for (const e of list) {
    const known = found.get(key(e));
    if (known) {
      known.image ??= e.image;
      known.read ??= e.read;
      continue;
    }
    found.set(key(e), {
      tool: tool.id, type: typeFor(e, source), title: e.title, url: e.url,
      date: e.date.toISOString().slice(0, 10), summary: e.summary, image: e.image, read: e.read, site: e.site,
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

// For a tool without a feed (Le Chat): the models that its company releases, as the titles of the press tell it
// ("Mistral launches Mistral Large 4" gives Large 4). Two sites must name a model. Searched every 6 hours
const RELEASES = '(?:releases|publicly releases|launches|introduces|unveils|debuts|open-sources)';
// The words of a name without the first ones that are not part of it
function nameFrom(words, isOutside) {
  const start = words.findIndex((w) => !isOutside(w.toLowerCase()));
  return start < 0 ? [] : words.slice(start);
}
async function pressModelsOf({ id, name, company, sources, isFound }) {
  const beside = sources.some((s) => s.type !== 'press');
  if ((beside && !isFound) || company?.coins) return undefined;
  const known = lastBuild.tools.find((t) => t.id === id)?.pressModels;
  // The name that the press uses: Google for Alphabet (Google)
  const maker = (company?.news?.[0] ?? company?.name ?? name).replace(/ AI$/, '');
  if (known?.maker === maker && now - new Date(known.at) < 6 * 36e5) return known;
  try {
    // Google News gives at most 100 titles, not all of them: a second search finds others
    const lists = await Promise.all([`intitle:"${maker}" (model OR models OR LLM) (launches OR releases OR introduces OR unveils)`, `intitle:"${maker} AI" model`].map((words) => search(words, rss)));
    return { at: now.toISOString(), maker, beside, models: modelsInPress(lists.flat(), maker) };
  } catch (error) {
    warn(`${name}, the models named in the press: ${error.message}`);
    return known;
  }
}
function modelsInPress(list, maker) {
  const own = maker.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  const tells = new RegExp(String.raw`(?<!\p{L})${own}(?: AI)? ${RELEASES} (.+)`, 'iu');
  const numbered = /(?<![\p{L}\p{N}-])((?:\p{Lu}\p{L}+ ){1,3})(\d{1,2}(?:\.\d{1,2})?)(?![\p{L}\p{N}%]|[.,:/-]\d)/gu;
  const common = lowerWords(list.map((e) => e.title));
  const found = new Map();
  for (const e of [...list].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const m of (tells.exec(e.title)?.[1] ?? '').matchAll(numbered)) {
      const words = nameFrom(m[1].trim().split(' '), (w) => w === maker.toLowerCase() || common.has(w));
      if (!words.length) continue;
      const model = `${words.join(' ')} ${m[2]}`;
      const same = found.get(model) ?? { name: model, date: e.date, url: e.url, sites: new Set() };
      found.set(model, { ...same, sites: same.sites.add(e.site) });
    }
  }
  return [...found.values()].filter((m) => m.sites.size > 1).map(({ name, date, url }) => ({ name, date, url }));
}

// The agents of a tool that the press names: searched once a day
const pageText = async (url) => text(withoutCode(await (await get(url)).text()));
async function pressOf({ id, name }) {
  // Another name (a tool edited) is searched at once
  const known = lastBuild.tools.find((t) => t.id === id && t.name === name)?.press;
  if (known && now - new Date(known.at) < 864e5) return known;
  try {
    return { at: now.toISOString(), agents: await agentsInPress(name, { rss, page: pageText }) };
  } catch (error) {
    warn(`${name}, the agents named in the press: ${error.message}`);
    return known;
  }
}
async function listOf(site, name, company) {
  if (site === 'wikipedia') return productsOfWikipedia(name);
  const catalog = await catalogOf(site, name);
  // azure.microsoft.com is a site of Microsoft: its menu presents Surface and Windows, which are not products of Azure
  return catalog ?? (company && hasDomain(site, company.name) ? [] : productsOfSite(site, name));
}
// The products that the site of a tool presents (site-lib.mjs), or its page of Wikipedia when only the press is followed: read once a day.
// Those given by hand that it does not present have a site of their own (Lauria, of Legal2Digital)
async function productsFor({ id, name, site = 'wikipedia' }, sources, agents = [], company = null) {
  if (site === 'wikipedia' && sources.some((s) => s.type !== 'press' || s.query !== name)) return undefined;
  const known = lastBuild.tools.find((t) => t.id === id)?.products;
  const given = agents.join(', ');
  if (known?.site === site && (known.given ?? '') === given && now - new Date(known.at) < 864e5) return known;
  try {
    const list = await listOf(site, name, company);
    const missing = agents.filter((a) => !list.some((p) => signless(p.name) === signless(a)));
    const others = await Promise.all(missing.map((a) => siteOfProduct(a, name)));
    return { at: now.toISOString(), site, given, list: [...list, ...others.filter(Boolean)] };
  } catch (error) {
    warn(`${name}, the products of its site: ${error.message}`);
    return known;
  }
}
// The company of a tool: its CEO and its news are read again every 6 hours, the price of its share at each build.
// { at } alone when the tool has none, so that it is not searched each time
async function companyFor(tool) {
  const given = JSON.stringify(tool.siren ? [tool.company, tool.siren] : tool.company);
  const last = lastBuild.tools.find((t) => t.id === tool.id && t.name === tool.name)?.company;
  const known = last?.given === given ? last : undefined;
  if (known && now - new Date(known.at) < 6 * 36e5) {
    if (known.coins) return { ...known, coins: await coinsOf(known.coins) };
    if (!known.symbol) return known;
    return { ...known, stock: await priceOf(known.symbol).catch(() => known.stock) };
  }
  try {
    const company = await once(`company ${given ?? tool.name} ${tool.company ? '' : tool.name}`, () => companyOf(tool, rss));
    const at = company?.events === null ? new Date(0) : now;
    if (company?.events === null) console.log(`${tool.name}, the news of its company: Google News did not answer, tried again at the next update`);
    // Google News sometimes answers without what it gave before: the hacks and the leaks already found stay
    const events = company?.events ?? known?.events ?? [];
    const isNew = company?.events?.some((e) => e.kind === 'incident');
    const kept = isNew || !company?.events ? [] : (known?.events ?? []).filter((e) => e.kind === 'incident' && !isHarmless(e.title) && now - new Date(e.date) < 183 * 864e5);
    return { at: at.toISOString(), given, ...company, events: [...kept, ...events] };
  } catch (error) {
    warn(`${tool.name}, its company: ${error.message}`);
    return known;
  }
}
// A tool with the name of its company is a company (Capgemini), unless a software has this name too (Neo4j): its own repository
// says so (neo4j/neo4j), or else Wikidata, asked once a day. Nothing for the others, which are tools
async function softwareFor({ id, name }, sources, company) {
  if (signless(company?.name ?? '') !== signless(name)) return undefined;
  if (sources.some((s) => s.type === 'github' && signless(s.repo.split('/')[1]) === signless(name))) return { is: true };
  const last = lastBuild.tools.find((t) => t.id === id && t.name === name)?.software;
  if (last?.at && now - new Date(last.at) < 864e5) return last;
  try {
    return { at: now.toISOString(), is: await isSoftware(name) };
  } catch (error) {
    warn(`${name}, whether it is a software: ${error.message}`);
    return last;
  }
}
// The country and the founders of its company, or else of the tool, from Wikidata, asked again after a month (a day when it has no country).
// A company of the French register is in France. The country of tools.json is the one where the tool was created: the page shows both
async function originFor({ id, name, country }, given, company) {
  const of = given?.name ?? name;
  const last = lastBuild.tools.find((t) => t.id === id)?.origin;
  const sure = company?.register && 'FR';
  // The founding date of tools.json comes first: Google is older than Alphabet, its holding
  const dated = given?.founded && { founded: given.founded };
  // The last build keeps it, unless it dates from before the president, the last field added here: one without it is read again
  if (last?.of === of && last.president !== undefined && now - new Date(last.at) < (last.code || country ? 30 : 1) * 864e5) return { ...last, code: sure || last.code, ...dated };
  try {
    // Microsoft and .NET have the same one
    const found = await once(`origin ${JSON.stringify(given) ?? name}`, () => originOf(given, name));
    // A company known until now and no longer found: the answer is not trusted, and asked again at the next update
    if (found.isCreated && last?.of === of && last.isCreated === false) return { ...last, ...dated };
    return { at: now.toISOString(), of, ...found, code: sure || found.code, ...dated };
  } catch (error) {
    warn(`${name}, its country and its founders: ${error.message}`);
    return { ...(last?.of === of ? last : { code: sure }), ...dated };
  }
}
// When its versions or its models end, from endoflife.date, asked again after a day. "endoflife" in tools.json names it there;
// for the others, a product with the same name is looked for (Neo4j)
async function lifecycleFor({ id, name, endoflife }) {
  const last = lastBuild.tools.find((t) => t.id === id)?.lifecycle;
  const of = endoflife ?? name;
  // One read before its lines of versions were kept is asked again
  if (last?.of === of && last.lines && now - new Date(last.at) < 864e5) return last;
  try {
    const product = endoflife ?? await productNamed(name, (url) => once(url, () => get(url)).then((res) => res.clone()));
    return { at: now.toISOString(), of, ...(product ? await lifecycleOf(product, name, get) : { list: [], lines: [] }) };
  } catch (error) {
    warn(`${name}, the end of its versions: ${error.message}`);
    return last?.of === of ? last : undefined;
  }
}
// The news of a tool in a build
const newsIn = (build, id) => build.entries.filter((e) => e.tool === id || e.also?.includes(id)).map((e) => ({ ...e, tool: id, also: undefined }));
// A source that could not be read (no Internet connection, a site that does not answer) loses nothing:
// the news of the last build stay, with their pictures, until it answers again
function keepLastNews(id, found) {
  for (const e of newsIn(lastBuild, id)) {
    const known = found.get(key(e));
    if (known) known.image ??= e.image;
    else found.set(key(e), e);
  }
}
const results = await Promise.all(TOOLS.map(async ({ sources, logo, logoUrl, agents, models: _, found: isFound, company: given, ...tool }) => {
  const kept = only && !only.includes(tool.id) && last.tools.find((t) => t.id === tool.id);
  if (kept) {
    return { tool: { ...kept, name: tool.name, color: tool.color, license: tool.license, pricing: tool.pricing, founded: tool.founded, president: tool.president, creators: tool.creators, country: tool.country, isWhite: tool.isWhite, used: tool.used }, entries: newsIn(last, tool.id) };
  }
  const found = new Map();
  const failed = [];
  for (const source of sources) {
    try {
      await readSource(tool, source, found);
    } catch (error) {
      warn(`${tool.name}, ${source.name}: ${error.message}`);
      process.exitCode = 1;
      failed.push({ name: source.name, url: source.url });
    }
  }
  if (failed.length) keepLastNews(tool.id, found);
  const [products, press, company, pressModels] = await Promise.all([productsFor(tool, sources, agents, given), pressOf(tool), companyFor({ ...tool, company: given }), pressModelsOf({ ...tool, sources, isFound, company: given })]);
  const software = await softwareFor(tool, sources, company);
  const [origin, lifecycle] = await Promise.all([originFor(tool, given, company), lifecycleFor(tool)]);
  return { tool: { ...tool, logo: logoOf(logo, logoUrl), failed, press, company, software, origin, lifecycle, pressModels, products }, entries: [...found.values()], unread: failed.length + (pressKept.has(tool.id) ? 1 : 0) >= sources.length };
}));
// Nothing at all could be read: the page stays as it is, with the time of its last update, and the app tries again in 10 minutes
if (!only && lastBuild.entries.length && results.length && results.every((r) => r.unread)) {
  console.error('No source could be read: the page keeps its last news. Check the Internet connection.');
  process.exit(1);
}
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
const toTime = results.flatMap((r) => r.entries).filter((e) => ['article', 'upcoming'].includes(e.type) && e.read === undefined);
for (let i = 0; i < toTime.length; i += 6) {
  await Promise.all(toTime.slice(i, i + 6).map(async (e) => {
    e.read = knownTimes.get(e.url) ?? await pageReadingTime(e.url);
  }));
}

// One page found for several tools (a news site about all of them) makes one entry, which also names the
// other tools; the same title twice on the same day for one tool keeps one entry
function merge(list) {
  const byUrl = new Map();
  const byTitle = new Map();
  const kept = [];
  for (const e of list) {
    const url = e.url.split('?')[0].replace(/\/$/, '');
    const same = byUrl.get(url);
    if (same && same.tool !== e.tool) {
      same.also ??= [];
      if (!same.also.includes(e.tool)) same.also.push(e.tool);
      continue;
    }
    const title = `${e.tool} ${e.date} ${e.title.toLowerCase()}`;
    const twin = byTitle.get(title);
    if (twin) {
      twin.image ??= e.image;
      twin.read ||= e.read;
      continue;
    }
    if (!same) byUrl.set(url, e);
    byTitle.set(title, e);
    kept.push(e);
  }
  return kept;
}
const entries = merge(results.flatMap((r) => r.entries).sort((a, b) => b.date.localeCompare(a.date)));
// When each one was found, for the news since the last visit and for the notifications. Those of a tool just added are not new,
// nor is an old one that a source lists again
const FOUND_DAYS = 14;
const foundBefore = new Map(lastBuild.entries.map((e) => [key(e), e.found]));
const followedBefore = new Set(lastBuild.tools.map((t) => t.id));
const recent = new Date(now - FOUND_DAYS * 864e5).toISOString().slice(0, 10);
for (const e of entries) {
  const isNew = !foundBefore.has(key(e)) && followedBefore.has(e.tool) && e.date >= recent;
  e.found = isNew ? now.toISOString() : foundBefore.get(key(e));
}

// The models of an AI tool, each at the date of its first piece of news, the newest first; a model
// named again later (Haiku 4.5 after Haiku 5.5) is left out when its family has a newer number.
// seen is the date of its last piece of news
const WORD = String.raw`(?: (?!(?:A|An|And|Are|At|Can|Comes|For|Gets|Has|In|Is|Now|Of|On|The|To|Update|Will|With)\b)[A-Z][a-z]+)?`;
const MODEL_NAME = new RegExp(String.raw`\b((?:Opus|Sonnet|Haiku|Fable|Mythos) \d+(?:\.\d+)?|GPT-\d+(?:\.\d+)?${WORD}${WORD}|Gemini (?:[A-Z][a-z]+ ){0,3}\d+(?:\.\d+)?${WORD}${WORD})`, 'g');
// An article tells that a model came out when its title announces it ("Introducing Gemini 4 Neon", "Google launches Gemini 4 Helium")
// or starts with it ("Gemini Decision 2: A frontier decision model"); the others only speak of it
const LAUNCH = /(?<!\p{L})(?:Introducing|Announcing|Meet|launches|releases|introduces|unveils|debuts|lance|dévoile|présente)(?!\p{L})(.+)/u;
function launchedIn({ title }) {
  const [first] = title.matchAll(MODEL_NAME);
  const starts = first?.index === 0 && /^\s?:/.test(title.slice(first[0].length));
  return starts ? first[0] : LAUNCH.exec(title)?.[1] ?? '';
}
const numberOf = (name) => (/\d+(?:\.\d+)?/.exec(name)?.[0] ?? '0').split('.').map(Number);
const familyOf = (name) => name.replaceAll(/\d+(?:\.\d+)?/g, '#');
const above = (a, b) => a[0] - b[0] || (a[1] ?? 0) - (b[1] ?? 0);
function modelsOf(list) {
  const first = new Map();
  for (const e of [...list].reverse()) {
    for (const [name] of e.title.matchAll(MODEL_NAME)) {
      if (!first.has(name)) first.set(name, { name, date: e.date, url: e.url });
      first.get(name).seen = e.date;
    }
  }
  return newestOf([...first.values()]);
}
// Without those whose family has a newer number, the newest first
function newestOf(models) {
  const outdated = (m) => models.some((o) => familyOf(o.name) === familyOf(m.name) && above(numberOf(o.name), numberOf(m.name)) > 0);
  return models.filter((m) => !outdated(m)).sort((a, b) => b.date.localeCompare(a.date));
}
// The model to show first: the highest number under the first word of the newest one, so that GPT-6.2 Cyber, out after
// GPT-6.3 Astra, does not hide it. The others stay in the order of their dates, which also decides between equal numbers
const brandOf = (name) => name.split(/[ -]/)[0];
function leadFirst(models) {
  const [lead] = models.filter((m) => brandOf(m.name) === brandOf(models[0].name)).sort((a, b) => above(numberOf(b.name), numberOf(a.name)));
  return lead ? [lead, ...models.filter((m) => m !== lead)] : models;
}

// For a tool whose notes give neither a known model nor a release: the names with a number that its news announces,
// "Introducing Kling 4.5 Preview", "Nano Banana 3 is now on Higgsfield". They can be the models of others that it offers
const NUMBERED = String.raw`((?:\p{Lu}[\p{L}\p{N}]*[ -]){1,3}\d{1,2}(?:\.\d{1,2})?(?![\p{L}\p{N}%]|[.,:/]\d)${WORD}${WORD})`;
const ANNOUNCED = [
  new RegExp(String.raw`(?<![\p{L}\p{N}])(?:Introducing|Announcing|Meet|Voici|Découvrez|lance|dévoile|présente|launches|unveils|releases) (?:the |our |new |le |la |son )?${NUMBERED}`, 'gu'),
  new RegExp(String.raw`(?<![\p{L}\p{N}-])${NUMBERED} (?:is|are|est|sont) (?:now|here|out|live|available|désormais|maintenant|disponibles?)(?!\p{L})`, 'giu'),
];
function announcedOf(list) {
  const first = new Map();
  for (const e of [...list].reverse()) {
    const said = `${e.title}. ${e.summary ?? ''}`.replaceAll('\u2011', '-');
    for (const name of ANNOUNCED.flatMap((a) => [...said.matchAll(a)].map((m) => m[1]))) {
      // The second sentence ignores the case of "Is Here": the name still starts with a capital
      if (/^\p{Lu}/u.test(name) && !first.has(name)) first.set(name, { name, date: e.date, url: e.url, seen: e.date });
    }
  }
  return newestOf([...first.values()]);
}

// The models that the news of a tool calls models (Nemotron 3.5 Decision, of Nvidia): a name with a number in a title, said with
// "fine-tune", "model" or "LLM" in the same title or in the same sentence of its summary. The name of the tool and the words
// that its news also writes in lower case are not part of it: "Fine-Tune NVIDIA Nemotron 3.5 Decision" gives Nemotron 3.5 Decision
const IN_TITLE = String.raw`(?<![\p{L}\p{N}-])((?:\p{Lu}[\p{L}\p{N}]*[ -]){1,3})(\d{1,2}(?:\.\d{1,2})?)(?![\p{L}\p{N}%]|[.,:/]\d)(${WORD}${WORD})`;
const MODEL_WORDS = oneOf([
  String.raw`fine-?tun\w*`, String.raw`post-?train\w*`, String.raw`pre-?train\w*`, 'model weights', 'checkpoints?', 'LLMs?', 'SLMs?',
  '(?:open|language|reasoning|foundation|frontier|vision|world|embedding|speech|video generation|diffusion|AI) models?',
]);
function modelsCalledIn({ title, summary = '' }, outside) {
  return [...title.matchAll(new RegExp(IN_TITLE, 'gu'))].flatMap((m) => {
    const words = nameFrom(m[1].split(/[ -]/).filter(Boolean), (w) => outside.has(w));
    if (!words.length || words.some((w) => /^model$/i.test(w))) return [];
    const name = `${words.join(' ')} ${m[2]}${m[3]}`;
    const sentence = summary.split(/(?<=[.!?])\s/).find((s) => s.includes(name)) ?? '';
    return MODEL_WORDS.test(title) || MODEL_WORDS.test(sentence) ? [name] : [];
  });
}
function calledModels(list, tool) {
  const outside = new Set([...lowerWords(list.map((e) => `${e.title} ${e.summary ?? ''}`)), ...tool.toLowerCase().split(/\s+/)]);
  const first = new Map();
  for (const e of [...list].reverse()) {
    for (const name of modelsCalledIn(e, outside)) {
      if (!first.has(name)) first.set(name, { name, date: e.date, url: e.url });
      first.get(name).seen = e.date;
    }
  }
  return newestOf([...first.values()]);
}

// The versions of a tool from its releases: the newest stable one, the newest of the other lines
// released in the last 3 months, and a preview newer than the stable one
// The first number with a dot in a title (3.15.3, 11.0.1), at most three parts, read character by character
const isDigit = (c) => c >= '0' && c <= '9';
const digitsEnd = (text, i) => {
  let j = i;
  while (isDigit(text[j] ?? '')) j += 1;
  return j;
};
function versionAt(title, i) {
  const parts = [];
  let end = i;
  for (;;) {
    const next = digitsEnd(title, end);
    parts.push(title.slice(end, next));
    if (parts.length === 3 || title[next] !== '.' || !isDigit(title[next + 1] ?? '')) break;
    end = next + 1;
  }
  return parts.length > 1 ? { index: i, text: parts.join('.'), parts: [...parts, 0].slice(0, 3).map(Number) } : null;
}
function versionIn(title) {
  for (let i = 0; i < title.length; i += 1) {
    const found = isDigit(title[i]) && !isDigit(title[i - 1] ?? '') && versionAt(title, i);
    if (found) return found;
  }
  return null;
}
const PREVIEW = /(?:^[-.]?(?:alpha|beta|preview|rc|a|b))|(?:[-.]rc\.?\d)/i;
const LINE_DAYS = 91;
const newer = (a, b) => a.parts[0] - b.parts[0] || a.parts[1] - b.parts[1] || a.parts[2] - b.parts[2] || a.date.localeCompare(b.date);
function release(e) {
  const m = versionIn(e.title);
  if (!m) return null;
  // What follows the number up to a space: a3, -preview.7, -alpha.0.3.0
  let tail = e.title.slice(m.index + m.text.length).split(/[\s,)']/)[0];
  while (tail.endsWith('.') || tail.endsWith(':')) tail = tail.slice(0, -1);
  const pre = PREVIEW.test(tail);
  const lts = e.title.includes('(LTS)') ? ' LTS' : '';
  return {
    name: m.text + (pre ? tail : '') + lts, date: e.date, url: e.url, pre: pre || e.type === 'beta', isSecurity: e.type === 'security',
    parts: m.parts, prefix: e.title.slice(0, m.index).replaceAll(/\d+/g, '#'),
  };
}
// Those of what the tool numbers, the newest first
function releasesIn(list) {
  const all = list.map(release).filter(Boolean);
  const counts = new Map();
  // A repository can number two things (Megatron Core 0.21.0, and 26.09-alpha.rc3): the one with the most stable releases
  const finished = all.filter((r) => !r.pre);
  for (const r of finished.length ? finished : all) counts.set(r.prefix, (counts.get(r.prefix) ?? 0) + 1);
  const prefix = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  return all.filter((r) => r.prefix === prefix).sort((a, b) => newer(b, a));
}
// Lines by major version (.NET 10, Node.js 24), or by minor one when those of these months share it (Python 3.14)
const lineSince = () => new Date(now - LINE_DAYS * 864e5).toISOString().slice(0, 10);
const isMinorLine = (stable) => new Set(stable.filter((r) => r.date >= lineSince()).map((r) => r.parts[0])).size === 1;
function releasesOf(list) {
  const mine = releasesIn(list);
  const stable = mine.filter((r) => !r.pre);
  const latest = stable[0];
  if (!latest) return null;
  const since = lineSince();
  const oneMajor = isMinorLine(stable);
  const line = (r) => (oneMajor ? `${r.parts[0]}.${r.parts[1]}` : `${r.parts[0]}`);
  const lines = new Map();
  for (const r of stable) if (!lines.has(line(r))) lines.set(line(r), r);
  const others = [...lines.values()].filter((r) => r !== latest && r.date >= since).slice(0, 3);
  const preview = mine.find((r) => r.pre && newer(r, latest) > 0);
  const show = (r) => r && { name: r.name, date: r.date, url: r.url };
  return { kind: 'releases', product: latest.prefix.trim(), latest: show(latest), others: others.map(show), preview: show(preview) };
}
// What has this version, without the name of the tool: Megatron Core 0.21.0 for "NVIDIA Megatron Core 0.21.0"
const productName = ({ product, latest }, tool) => [...product.split(' ').filter((w) => /^\p{Lu}/u.test(w) && !/^(?:v|version|release)$/i.test(w) && w.toLowerCase() !== tool.toLowerCase()), latest.name].join(' ');
// The other models: the newest of each family, named in a piece of news of the last 6 months
const MODEL_DAYS = 183;
function versionsOf({ id, name, pressModels, products, company }, { models: hasModels = true }) {
  // A cryptocurrency has none
  if (isCoins(company)) return null;
  const own = entries.filter((e) => e.tool === id);
  // "models": false in tools.json: its news names the models of others that it offers (GPT in Microsoft Copilot)
  if (!hasModels) return releasesOf(own.filter((e) => ['update', 'security', 'beta'].includes(e.type)));
  const notes = own.filter((e) => e.type === 'model');
  // The articles can also name the models of others: only those of the families of its notes count (Gemini, GPT, Opus)
  const families = new Set(modelsOf(notes).map((m) => brandOf(m.name)));
  const launches = own.filter((e) => e.type === 'article').map((e) => ({ ...e, title: (launchedIn(e).match(MODEL_NAME) ?? []).filter((n) => families.has(brandOf(n))).join(', ') }));
  const models = leadFirst(modelsOf([...notes, ...launches].sort((a, b) => b.date.localeCompare(a.date))));
  const since = new Date(now - MODEL_DAYS * 864e5).toISOString().slice(0, 10);
  const show = ({ name, date, url }) => ({ name, date, url });
  if (models.length) return { kind: 'models', latest: show(models[0]), others: models.slice(1).filter((m) => m.seen >= since).map(show) };
  const releases = releasesOf(own.filter((e) => ['update', 'security', 'beta'].includes(e.type)));
  // Its models in its news come first, with its newest version beside them
  const inNews = calledModels(own.filter((e) => e.date >= since && e.type !== 'retired'), name);
  // With those that the press names, for a tool whose feed was found from its name (Meta)
  const inPress = own.length && pressModels?.beside ? pressModels.models.filter((m) => m.date >= since && !inNews.some((o) => o.name === m.name)).map((m) => ({ ...m, seen: m.date })) : [];
  const called = leadFirst(newestOf([...inNews, ...inPress]));
  if (called.length) return { kind: 'models', latest: show(called[0]), others: called.slice(1).filter((m) => m.seen >= since).map(show), version: releases && { ...releases.latest, name: productName(releases, name) } };
  // A company with several products: the version says of which one it is
  if (releases && products?.list.length) return { ...releases, latest: { ...releases.latest, name: productName(releases, name) } };
  if (releases) return releases;
  const told = newestOf(pressModels?.models ?? []);
  if (told.length) return { kind: 'announced', latest: told[0], others: told.slice(1, 9) };
  const announced = announcedOf(own.filter((e) => e.date >= since && e.type !== 'retired'));
  return announced.length ? { kind: 'announced', latest: show(announced[0]), others: announced.slice(1, 9).map(show) } : null;
}

// The agents, assistants and products of a tool, each at its last piece of news of these months: a release note that names it,
// or else an article. Their names are those given when the tool was added, then those its news presents
// (agents-lib.mjs), then those the press presents
function namedIn(name) {
  const text = name.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  // One word alone keeps its capital (Dots, not dots); several words are found in any case
  return new RegExp(String.raw`(?<![\p{L}\p{N}])${text}(?![\p{L}\p{N}])`, name.includes(' ') ? 'iu' : 'u');
}
// The last day an agent came out: a title that says so ("Claude Sheets is now generally available", "Introducing Codex"),
// or else the first news that names it, when the news of the tool are older by a month (a tool just added has no past).
// "Voice for Claude Code is now available" is about a part of it, and does not count
function releasedOn(name, list) {
  const own = name.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  // Several can come out together: "Claude Dashboards and Claude Motion are now available in beta"
  const other = String.raw`\p{Lu}[\p{L}\p{N}]*(?: \p{Lu}[\p{L}\p{N}]*)*`;
  const told = new RegExp(`^(?:${other}(?:, | and |, and ))*${own}(?:(?:, | and |, and )${other})* (?:is|are) (?:now )?(?:(?:generally |publicly )?available|here|live|out)(?: in (?:beta|preview))?[.!]?$`, 'u');
  const shown = new RegExp(`^(?:Introducing|Announcing|Meet) (?:the )?${own}(?:$|[:,.!])`, 'u');
  const launch = list.find((e) => told.test(e.title) || shown.test(e.title));
  if (launch) return launch.date;
  const first = list.findLast((e) => namedIn(name).test(`${e.title} ${e.summary ?? ''}`));
  const start = list.at(-1);
  return first && Date.parse(first.date) - Date.parse(start.date) > 30 * 864e5 ? first.date : undefined;
}
const isCoins = (company) => Boolean(company?.isCoin || company?.coins);
// A changelog of several products names each of them: EthnoForms v11/05/2026
function withChangelog(list, sources, news) {
  const products = [...list];
  if (!sources.some((s) => s.type === 'wordpress-changelog')) return products;
  for (const e of news.filter((o) => o.type !== 'article')) {
    const product = e.title.replace(/ v[\d./]+$/, '');
    if (!products.some((p) => signless(p.name) === signless(product))) products.push({ name: product, url: e.url });
  }
  return products;
}
function agentsOf({ id, name: toolName, sources, agents = [] }, { press, company, products: { list = [] } = {} }) {
  // Bitcoin Price is not a product
  if (isCoins(company)) return [];
  const since = new Date(now - MODEL_DAYS * 864e5).toISOString().slice(0, 10);
  // A repository ("Skills for Claude Code") is about an agent, and does not bring it out
  const all = entries.filter((e) => (e.tool === id || e.also?.includes(id)) && e.type !== 'retired' && !e.title.startsWith(ON_GITHUB));
  const own = all.filter((e) => e.date >= since);
  const products = withChangelog(list, sources, all);
  const isNote = (e) => !['article', 'upcoming'].includes(e.type);
  const names = [...new Set([...agents, ...products.map((p) => p.name)])];
  // ChatGPT Dots is Dots, already given
  const isKnown = (name) => names.some((n) => namedIn(n).test(name) || namedIn(name).test(n));
  for (const name of [...agentsInNews(own, toolName), ...productsInNews(own, toolName)]) if (!isKnown(name)) names.push(name);
  // A product with its own blog: the Microsoft Azure Blog is the one of Azure
  for (const source of sources) {
    const product = source.name?.split(`(${toolName} `)[1]?.split(' Blog)')[0];
    if (product && source.name.endsWith(' Blog)') && !isKnown(product)) names.push(product);
  }
  const inPress = (press?.agents ?? []).filter((a) => a.date >= since && !isKnown(a.name));
  const inNews = names.map((name) => {
    // Argonos and ArgonOS are the same product
    const product = products.find((p) => p.name === name);
    if (product?.isCommon) return product;
    const says = product ? new RegExp(namedIn(name).source, 'iu') : namedIn(name);
    const inTitle = own.filter((e) => says.test(e.title));
    const named = inTitle.length ? inTitle : own.filter((e) => says.test(e.summary ?? ''));
    const last = named.find(isNote) ?? named[0];
    // A product without news opens its own page
    if (!last) return product;
    return { name, date: last.date, url: last.url, title: last.title, released: releasedOn(name, all) };
  }).filter(Boolean);
  // A retired product stays in the list, unless it came out again since: Atlas is ChatGPT Atlas
  const over = retiredIn(entries.filter((e) => e.tool === id && !['article', 'upcoming'].includes(e.type) && e.date >= since), toolName, now);
  const bare = (name) => signless(name.startsWith(`${toolName} `) ? name.slice(toolName.length + 1) : name);
  const isSame = (a, b) => bare(a.name) === bare(b.name);
  const present = [...inNews, ...inPress];
  const retired = over.filter((r) => !present.some((a) => isSame(a, r) && a.released > r.date)).map(({ renamed, ...r }) => r);
  // Workbench is now Playground: the new name is in the list too
  for (const { renamed } of over) if (renamed && ![...present, ...over].some((a) => isSame(a, renamed))) present.push(renamed);
  return [...present.filter((a) => !retired.some((r) => isSame(a, r))), ...retired].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
}
// Azure, on a site of Microsoft: the press about it names the models of others (MAI Code 2, Windows 11)
const isProduct = ({ name, site }, company) => Boolean(site && company && company.name !== name && hasDomain(site, company.name));
// The version that the user has, among the releases of the tool
function usedIn({ id, used, lifecycle }) {
  if (!used) return undefined;
  const releases = releasesIn(entries.filter((e) => e.tool === id && ['update', 'security', 'beta'].includes(e.type))).filter((r) => !r.pre);
  return usedOf(used, { lines: lifecycle?.lines, releases, isMinor: isMinorLine(releases) });
}
for (const r of results) r.tool.used = usedIn(r.tool);
const tools = results.map((r, i) => ({ ...r.tool, versions: versionsOf(r.tool, { models: !isProduct(r.tool, TOOLS[i].company), ...TOOLS[i] }), agents: agentsOf(TOOLS[i], r.tool), deadlines: deadlinesOf(entries.filter((e) => e.tool === r.tool.id), r.tool.lifecycle, now, r.tool.used) }));

const icons = new URL('./assets/icons/', import.meta.url);
const symbols = await Promise.all((await readdir(icons)).filter((f) => f.endsWith('.svg')).map(async (file) => {
  const svg = await readFile(new URL(file, icons), 'utf8');
  return `<symbol id="i-${file.slice(0, -4)}" viewBox="0 0 20 20">${svg.replace(/^[\s\S]*?<svg[^>]*>|<\/svg>\s*$/g, '')}</symbol>`;
}));

// Last, as an incident is an article like the others for all that is found in the news above
for (const e of entries) if (isArticle(e) && isIncident(e.title)) e.type = 'incident';
// The share before and after each hack or leak of a listed company. An article and the press that tell the same one, in the same days, have the same dates
async function addShares(tool) {
  const { symbol, events = [] } = tool.company ?? {};
  const told = events.filter((e) => e.kind === 'incident');
  const written = entries.filter((e) => e.type === 'incident' && e.tool === tool.id && now - new Date(e.date) < 183 * 864e5);
  if (!symbol || !(told.length || written.length)) return;
  try {
    const shares = await once(`closes ${symbol}`, () => closesOf(symbol));
    for (const e of told) e.share = shareAround(e.date, shares);
    for (const e of written) e.share = told.find((o) => Math.abs(new Date(o.date) - new Date(e.date)) <= 3 * 864e5)?.share ?? shareAround(e.date, shares);
  } catch (error) {
    // The dates read at the last build stay
    warn(`${tool.name}, its share around a hack: ${error.message}`);
  }
}
await Promise.all(tools.map(addShares));
const json = JSON.stringify({ updated: now.toISOString(), tools, entries });
const data = json.replaceAll('<', String.raw`\u003c`);
const page = (await readFile(new URL('./page.html', import.meta.url), 'utf8'))
  .replace('<!-- icons -->', () => symbols.join(''))
  .replace('<!-- data -->', () => data)
  .replaceAll('<!-- version -->', VERSION)
  .replace('/* tool colors */', () => tools.map((t) => `.t-${t.id} { --tool: ${/^#[\da-f]{3,8}$/i.test(t.color ?? '') ? t.color : '#B9C3DA'}; }`).join(' '));

const names = Object.fromEntries(tools.map((t) => [t.id, t.name]));
function feedEntry(e) {
  const label = `${[e.tool, ...(e.also ?? [])].map((id) => names[id]).join(', ')}: ${e.title}`;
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
// The flags of their countries, each one read once: Windows has none in its fonts. Without it, the page writes the letters of the country
const flags = new URL('flags/', out);
await mkdir(flags, { recursive: true });
await Promise.all([...new Set(tools.flatMap((t) => [t.country, t.origin?.code, ...Object.values(t.origin?.nationalities ?? {}).flat()]).filter((code) => /^[A-Z]{2}$/.test(code ?? '')))].map(async (code) => {
  const file = new URL(`${code.toLowerCase()}.png`, flags);
  if (existsSync(file)) return;
  try {
    await writeFile(file, Buffer.from(await (await get(`https://flagcdn.com/w40/${code.toLowerCase()}.png`)).arrayBuffer()));
  } catch (error) {
    warn(`The flag of ${code}: ${error.message}`);
  }
}));
// Its style and its script first: the pages open reload when index.html changes
for (const file of ['page.css', 'page.js']) await cp(new URL(`./${file}`, import.meta.url), new URL(file, out));
await cp(new URL('./words-lib.mjs', import.meta.url), new URL('words.js', out));
await writeFile(new URL('index.html', out), page);
await writeFile(new URL('feed.xml', out), feed);
await writeFile(new URL('data.json', out), json);
