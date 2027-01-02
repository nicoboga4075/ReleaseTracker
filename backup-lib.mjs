// The user's own data in one file, to keep it or to take it to another computer: the tools added and removed, with the versions
// in use, the saved news and the notifications. An import takes the place of what this computer has, which is kept first in before-import.json
import { writeFile } from 'node:fs/promises';
import { changeChoices, changeWords, readChoices } from './notify-lib.mjs';
import { cleaned, readSaved, replaceSaved } from './saved-lib.mjs';
import { LICENSES, PRICINGS, readLocal, readTools, replaceLocal } from './tools-lib.mjs';
import { checkVersion } from './used-lib.mjs';
import { cleanWords } from './words-lib.mjs';

const BEFORE = new URL('./before-import.json', import.meta.url);
const MOST_TOOLS = 300;
const MOST_SAVED = 5000;

export async function makeBackup() {
  const { on, kinds, muted, words } = await readChoices();
  return { app: 'release-tracker', format: 1, at: new Date().toISOString(), tools: await readLocal(), saved: await readSaved(), notify: { on, kinds, muted, words } };
}

// A file can come from anywhere: only what a tool can hold is kept, and what goes in an address or in the page is checked
const isWeb = (value) => URL.canParse(value) && ['http:', 'https:'].includes(new URL(value).protocol);
const isShort = (value) => typeof value === 'string' && value.length > 0 && value.length <= 300;
const matches = (test) => (value) => typeof value === 'string' && test.test(value);
const isFlag = (value) => typeof value === 'boolean';
const isList = (value) => Array.isArray(value) && value.length <= 50 && value.every(isShort);
const isId = matches(/^[a-z][a-z0-9-]{0,60}$/);
function isPattern(value) {
  try {
    return isShort(value) && Boolean(new RegExp(value, 'i'));
  } catch {
    return false;
  }
}
const SOURCE = {
  type: matches(/^[a-z-]{1,40}$/), name: isShort, url: isWeb, feed: isWeb, repo: matches(/^[\w.-]+\/[\w.-]+$/), account: matches(/^[\w.-]+$/),
  query: isShort, kind: matches(/^[a-z]+$/), match: isPattern, upcoming: isFlag,
};
const COMPANY = { name: isShort, wikidata: matches(/^Q\d+$/), stock: matches(/^[\w.^=-]{1,20}$/), founded: matches(/^\d{4}(?:-\d{2}){0,2}$/), news: isList };
const isNames = (value) => typeof value === 'object' && value !== null && Object.entries(value).length <= 50 && Object.entries(value).every(([a, b]) => isShort(a) && isShort(b));
const TOOL = {
  id: isId, name: isShort, color: matches(/^#[\da-f]{6}$/i), logo: matches(/^[\w-]+\.png$/), logoUrl: (value) => isWeb(value) && value.startsWith('https:'), site: isWeb,
  license: (value) => LICENSES.includes(value), pricing: (value) => PRICINGS.includes(value), country: matches(/^[A-Z]{2}$/), endoflife: matches(/^[a-z0-9-]+$/),
  siren: matches(/^\d{9}$/), duns: matches(/^\d{9}$/), founded: matches(/^\d{4}(?:-\d{2}){0,2}$/), president: isShort, agents: isList, creators: isNames,
  models: isFlag, found: isFlag, isWhite: isFlag,
};
// The fields that are right, without the others, in the same order
const keep = (value, fields) => Object.fromEntries(Object.entries(value ?? {}).filter(([name, its]) => Object.hasOwn(fields, name) && fields[name](its)));
function cleanTool(given) {
  const { id, name, color = '#B9C3DA' } = keep(given, TOOL);
  const sources = (Array.isArray(given?.sources) ? given.sources : []).map((s) => keep(s, SOURCE)).filter((s) => s.type && s.name && s.url);
  if (!id || !name || !sources.length) throw new Error('One of the tools of this file cannot be read: nothing was changed.');
  const company = keep(given.company, COMPANY);
  const used = checkVersion(given.used);
  const isOwn = { company: () => Boolean(company.name), sources: () => true, used: () => Boolean(used) };
  return keep({ ...given, color, company, sources, used }, { ...TOOL, ...isOwn });
}
function cleanTools(list) {
  if (list !== undefined && (!Array.isArray(list) || list.length > MOST_TOOLS)) throw new Error('The tools of this file cannot be read: nothing was changed.');
  return [...new Map((list ?? []).map(cleanTool).map((t) => [t.id, t])).values()];
}
function cleanAll({ app, format, tools, saved, notify }) {
  if (app !== 'release-tracker' || typeof tools !== 'object' || tools === null) throw new Error('This file is not an export of Release Tracker.');
  if (format !== 1) throw new Error('This file comes from a newer version of Release Tracker: update this one first.');
  if (!Array.isArray(saved) || saved.length > MOST_SAVED) throw new Error('The saved news of this file cannot be read: nothing was changed.');
  const used = Object.entries(tools.used ?? {}).filter(([id]) => isId(id)).map(([id, version]) => [id, checkVersion(version)]).filter(([, version]) => version);
  return {
    local: { added: cleanTools(tools.added), removed: (Array.isArray(tools.removed) ? tools.removed : []).filter(isId), aside: cleanTools(tools.aside), used: Object.fromEntries(used) },
    saved: saved.map(cleaned),
    notify: { on: notify?.on === true, kinds: notify?.kinds ?? [], muted: notify?.muted ?? [] },
    words: cleanWords(notify?.words ?? []),
  };
}

// Takes the place of what this computer has; gives the tools whose news must be read, new or not the same as before
export async function restoreBackup(file, data) {
  const { local, saved, notify, words } = cleanAll(file ?? {});
  await writeFile(BEFORE, `${JSON.stringify(await makeBackup(), null, 2)}\n`);
  const textOf = ({ used: _, ...tool }) => JSON.stringify(tool);
  const before = new Set((await readTools()).map(textOf));
  await replaceLocal(local);
  await replaceSaved(saved);
  await changeChoices(notify, data);
  await changeWords(words);
  const tools = await readTools();
  // The lines of versions of a tool are read with it, for the one in use
  const isRead = (t) => before.has(textOf(t)) && (!t.used || data.tools.some((o) => o.id === t.id && o.lifecycle?.lines));
  return { read: tools.filter((t) => !isRead(t)).map((t) => t.id), tools: tools.length, saved: saved.length };
}
