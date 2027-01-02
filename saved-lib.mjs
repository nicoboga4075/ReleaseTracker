// The news saved for later (saved.json, that Git ignores). Each one is kept whole: it stays
// readable once its source no longer lists it, or its tool is no longer followed
import { readFile, rename, writeFile } from 'node:fs/promises';

const FILE = new URL('./saved.json', import.meta.url);
const DRAFT = new URL('./saved.json.tmp', import.meta.url);

const isLink = (value, protocols) => URL.canParse(value) && protocols.includes(new URL(value).protocol);
const isSame = (a, b) => a.url === b.url && a.title === b.title;
const line = (value, length) => (typeof value === 'string' ? value.slice(0, length) : '');

// Without the file, nothing is saved yet; a file that cannot be read is an error, so that it is never written over
export async function readSaved() {
  try {
    return JSON.parse(await readFile(FILE, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

// Only what the page shows is kept
export function cleaned(entry) {
  const { url, title, date, image, read, also, names } = entry ?? {};
  if (!isLink(url, ['http:', 'https:']) || !line(title, 1) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new Error('This piece of news cannot be saved.');
  const list = (values) => (Array.isArray(values) ? values.slice(0, 20).map((v) => line(v, 60)) : []);
  return {
    tool: line(entry.tool, 60),
    also: list(also),
    names: list(names),
    type: line(entry.type, 20),
    date,
    title,
    url,
    summary: line(entry.summary, 2000),
    site: line(entry.site, 100),
    ...(isLink(image, ['http:', 'https:']) && { image }),
    ...(read > 0 && { read: Number(read) }),
  };
}

// One change after the other: two quick clicks must not lose one of them
let last = Promise.resolve();
function changeSaved(edit) {
  const done = last.then(async () => {
    const saved = edit(await readSaved());
    // Written beside first: a stop in the middle leaves the list as it was
    await writeFile(DRAFT, `${JSON.stringify(saved, null, 2)}\n`);
    await rename(DRAFT, FILE);
  });
  last = done.catch(() => {});
  return done;
}

export const saveEntry = (entry) => changeSaved((saved) => [entry, ...saved.filter((e) => !isSame(e, entry))]);
export const replaceSaved = (entries) => changeSaved(() => entries);
export const unsaveEntry = (entry) => changeSaved((saved) => saved.filter((e) => !isSame(e, entry)));
