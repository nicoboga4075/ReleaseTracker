// The list of tools, shared by build.mjs, tools.mjs (command line) and app.mjs (the page): tools.json gives the tools of
// the repository, tools.local.json (not in git) the tools added and removed on this computer, and those set aside:
// added here, then removed, kept with their settings until they are added back or forgotten. It also gives the versions that the user has.
import { readFile, writeFile } from 'node:fs/promises';
import { checkVersion } from './used-lib.mjs';

const SHARED = new URL('./tools.json', import.meta.url);
const LOCAL = new URL('./tools.local.json', import.meta.url);
const COLORS = ['#F2B38B', '#7FD8B0', '#B3A4F5', '#6FA8DC', '#E8A0BF', '#EBD592', '#8FD3D9', '#C9B79C'];

export const slug = (name) => name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(Boolean).join('-');
const readShared = async () => JSON.parse(await readFile(SHARED, 'utf8'));

// What this computer adds and removes; nothing when tools.local.json does not exist
export async function readLocal() {
  try {
    return { added: [], removed: [], aside: [], used: {}, ...JSON.parse(await readFile(LOCAL, 'utf8')) };
  } catch (error) {
    if (error.code === 'ENOENT') return { added: [], removed: [], aside: [], used: {} };
    throw new Error(`tools.local.json could not be read: ${error.message}`);
  }
}

// Puts the changes of another computer in the place of those of this one (backup-lib.mjs)
export const replaceLocal = (local) => writeFile(LOCAL, `${JSON.stringify(local, null, 2)}\n`);

// The union of the two files: the tools of tools.json without those removed here, then the tools added here.
// A tool added here with the id of a tool of tools.json takes its place
function union(shared, { added, removed }) {
  const hidden = new Set(removed.map((word) => shared[findTool(shared, word)]?.id));
  const isShared = (tool) => shared.some((t) => t.id === tool.id);
  const kept = shared.map((t) => added.find((a) => a.id === t.id) ?? (hidden.has(t.id) ? null : t)).filter(Boolean);
  return [...kept, ...added.filter((t) => !isShared(t))];
}
// The version that the user has is kept apart, so that a tool of tools.json stays the same as there
const withUsed = (tools, used) => tools.map((t) => (used[t.id] ? { ...t, used: used[t.id] } : t));
export async function readTools() {
  const local = await readLocal();
  return withUsed(union(await readShared(), local), local.used);
}

// The tools added here, then removed
export const asideTools = async () => (await readLocal()).aside;
// The tools that are not followed on this computer and can be restored: those of tools.json, then those set aside
export async function removedTools() {
  const tools = await readTools();
  const shared = (await readShared()).filter((t) => !tools.some((o) => o.id === t.id));
  return [...withUsed(shared, (await readLocal()).used), ...await asideTools()];
}

// Writes what differs from tools.json in tools.local.json: tools.json never changes.
// A tool set aside that is followed again leaves the tools set aside
export async function saveTools(tools, asideNow) {
  const shared = await readShared();
  const aside = (asideNow ?? await asideTools()).filter((t) => !tools.some((o) => o.id === t.id));
  const same = new Set(shared.map((t) => JSON.stringify(t)));
  const added = tools.map(({ used: _, ...t }) => t).filter((t) => !same.has(JSON.stringify(t)));
  // One of tools.json that is removed keeps its version, for the day when it is added back
  const before = Object.entries((await readLocal()).used).filter(([id]) => shared.some((t) => t.id === id) && !tools.some((t) => t.id === id));
  const used = Object.fromEntries([...before, ...tools.filter((t) => t.used).map((t) => [t.id, t.used])]);
  const removed = shared.map((t) => t.id).filter((id) => !tools.some((t) => t.id === id));
  await writeFile(LOCAL, `${JSON.stringify({ added, removed, ...(aside.length && { aside }), ...(Object.keys(used).length && { used }) }, null, 2)}\n`);
}

export const findTool = (tools, word) => tools.findIndex((t) => t.id === slug(word) || t.name.toLowerCase() === word.trim().toLowerCase());

// Stops following one or several tools. Those of tools.json can always be restored from there; those added here are set aside
export async function removeTools(tools, gone) {
  const shared = await readShared();
  const own = gone.filter((tool) => !shared.some((t) => t.id === tool.id));
  const aside = (await asideTools()).filter((t) => !own.some((o) => o.id === t.id));
  await saveTools(tools.filter((t) => !gone.includes(t)), [...aside, ...own]);
}
// Follows again a tool that was removed, as it was; throws a sentence for the user when another tool took its name or its addresses
export async function restoreTool(tools, tool) {
  if ((await asideTools()).some((t) => t.id === tool.id)) {
    checkName(tools, tool.name);
    checkSources(tools, tool.sources.filter((s) => s.type !== 'press'));
  }
  await saveTools([...tools, tool]);
}
// Forgets a tool set aside, for good; false when there is none with this id
export async function forgetTool(id) {
  const aside = await asideTools();
  if (!aside.some((t) => t.id === id)) return false;
  await saveTools(await readTools(), aside.filter((t) => t.id !== id));
  return true;
}

// A name without case, accents, spaces or signs: Node.js, NodeJS and node js are the same tool
const compact = (name) => slug(name).replaceAll('-', '');
// A feed or a repository without what does not change it: https or http, www, the case, the last slash
function sameAddress(source) {
  if (source.type === 'github') return `github ${source.repo.toLowerCase()}`;
  if (!source.feed) return `${source.type} ${source.query ?? source.account ?? source.url}`;
  const url = new URL(source.feed);
  return `feed ${url.host.toLowerCase().replace(/^www\./, '')}${url.pathname.replace(/\/$/, '')}${url.search}`;
}

// Adds to a tool what its name gave (site-lib.mjs), without the sources that another tool already follows
export function complete(tools, tool, { sources, company, ...more }) {
  const isFree = (source) => !tools.some((t) => t.sources.some((s) => sameAddress(s) === sameAddress(source)));
  const free = sources.filter(isFree);
  if (company && !tool.company) tool.company = company;
  if (free.length) Object.assign(tool, more, { sources: free });
  // Another tool follows them (the Azure Blog, with Microsoft): the press is left, with its own site for its logo
  else if (company && more.site) tool.site = more.site;
}

// The name of a tool, that no other tool has; throws a sentence for the user
function checkName(tools, given) {
  const name = given.trim();
  if (!slug(name)) throw new Error('Give the name of the tool, with at least one letter or digit.');
  if (name.length > 40) throw new Error('Give a shorter name: 40 characters at most.');
  const named = tools.find((t) => compact(t.name) === compact(name) || compact(t.id) === compact(name));
  if (named) throw new Error(`${named.name} is already followed: edit it, or remove it first to add it again.`);
  return name;
}
// No tool has one of these sources yet; throws a sentence for the user
function checkSources(tools, sources) {
  for (const source of sources) {
    const address = sameAddress(source);
    const users = tools.filter((t) => t.sources.some((s) => sameAddress(s) === address)).map((t) => t.name);
    const what = source.type === 'github' ? source.repo : source.feed;
    const by = users.length > 1 ? `${users.slice(0, -1).join(', ')} and ${users.at(-1)}` : users[0];
    if (users.length) throw new Error(`${what} is already followed, by ${by}.`);
  }
}

// The source of a feed, read through Feedly
export function feedSource(feed) {
  let url;
  try {
    url = new URL(feed);
  } catch {
    throw new Error(`${feed} is not an address: it starts with https://`);
  }
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error(`${feed} is not the address of a feed: it starts with https://`);
  return { type: 'feedly', name: `Feedly (${url.host})`, url: url.origin, feed: url.href };
}

// The source of the releases of a GitHub repository (owner/repo or its address)
function githubSource(given) {
  const repo = given.replace(/^https:\/\/github\.com\//, '').replace(/\/$/, '');
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`${repo} is not a GitHub repository: write owner/repo, as nodejs/node.`);
  return { type: 'github', name: `the GitHub releases of ${repo}`, url: `https://github.com/${repo}/releases`, repo };
}

// The articles of the press about a tool without a repository or a feed (ASML has neither)
export function pressSource(name) {
  const words = encodeURIComponent(`"${name}"`);
  return { type: 'press', name: 'Google News (articles of the press)', url: `https://news.google.com/search?q=${words}`, query: name };
}
// The picture of the GitHub account (nodejs for nodejs/node) is most often the logo of the tool
const accountLogo = (repo) => `https://github.com/${repo.split('/')[0]}.png?size=64`;
// The names of the agents and assistants, each one once
function checkAgents(agents) {
  const named = [...new Set(agents.map((a) => a.trim()).filter(Boolean))];
  if (named.length > 12 || named.some((a) => a.length > 40)) throw new Error('Give at most 12 agents or assistants, of 40 characters at most.');
  return named;
}
// A company with the name of its tool says nothing more: it counts as none
function checkCompany(company, name) {
  if (company.trim().length > 60) throw new Error('Give a shorter name of company: 60 characters at most.');
  return compact(company) === compact(name) ? '' : company.trim();
}

// When its company was founded, when the sources do not say it or give another date (Legal2Digital is older than its entry in the French register):
// a year, a month or a day, as 2012, 2012-09 or 2012-09-04
function checkFounded(founded) {
  const date = String(founded).trim();
  if (!date) return '';
  const isDate = /^\d{4}(?:-\d{2}){0,2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().startsWith(date);
  if (!isDate || new Date(date) > new Date() || date < '1000') throw new Error(`${date} is not a founding date: write it as 2012 or 2012-09-04.`);
  return date;
}
// The DUNS number of its company, that only Dun & Bradstreet gives: nine digits, often written 12-345-6789
function checkDuns(duns) {
  const digits = duns.replace(/[\s-]/g, '');
  if (digits && !/^\d{9}$/.test(digits)) throw new Error(`${duns.trim()} is not a DUNS number: it has nine digits, as 12-345-6789.`);
  return digits;
}

// The SIREN of a French company (nine digits), or its SIRET (fourteen, that begin with it): the SIREN is kept.
// Its last digit checks the others, so a mistake is seen at once
function checkSiren(number) {
  const digits = number.replace(/[\s.-]/g, '');
  if (!digits) return '';
  const siren = digits.slice(0, 9);
  const sum = [...siren].reduce((total, d, i) => total + (i % 2 ? [0, 2, 4, 6, 8, 1, 3, 5, 7, 9][d] : Number(d)), 0);
  if (!/^(?:\d{9}|\d{14})$/.test(digits) || sum % 10) throw new Error(`${number.trim()} is not a SIREN (nine digits) or a SIRET (fourteen digits): check it and try again.`);
  return siren;
}

// What only the user can say of a tool: its license and its price, each one of a few words; nothing when it is not given
export const LICENSES = ['open-source', 'proprietary'];
export const PRICINGS = ['free', 'freemium', 'premium'];
function checkWord(given, words, what) {
  const word = given.trim().toLowerCase();
  if (word && !words.includes(word)) throw new Error(`${given.trim()} is not a ${what}: choose ${words.slice(0, -1).join(', ')} or ${words.at(-1)}.`);
  return word;
}

// The version of a tool that the user has; nothing takes it away
export async function setUsed(tools, id, version) {
  const used = checkVersion(version);
  await saveTools(tools.map(({ used: before, ...t }) => {
    const own = t.id === id ? used : before;
    return own ? { ...t, used: own } : t;
  }));
}

// The names of a company: Alphabet (Google) is also Alphabet, and Google
function companyNames({ name, news = [] }) {
  const inside = /\(([^()]+)\)/.exec(name)?.[1];
  return [name, name.replace(/\([^()]*\)/, ''), inside, ...news].map((n) => n?.trim()).filter(Boolean);
}
// The company of a new tool when other tools already have it, with a sentence for the user; null when none has.
// Google, Google Cloud, and any tool whose company is given as Google: all have the one of Gemini.
// found gives the companies that the last build found for the tools without a given one (Nvidia), by id
export function sameCompany(tools, tool, found = {}) {
  const isNamed = (alias) => compact(alias) === compact(tool.company?.name ?? tool.name) || `${slug(tool.name)}-`.startsWith(`${slug(alias)}-`);
  const companyFor = (t) => t.company ?? (found[t.id] ? { name: found[t.id] } : null);
  const others = tools.filter((t) => t.id !== tool.id && companyFor(t));
  const owner = others.find((t) => companyNames(companyFor(t)).some(isNamed));
  if (!owner) return null;
  const company = companyFor(owner);
  const alias = companyNames(company).findLast(isNamed);
  const isItself = (t) => compact(t.name) === compact(alias);
  const its = others.filter((t) => companyFor(t).name === company.name);
  const names = its.filter((t) => !isItself(t)).map((t) => t.name);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  const parts = [its.some(isItself) && 'one of your tools', list && `the company of ${list}`].filter(Boolean);
  return { company, text: `${alias} is already ${parts.join(', and ')}.` };
}

// The articles about its name, that a tool follows when it has no other source
const isOwnPress = (source, name) => source.type === 'press' && source.query === name;
// What the page can change in a tool: its name, its repository, its feed, the agents and the company given by hand.
// Its other sources (the reader of the Claude changelog, the articles of a site about several tools) stay as they are
const isPlain = { github: (s) => s.type === 'github', feed: (s) => s.type === 'feedly' && !s.match && !s.kind && !s.upcoming };
export function fieldsOf({ id, name, sources, agents = [], company, siren = '', duns = '', founded = '', president = '', license = '', pricing = '' }) {
  const repo = sources.find(isPlain.github);
  const feed = sources.find(isPlain.feed);
  const others = sources.filter((s) => s !== repo && s !== feed && !isOwnPress(s, name)).length;
  return { id, name, repo: repo?.repo ?? '', feed: feed?.feed ?? '', agents, company: company?.name ?? '', siren, duns, founded, president, license, pricing, others };
}
// Puts the new source in the place of the old one; the same one stays as it is, none takes it away
function swap(sources, old, source) {
  if (old && source && sameAddress(old) === sameAddress(source)) return sources;
  if (!old) return source ? [...sources, source] : sources;
  return sources.flatMap((s) => (s === old ? [source].filter(Boolean) : [s]));
}
function setOrDelete(tool, field, value) {
  if (value) tool[field] = value;
  else delete tool[field];
}
// The tool with its new fields; it keeps its id, its color and its place. Throws an Error with a sentence for the user
export function editTool(tools, id, { name = '', repo = '', feed = '', agents = [], company = '', siren = '', duns = '', founded = '', president = '', license = '', pricing = '' }) {
  const old = tools.find((t) => t.id === id);
  const others = tools.filter((t) => t !== old);
  const tool = { ...old, name: checkName(others, name) };
  const before = old.sources.filter((s) => !isOwnPress(s, old.name));
  const withRepo = swap(before, before.find(isPlain.github), repo.trim() ? githubSource(repo.trim()) : null);
  const sources = swap(withRepo, before.find(isPlain.feed), feed.trim() ? feedSource(feed.trim()) : null);
  const added = sources.filter((s) => !before.includes(s));
  checkSources([...others, { name: old.name, sources: before }], added);
  tool.sources = sources.length ? sources : [pressSource(tool.name)];
  // Its picture follows its repository or its feed, unless it has its own
  if (added.length || sources.length < before.length) {
    const account = sources.find(isPlain.github)?.repo;
    setOrDelete(tool, 'logoUrl', account && accountLogo(account));
  }
  const named = checkAgents(agents);
  setOrDelete(tool, 'agents', named.length ? named : null);
  setOrDelete(tool, 'siren', checkSiren(siren));
  setOrDelete(tool, 'duns', checkDuns(duns));
  setOrDelete(tool, 'founded', checkFounded(founded));
  setOrDelete(tool, 'president', String(president).trim().slice(0, 60));
  setOrDelete(tool, 'license', checkWord(license, LICENSES, 'license'));
  setOrDelete(tool, 'pricing', checkWord(pricing, PRICINGS, 'price'));
  const maker = checkCompany(company, tool.name);
  // The same company keeps its Wikidata number and its share
  if (company.trim() !== (old.company?.name ?? '')) setOrDelete(tool, 'company', maker ? { name: maker } : null);
  return tool;
}

// A tool that has only its name
export const isBare = (tool) => tool.sources.every((s) => isOwnPress(s, tool.name));
// A new tool from a name, feeds, GitHub repositories, the names of its agents and assistants, its company, its license, its price and a color; throws an Error with a sentence for the user
export function makeTool(tools, { name: given = '', feeds = [], repos = [], agents = [], company = '', siren = '', duns = '', founded = '', president = '', license = '', pricing = '', color }) {
  const name = checkName(tools, given);
  const id = /^[a-z]/.test(slug(name)) ? slug(name) : `t-${slug(name)}`;
  const tool = { id, name, color: COLORS[tools.length % COLORS.length], sources: [] };
  for (const feed of feeds.map((f) => f.trim()).filter(Boolean)) tool.sources.push(feedSource(feed));
  for (const repo of repos.map((r) => r.trim()).filter(Boolean)) tool.sources.push(githubSource(repo));
  // The same feed or repository given twice counts once
  tool.sources = tool.sources.filter((s, i) => tool.sources.findIndex((o) => sameAddress(o) === sameAddress(s)) === i);
  checkSources(tools, tool.sources);
  if (!tool.sources.length) tool.sources.push(pressSource(name));
  const named = checkAgents(agents);
  if (named.length) tool.agents = named;
  const maker = checkCompany(company, name);
  if (maker) tool.company = { name: maker };
  setOrDelete(tool, 'siren', checkSiren(siren));
  setOrDelete(tool, 'duns', checkDuns(duns));
  setOrDelete(tool, 'founded', checkFounded(founded));
  setOrDelete(tool, 'president', String(president).trim().slice(0, 60));
  setOrDelete(tool, 'license', checkWord(license, LICENSES, 'license'));
  setOrDelete(tool, 'pricing', checkWord(pricing, PRICINGS, 'price'));
  const repo = tool.sources.find((s) => s.type === 'github')?.repo;
  if (repo) tool.logoUrl = accountLogo(repo);
  if (color) {
    if (!/^#[\da-f]{6}$/i.test(color)) throw new Error(`${color} is not a color: write it as #RRGGBB.`);
    tool.color = color;
  }
  return tool;
}
