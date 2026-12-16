// The list of tools of tools.json, shared by tools.mjs (command line) and app.mjs (the page).
import { readFile, writeFile } from 'node:fs/promises';

const FILE = new URL('./tools.json', import.meta.url);
const COLORS = ['#F2B38B', '#7FD8B0', '#B3A4F5', '#6FA8DC', '#E8A0BF', '#EBD592', '#8FD3D9', '#C9B79C'];

export const slug = (name) => name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(Boolean).join('-');
export const readTools = async () => JSON.parse(await readFile(FILE, 'utf8'));
export const saveTools = (tools) => writeFile(FILE, `${JSON.stringify(tools, null, 2)}\n`);
export const findTool = (tools, word) => tools.findIndex((t) => t.id === slug(word) || t.name.toLowerCase() === word.trim().toLowerCase());

// A name without case, accents, spaces or signs: Node.js, NodeJS and node js are the same tool
const compact = (name) => slug(name).replaceAll('-', '');
// A feed or a repository without what does not change it: https or http, www, the case, the last slash
function sameAddress(source) {
  if (source.type === 'github') return `github ${source.repo.toLowerCase()}`;
  if (!source.feed) return null;
  const url = new URL(source.feed);
  return `feed ${url.host.toLowerCase().replace(/^www\./, '')}${url.pathname.replace(/\/$/, '')}${url.search}`;
}

// The tool that already has this name, or one of these sources; throws a sentence for the user
function checkTwice(tools, tool) {
  const named = tools.find((t) => compact(t.name) === compact(tool.name) || compact(t.id) === compact(tool.name));
  if (named) throw new Error(`${named.name} is already followed: remove it first to add it again.`);
  for (const source of tool.sources) {
    const address = sameAddress(source);
    const users = tools.filter((t) => t.sources.some((s) => sameAddress(s) === address)).map((t) => t.name);
    const what = source.type === 'github' ? source.repo : source.feed;
    const by = users.length > 1 ? `${users.slice(0, -1).join(', ')} and ${users.at(-1)}` : users[0];
    if (users.length) throw new Error(`${what} is already followed, by ${by}.`);
  }
}

// The source of a feed, read through Feedly
function feedSource(feed) {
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
function githubSource(repo) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`${repo} is not a GitHub repository: write owner/repo, as nodejs/node.`);
  return { type: 'github', name: `the GitHub releases of ${repo}`, url: `https://github.com/${repo}/releases`, repo };
}

// A new tool from a name, feeds, GitHub repositories and a color; throws an Error with a sentence for the user
export function makeTool(tools, { name = '', feeds = [], repos = [], color }) {
  name = name.trim();
  if (!slug(name)) throw new Error('Give the name of the tool, with at least one letter or digit.');
  if (name.length > 40) throw new Error('Give a shorter name: 40 characters at most.');
  const id = /^[a-z]/.test(slug(name)) ? slug(name) : `t-${slug(name)}`;
  const tool = { id, name, color: COLORS[tools.length % COLORS.length], sources: [] };
  for (const feed of feeds.map((f) => f.trim()).filter(Boolean)) tool.sources.push(feedSource(feed));
  for (const repo of repos.map((r) => r.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, '')).filter(Boolean)) tool.sources.push(githubSource(repo));
  // The same feed or repository given twice counts once
  tool.sources = tool.sources.filter((s, i) => tool.sources.findIndex((o) => sameAddress(o) === sameAddress(s)) === i);
  if (!tool.sources.length) throw new Error('Give at least one source: a GitHub repository or the address of a feed.');
  checkTwice(tools, tool);
  // The picture of the GitHub account (nodejs for nodejs/node) is most often the logo of the tool
  const repo = tool.sources.find((s) => s.type === 'github')?.repo;
  if (repo) tool.logoUrl = `https://github.com/${repo.split('/')[0]}.png?size=64`;
  if (color) {
    if (!/^#[\da-f]{6}$/i.test(color)) throw new Error(`${color} is not a color: write it as #RRGGBB.`);
    tool.color = color;
  }
  return tool;
}
