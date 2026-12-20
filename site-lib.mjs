// What a name alone gives: the official feed of a tool or its company, its site, and the products that its site presents.
// Nothing is written by hand: Feedly, Wikidata and the French register find the feed and the site, and the site tells the rest.
import { frenchProofs, isNamedInRegister, officialSites, topCoins } from './company-lib.mjs';
import { feedSource, pressSource, slug } from './tools-lib.mjs';

async function read(url, tries = 2) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'release-tracker' } });
  // Too many questions at once (Wikipedia): asked once more after a pause
  if (res.status === 429 && tries > 1) {
    await new Promise((resolve) => { setTimeout(resolve, 10_000); });
    return read(url, tries - 1);
  }
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res;
}
const SIGNS = { amp: '&', '#038': '&', '#8217': "'", '#039': "'", '#39': "'", rsquo: "'", nbsp: ' ' };
const textOf = (html) => html.replace(/<[^<>]*>/g, ' ').replace(/&(#?\w{2,6});/g, (all, sign) => SIGNS[sign] ?? all).replaceAll(/[’‘]/g, "'").replace(/\s+/g, ' ').trim();
const compact = (words) => slug(words).replaceAll('-', '');

// The links of a page, with their words and their whole address
function linksOf(html, base) {
  return html.split(/<a\s/).slice(1).flatMap((part) => {
    const [tag, ...rest] = part.split('>');
    const href = /href="([^"]+)"/.exec(tag)?.[1];
    if (!href || !URL.canParse(href, base)) return [];
    const url = new URL(href.replaceAll('&amp;', '&'), base);
    url.hash = '';
    return [{ words: textOf(rest.join('>').split('</a')[0]), url }];
  });
}

// mistral.ai and news.mistral.ai have the name of Mistral, pythondigest.ru does not have the one of Python
export const hasDomain = (url, name) => URL.canParse(url) && compact(new URL(url).host.split('.').at(-2) ?? '') === compact(name);

// The feed that Feedly knows under the name of the tool ("Meta Newsroom" for Meta): the one of its own site, or one that many people read
const READERS = 10_000;
const domainOf = (url) => new URL(url).host.split('.').slice(-2).join('.');
const FEED_WORDS = new Set(['the', 'official', 'newsroom', 'news', 'blog', 'feed', 'rss', 'latest']);
async function namedFeed(name, site) {
  const { results = [] } = await (await read(`https://cloud.feedly.com/v3/search/feeds?count=10&query=${encodeURIComponent(name)}`)).json();
  const wordsIn = ({ title = '' }) => slug(title).split('-').filter((w) => !FEED_WORDS.has(w));
  const isNamed = (feed) => wordsIn(feed).join('') === compact(name);
  // asml.fi is not the site of ASML when asml.com is
  const isOwn = (feed) => hasDomain(feed, name) && (!site || domainOf(site) === domainOf(feed));
  const feeds = results.filter((r) => r.feedId?.startsWith('feed/http')).map((r) => ({ ...r, feed: r.feedId.slice(5) }));
  const named = feeds.find((r) => isNamed(r) && (r.subscribers >= READERS || isOwn(r.feed)));
  if (named) return { feed: named.feed };
  // The Microsoft Azure Blog, on a site of Microsoft, is the one of Azure, and says whose product it is
  const makerOf = (r) => r.title.split(' ').find((w) => hasDomain(r.feed, w) && wordsIn(r).join('') === compact(w) + compact(name));
  const made = feeds.find((r) => r.subscribers >= READERS && makerOf(r));
  return made && { feed: made.feed, maker: makerOf(made) };
}

// The site of a French company that Wikidata does not know (Soft Concept): an address made of its name counts only when its
// home page or its legal notice writes its number in the register, or the postcode of its head office
const NOTICE = /mentions-?legales|legal/i;
const withoutCode = (html) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ');
// The words of the home page of a site and of its legal notice
async function wordsOf(host) {
  const home = await read(`https://www.${host}/`).catch(() => read(`https://${host}/`));
  const html = await home.text();
  const notices = [...new Set(linksOf(html, home.url).filter(({ url }) => url.host === new URL(home.url).host && NOTICE.test(url.pathname) && !/\.\w{2,4}$/.test(url.pathname)).map(({ url }) => url.href))]
    // Before the pages about something else (/annonces-legales/)
    .sort((a, b) => b.includes('mentions') - a.includes('mentions')).slice(0, 2);
  const others = await Promise.all(notices.map((url) => read(url).then((r) => r.text()).catch(() => '')));
  return { url: home.url, words: [html, ...others].map(withoutCode).map(textOf).join(' ') };
}
async function provenSite(host, name, { siren, postcode }) {
  const { url, words } = await wordsOf(host);
  const isProven = words.replace(/[\s.]/g, '').includes(siren) || (compact(words).includes(compact(name)) && new RegExp(String.raw`(?<!\d)${postcode}(?!\d)`).test(words));
  if (!isProven) throw new Error(`${host} is the site of somebody else`);
  return url;
}
// The addresses that a company with this name can have; with its number, the first word of its name is tried too (Flaminem Factory)
function hostsOf(name, siren) {
  const [first] = slug(name).split('-');
  const words = [...new Set([slug(name), compact(name), ...(siren && first.length > 4 ? [first] : [])])];
  return [...words.flatMap((w) => ['com', 'fr', 'ai', 'io'].map((end) => `${w}.${end}`)), ...['group.com', 'groupe.com', 'groupe.fr'].map((end) => `${slug(name)}-${end}`)];
}
const kept = (answers) => answers.filter((a) => a.status === 'fulfilled' && a.value).map((a) => a.value);
// The other way round, for a small company that the register alone does not tell from others (Flaminem, Legal2Digital): the number
// that its legal notice writes must be the one of a company with this name
async function smallCompany(name) {
  const found = await Promise.allSettled(hostsOf(name).map(async (host) => {
    const { url, words } = await wordsOf(host);
    const numbers = [...words.replace(/[\s.]/g, '').matchAll(/(?:RCS|SIREN|SIRET)\D{0,60}(\d{9})/gi)].map((m) => m[1]);
    for (const siren of [...new Set(numbers)].slice(0, 3)) {
      if (await isNamedInRegister(siren, name)) return { site: url, siren };
    }
    return null;
  }));
  return kept(found)[0];
}
async function guessedSites(name, siren) {
  const proofs = await frenchProofs(name, siren);
  if (!proofs) return [];
  return kept(await Promise.allSettled(hostsOf(name, siren).map((host) => provenSite(host, name, proofs))));
}

// The sites of the company with this name
async function sitesOf(name, siren) {
  // With its number, a site that writes it is sure; Wikidata could give the one of a company with the same name
  const proven = siren ? await guessedSites(name, siren).catch(() => []) : [];
  if (proven.length) return proven;
  const official = await officialSites(name).catch(() => []);
  return official.length || siren ? official : guessedSites(name);
}
// The icon that a site gives for itself, the one for a phone first: it is the sharpest
export async function iconOf(site) {
  const res = await read(site);
  const links = ((await res.text()).match(/<link\s[^<>]*>/g) ?? []).filter((l) => /rel="[^"]*icon/.test(l));
  const href = /href="([^"]+)"/.exec(links.find((l) => l.includes('apple-touch-icon')) ?? links[0])?.[1];
  const icon = href && new URL(href, res.url).href;
  return icon?.startsWith('https://') ? icon : undefined;
}
// The icon of a French company, on the site that writes its number
export async function iconOfCompany(name, siren) {
  const [site] = await guessedSites(name, siren);
  return site && iconOf(site);
}
// A feed without an article says nothing
const hasArticles = (feed) => read(feed).then((r) => r.text()).then((xml) => /<(?:item|entry)[\s>]/.test(xml)).catch(() => false);
// Where the articles of a site are, for one that does not give its feed
async function articlesSource(html, address) {
  const { host, origin } = new URL(address);
  const sections = [...new Set(linksOf(html, address).filter(({ url }) => url.host === host).map(({ url }) => SECTION.exec(url.pathname)?.[0]).filter(Boolean))].slice(0, 4);
  if (!sections.length) return null;
  const [best] = (await articlesIn(origin, sections.map((section) => `${origin}${section}`))).sort((a, b) => b.list.length - a.list.length);
  if (best.list.length >= FEWEST) return { type: 'site-articles', name: `the articles of ${host}`, url: best.address };
  // Its articles are beside its blog and not under it: WordPress gives the feed of this page (Flaminem)
  const feed = `${origin}${sections[0]}feed/`;
  return await hasArticles(feed) ? feedSource(feed) : null;
}
// What a site offers to follow: its feed, and its changelog when the plugin of WordPress makes it
async function followable(address, name) {
  const res = await read(address);
  const html = await res.text();
  // A site that does not write the name is the one of somebody else
  if (!compact(textOf(html)).includes(compact(name))) return null;
  const feed = (html.match(/<link\s[^<>]*>/g) ?? []).filter((l) => /(?:rss|atom)\+xml/.test(l)).map((l) => /href="([^"]+)"/.exec(l)?.[1]).find((l) => l && !l.includes('/comments/'));
  const sources = [];
  const changelog = linksOf(html, res.url).find(({ url }) => url.pathname.includes('changelog'))?.url.href;
  if (changelog && (await (await read(changelog)).text()).includes('cha-release-item')) sources.push({ type: 'wordpress-changelog', name: 'its changelog', url: changelog });
  const ownFeed = feed && new URL(feed, res.url).href;
  if (ownFeed && await hasArticles(ownFeed)) sources.push(feedSource(ownFeed));
  // Without a feed, its articles are in its sitemap (Galadrim)
  const articles = sources.length ? null : await articlesSource(html, res.url);
  if (articles) sources.push(articles);
  return sources.length ? { site: new URL(res.url).origin, sources } : null;
}

// The newest articles of a part of a site (its blog, its news), from its sitemap: their addresses, with the date of their last change
const SECTION = /^\/(?:[a-z]{2}\/)?(?:blog|news|newsroom|actualites|articles|press-releases[\w-]*|communiques[\w-]*)\//;
const ARTICLES = 30;
const FEWEST = 3;
// The month in an address (/2026/12/) is the one of the article: changed later, its day is not known
const isOfItsMonth = ({ url, changed }) => {
  const [, year, month] = /\/(20\d\d)\/(\d{1,2})\//.exec(url) ?? [];
  return !year || changed.startsWith(`${year}-${month.padStart(2, '0')}`);
};
export const articlesOf = async (address) => (await articlesIn(new URL(address).origin, [address]))[0].list;
async function articlesIn(origin, addresses) {
  const robots = await read(`${origin}/robots.txt`).then((r) => r.text()).catch(() => '');
  const queue = [/^sitemap:\s*(https:\S+)/im.exec(robots)?.[1] ?? `${origin}/sitemap.xml`];
  const found = [];
  // An index gives other sitemaps: ten at most are read
  for (let i = 0; i < queue.length && i < 10; i += 1) {
    const xml = await (await read(queue[i])).text();
    const places = xml.split(/<(?:url|sitemap)>/).slice(1).map((part) => ({ url: /<loc>\s*([^<\s]+)/.exec(part)?.[1] ?? '', changed: /<lastmod>\s*([^<\s]+)/.exec(part)?.[1] }));
    if (xml.includes('<sitemapindex')) queue.push(...places.map((p) => p.url).filter((u) => u.startsWith(origin)));
    else found.push(...places.filter((p) => p.changed && isOfItsMonth(p)));
  }
  found.sort((a, b) => b.changed.localeCompare(a.changed));
  return addresses.map((address) => ({ address, list: found.filter((p) => p.url.startsWith(address) && p.url.length > address.length).slice(0, ARTICLES) }));
}

// "Crypto", "Cryptomonnaies", "Cryptocurrencies": all of them, and not one company
const COINS = /^crypto(?:s|monnaies?|currency|currencies)?$/;
async function allCoins(name) {
  const french = /monnaie/i.test(name);
  const words = french ? 'intitle:cryptomonnaies OR intitle:cryptomonnaie OR intitle:bitcoin OR intitle:ethereum' : 'intitle:crypto OR intitle:bitcoin OR intitle:ethereum';
  return { sources: [{ ...pressSource(name), query: words, french }], company: { name: 'Cryptocurrencies', coins: await topCoins() } };
}

// What to add to a tool that has only a name; null when nothing is found: it then follows the press
async function firstFollowable(sites, name) {
  for (const address of sites.slice(0, 4)) {
    const found = await followable(address, name).catch(() => null);
    if (found) return found;
  }
  return null;
}
export async function discover({ name, siren, company, site }) {
  if (COINS.test(slug(name))) return allCoins(name);
  const maker = siren && company ? company.name : name;
  // The site of the name chosen in the form is the first one to read
  const sites = [...new Set([...(site ? [`${site}/`] : []), ...await sitesOf(maker, siren).catch(() => [])])];
  const own = sites.find((s) => hasDomain(s, maker));
  const { feed, maker: owner } = await namedFeed(name, own).catch(() => null) ?? {};
  if (owner) return { sources: [feedSource(feed)], found: true, company: { name: owner }, site: `https://${new URL(feed).host}` };
  if (feed) return { sources: [feedSource(feed)], found: true, ...(own && { site: new URL(own).origin }) };
  const small = sites.length || siren ? null : await smallCompany(name).catch(() => null);
  if (small) sites.push(small.site);
  const number = small && { siren: small.siren };
  const found = await firstFollowable(sites, siren ? slug(maker).split('-')[0] : maker);
  if (found) return { ...found, ...number, found: true };
  // The press of its country speaks more of a French company (ChapsVision)
  if (siren || small || await frenchProofs(name).catch(() => null)) return { ...number, sources: [{ ...pressSource(name), french: true }] };
  return null;
}

// For a company whose site cannot be read (ChapsVision), what its page of Wikipedia gives: the products and the subsidiaries
// of its box, and the product that a sentence calls its own ("Sa plateforme ArgonOS")
const BOX = /^\|\s*(?:produits?|products?|filiales?|subsidiaries|subsid)\s*=/i;
function boxesOf(wiki) {
  const boxes = [];
  let isInside = false;
  for (const line of wiki.split('\n').map((l) => l.trim())) {
    const field = BOX.exec(line)?.[0];
    // A field goes on until the next one, or the end of the box
    isInside = Boolean(field) || (isInside && !line.startsWith('|') && !line.startsWith('}}'));
    if (field) boxes.push(line.slice(field.length));
    else if (isInside) boxes.push(line);
  }
  return boxes;
}
const ITS = /(?<!\p{L})(?:sa|son|its) (?:plateforme|logiciel|solution|application|platform|software) (\p{Lu}[\p{L}\p{N}]+)/giu;
export async function productsOfWikipedia(name) {
  for (const language of ['fr', 'en']) {
    const query = new URLSearchParams({ action: 'query', format: 'json', redirects: '1', prop: 'revisions', rvprop: 'content', rvslots: 'main', titles: name });
    const { query: { pages } } = await (await read(`https://${language}.wikipedia.org/w/api.php?${query}`)).json();
    const [page] = Object.values(pages);
    const wiki = (page.revisions?.[0].slots.main['*'] ?? '').replace(/<ref[^<>]*\/>|<ref[\s\S]*?<\/ref>/g, '').replace(/\[\[(?:[^[\]|]*\|)?([^[\]|]*)\]\]/g, '$1').replaceAll("'''", '');
    // A wind or a game is not a company
    if (!/\{\{\s*infobox (?:entreprise|société|company)/i.test(wiki)) continue;
    const said = [...wiki.matchAll(ITS)].map((m) => m[1]).filter((product) => /^\p{Lu}/u.test(product));
    const boxed = boxesOf(wiki).flatMap((line) => line.split(/<br\s*\/?>|[*,{}|]/)).map(textOf).filter((product) => product.length > 2 && isName(product));
    const url = `https://${language}.wikipedia.org/wiki/${encodeURIComponent(page.title.replaceAll(' ', '_'))}`;
    const list = [...new Set([...said, ...boxed])].slice(0, 15).map((product) => ({ name: product, url }));
    if (list.length) return list;
  }
  return [];
}

// The products that a site presents: a link whose words are the address of its page ("Découvrir Net Survey" opens /net-survey/),
// and a product with a word more in two headings (Ethnos AI). Words that the site also writes in lower case, with or without
// initials, are no name (Audit RH), nor is the name of the company with a word more (Bassetti France)
const PAGES = 40;
// The pages that every site has
const ASIDE = /^why-|presse?$|legal|privacy|cookie|contact|terms|conditions|careers|carrieres|sitemap|about/i;
// The parts of a site that list other things than its products: the languages of GitHub, the customers of Neo4j, the authors of GitLab
const LISTS = new Set(['trending', 'topics', 'users', 'customers', 'customer-stories', 'case-study', 'case-studies', 'partners', 'event', 'events', 'evenements', 'blog', 'author', 'authors', 'community', 'resources', 'docs', 'pricing', 'press', 'news', 'integrations']);
// On the site of somebody else, only what has its name: Coheris CRM on coheris.com, not Defect Management on owaspsamm.org
function isProductPage(url, name, site) {
  if (url.host.startsWith('docs.') || url.pathname.split('/').slice(0, -1).some((part) => LISTS.has(part))) return false;
  return domainOf(url.href) === domainOf(site) || compact(name).includes(compact(domainOf(url.href).split('.')[0]));
}
const INVITES = /^(?:découvrir|découvrez|discover|explore|learn more about|en savoir plus sur) /i;
// "Anne-Frédérique ROYON" is a person, with the family name in capitals as the French write it
const isPerson = (words) => /^\p{Lu}\p{Ll}/u.test(words) && /^\p{Lu}{4,}$/u.test(words.split(' ').slice(1).at(-1) ?? '');
const isName = (words) => words.split(' ').every((w) => /^[\p{Lu}\d]/u.test(w)) && words.split(' ').length < 4 && !isPerson(words);
async function pagesOf(site) {
  const home = await read(site);
  const html = await home.text();
  const { host } = new URL(home.url);
  const urls = [...new Set(linksOf(html, home.url).map(({ url }) => url).filter((u) => u.host === host && !/\.\w{2,4}$/.test(u.pathname)).map((u) => u.href))].slice(0, PAGES);
  const pages = [{ html, url: home.url }];
  // Five at once, so that the site is not hurried
  for (let i = 0; i < urls.length; i += 5) {
    const some = await Promise.all(urls.slice(i, i + 5).map((url) => read(url).then(async (r) => ({ html: await r.text(), url })).catch(() => null)));
    pages.push(...some.filter(Boolean));
  }
  return pages;
}
// The site of a product given by hand, when it has its own and the one of its maker does not name it: lauria.ai, "par Legal2Digital"
export async function siteOfProduct(name, maker) {
  const its = maker.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  const signed = new RegExp(String.raw`(?:by|par|signée?|©) ${its}(?![\p{L}\p{N}])`, 'iu');
  const found = await Promise.allSettled(['com', 'fr', 'ai', 'io'].map(async (end) => {
    const { url, words } = await wordsOf(`${compact(name)}.${end}`);
    return signed.test(words) && { name, url };
  }));
  return kept(found)[0];
}
// The page of a site that lists all its products (azure.microsoft.com/products): each has a page under it, whose name is
// in the link or in the heading of its card. Null for a site without such a page
const FEW = 10;
// "App Service" is Azure App Service elsewhere on these pages; Batch or Automation, alone, say nothing in a piece of news
function wholeName(name, tool, everything) {
  if (name.includes(tool)) return { name };
  return everything.includes(`${tool} ${name}`) ? { name: `${tool} ${name}` } : { name, isCommon: true };
}
export async function catalogOf(site, tool) {
  const home = await read(site);
  const { host } = new URL(home.url);
  const first = await home.text();
  const page = linksOf(first, home.url).find(({ url }) => url.host === host && /\/products\/?$/.test(url.pathname))?.url;
  if (!page) return null;
  const html = withoutCode(await (await read(page.href)).text());
  const everything = textOf(`${withoutCode(first)} ${html}`);
  const root = `${page.pathname.replace(/\/$/, '')}/`;
  const found = new Map();
  for (const part of html.split(/(?=<h[2-6][\s>])/)) {
    const heading = textOf(/^<h[2-6][^<>]*>([\s\S]*?)<\/h[2-6]>/.exec(part)?.[1] ?? '');
    const its = linksOf(part, page.href).filter(({ url }) => url.host === host && url.pathname.startsWith(root) && /^[^/]+\/?$/.test(url.pathname.slice(root.length)));
    // A card has one product; under another heading (a menu), each link gives its own name
    const isCard = new Set(its.map(({ url }) => url.pathname.replace(/\/$/, ''))).size === 1;
    for (const { words, url } of its) {
      const name = isCard && heading ? heading : words;
      const key = url.pathname.replace(/\/$/, '');
      if (name && name.length <= 60 && !found.has(key)) found.set(key, { ...wholeName(name, tool, everything), url: url.href });
    }
  }
  return found.size >= FEW ? [...found.values()] : null;
}
export async function productsOfSite(site, tool) {
  const pages = await pagesOf(site);
  const lower = new Set(pages.flatMap((p) => textOf(withoutCode(p.html)).match(/(?<![\p{L}\p{N}])\p{Ll}[\p{L}\p{N}]*/gu) ?? []));
  const isOwn = (name) => name.toLowerCase().split(/[ '-]/).some((w) => /\p{L}/u.test(w) && !lower.has(w));
  const withoutInitials = (name) => name.replace(/(?<![\p{L}\p{N}])\p{Lu}{2,4}(?![\p{L}\p{N}])/gu, '');
  const isOther = (name) => !slug(name).startsWith(slug(tool)) && ![...found.values()].some((p) => p.name === name);
  const found = new Map();
  for (const { words, url } of pages.flatMap((p) => linksOf(p.html, p.url))) {
    const name = words.replace(INVITES, '');
    const last = url.pathname.split('/').findLast(Boolean) ?? '';
    if (ASIDE.test(last) || !isProductPage(url, name, site)) continue;
    const isInvited = name !== words || withoutInitials(name).trim().includes(' ');
    // Mobi-Survey 2 is at /mobi-survey/
    const isPage = last && [compact(name), compact(name.replace(/ \d+$/, ''))].includes(compact(last));
    if (isInvited && isPage && isName(name) && isOwn(withoutInitials(name)) && isOther(name) && !found.has(compact(last))) found.set(compact(last), { name, url: url.href });
  }
  const headings = pages.flatMap((p) => [...p.html.matchAll(/<h[1-6][\s>]([\s\S]*?)<\/h[1-6]>/g)].map((m) => ({ words: textOf(`<${m[1]}`), url: p.url })));
  const names = [...found.values()].map((p) => p.name.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`));
  for (const name of names) {
    const more = new RegExp(String.raw`(?<![\p{L}\p{N}])${name} \p{Lu}[\p{L}\p{N}]+`, 'gu');
    const seen = Map.groupBy(headings.flatMap((h) => (h.words.match(more) ?? []).map((product) => ({ product, url: h.url }))), (h) => h.product);
    for (const [product, list] of seen) if (list.length > 1) found.set(compact(product), { name: product, url: list[0].url });
  }
  return [...found.values()].slice(0, 15);
}
