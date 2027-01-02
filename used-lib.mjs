// The version of a tool that the user has: what came out since in its line (Python 3.13, Node.js 24), and until when it gets fixes
const partsOf = (version) => version.split('.').map(Number);
const compare = (a, b) => [0, 1, 2].map((i) => (a[i] ?? 0) - (b[i] ?? 0)).find(Boolean) ?? 0;
const isIn = (line, parts) => line.every((n, i) => parts[i] === n);

// The version as the user writes it, 3.13 or v24.2.0; nothing when it is empty. Throws a sentence for the user
export function checkVersion(given) {
  const version = String(given ?? '').trim().replace(/^v/i, '');
  if (version && !/^\d{1,5}(?:\.\d{1,5}){0,2}$/.test(version)) throw new Error(`${version.slice(0, 40)} is not a version: write it as 3.13 or 3.13.5.`);
  return version;
}

// The line of a version on endoflife.date, the longest name that it starts with: 3.13 for 3.13.5, 24 for 24.2.0
export function lineOf(version, lines = []) {
  const parts = partsOf(version);
  return lines.filter((l) => /^\d+(?:\.\d+)*$/.test(l.name) && isIn(partsOf(l.name), parts)).sort((a, b) => b.name.length - a.name.length)[0];
}

// releases: the stable ones of its news, each with its parts; isMinor: its lines are those of the minor versions, when endoflife.date does not know them
export function usedOf(version, { lines, releases, isMinor }) {
  const parts = partsOf(version);
  const line = lineOf(version, lines);
  const depth = isMinor ? 2 : 1;
  const own = line ? partsOf(line.name) : parts.slice(0, depth);
  const mine = releases.filter((r) => isIn(own, r.parts)).sort((a, b) => compare(b.parts, a.parts));
  // endoflife.date also knows the newest one of a line that the news no longer name
  const listed = line?.latest && /^\d+(?:\.\d+)*$/.test(line.latest.name) ? { ...line.latest, parts: partsOf(line.latest.name) } : null;
  const [latest] = [mine[0], listed].filter(Boolean).sort((a, b) => compare(b.parts, a.parts));
  // "3.13" says the line, and not which of its versions
  const isWhole = parts.length > own.length;
  const later = isWhole ? mine.filter((r) => compare(r.parts, parts) > 0) : [];
  const show = (r) => r && { name: r.name, date: r.date, url: r.url };
  return {
    version, line: line?.name, isWhole, latest: show(latest), fixes: line?.fixes, support: line?.support,
    gap: latest ? Math.sign(compare(latest.parts, parts)) : undefined,
    later: later.length, security: later.filter((r) => r.isSecurity).map(show),
    // The news go back to this version, or the count is a minimum
    isCounted: mine.some((r) => compare(r.parts, parts) <= 0),
  };
}
