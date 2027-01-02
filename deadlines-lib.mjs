// The days to come when a version or a model of a tool ends. endoflife.date lists those of the languages, the frameworks and
// some models; the release notes give the others: "The experimental advisor in Claude Code turns off in January"
const API = 'https://endoflife.date/api/v1/products/';
const plain = (name) => name.toLowerCase().replaceAll(/[^\p{L}\p{N}]/gu, '');

// The name of a tool on endoflife.date, when one of its products has exactly this label (Neo4j)
export async function productNamed(name, get) {
  const { result } = await (await get(API)).json();
  return result.find((p) => plain(p.label) === plain(name))?.name ?? null;
}

// What ends, and when: the fixes of a version, then its security support; a model, on a given day or not before it
export async function lifecycleOf(product, tool, get) {
  const { result } = await (await get(`${API}${product}/`)).json();
  // Its own label for what "end of life" means tells a model of an API from a version
  const isModels = /deprecated/i.test(result.labels?.eol ?? '');
  const label = result.label.endsWith(tool) ? tool : result.label;
  const list = result.releases.flatMap((r) => {
    const name = isModels ? r.label : `${label} ${r.label}`;
    const { name: line } = r;
    if (isModels) return r.eolFrom ? [{ name, date: r.eolFrom, kind: r.eoasFrom ? 'model' : 'earliest' }] : [];
    return [r.eoasFrom && { name, line, date: r.eoasFrom, kind: 'fixes' }, r.eolFrom && { name, line, date: r.eolFrom, kind: 'support' }].filter(Boolean);
  });
  // Its lines of versions, for the one that the user has
  const lines = isModels ? [] : result.releases.map((r) => ({ name: r.name, fixes: r.eoasFrom, support: r.eolFrom, latest: r.latest && { name: r.latest.name, date: r.latest.date, url: r.latest.link ?? result.links.html } }));
  return { url: result.links.html, label, list, lines };
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DATE = new RegExp(String.raw`\b(${MONTHS.join('|')}) (\d{1,2})(?:st|nd|rd|th)?\b(?:,? (20\d{2})\b)?`, 'gi');
// The days that a text gives. Without a year, it is the first one from the day of the news
function daysIn(text, from) {
  return [...text.matchAll(DATE)].map(([, month, day, year]) => {
    const on = (y) => new Date(Date.UTC(y, MONTHS.indexOf(month.toLowerCase()), Number(day))).toISOString().slice(0, 10);
    if (year) return on(Number(year));
    const first = on(Number(from.slice(0, 4)));
    return first >= from ? first : on(Number(from.slice(0, 4)) + 1);
  });
}
// The end that a release note announces: the day in its title, or else the first one to come in its summary
function endIn({ title, summary = '', date }, today) {
  return [...daysIn(title, date), ...daysIn(summary, date)].find((d) => d >= today && d > date);
}

// The ends to come of a tool, the nearest first. A model in both lists is shown once. With the version that the user has, only its line counts
export function deadlinesOf(news, lifecycle, now, used) {
  const today = now.toISOString().slice(0, 10);
  const listed = (lifecycle?.list ?? []).filter((d) => d.date >= today && (!used?.line || !d.line || d.line === used.line)).map((d) => ({ ...d, url: lifecycle.url, isUsed: Boolean(used?.line && d.line) }));
  const told = news.filter((e) => e.type === 'retired').flatMap((e) => {
    const date = endIn(e, today);
    const isListed = listed.some((d) => d.date === date && e.title.includes(d.name));
    return date && !isListed ? [{ name: e.title, date, kind: 'news', url: e.url }] : [];
  });
  return [...listed, ...told].sort((a, b) => a.date.localeCompare(b.date));
}
