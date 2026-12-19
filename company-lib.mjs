// What is public about the company behind a tool: its CEO (Wikidata), the price of its share (Yahoo Finance),
// and the news of a change of CEO, an acquisition or a listing on the stock market (Google News).
// No account and no key. Shared by build.mjs and app.mjs, which reads the prices again while the page is open.
const DAY = 864e5;
const YEAR = 365 * DAY;
// Wikidata gives a number to each kind of fact (P) and to each thing (Q): https://www.wikidata.org/wiki/Property:P169
const CEO = 'P169';
const STOCK_EXCHANGE = 'P414';
// The number that names one share in the world
const ISIN = 'P946';
const SYMBOL = 'P249';
const START = 'P580';
const END = 'P582';
const NASDAQ = 'Q82059';
const NYSE = 'Q13677';
const NEWS_DAYS = 183;
// An acquisition is rarer, and takes months to complete: 18 months
const ACQUISITION_DAYS = 548;

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), headers: { 'user-agent': 'release-tracker' } });
  if (!res.ok) throw Object.assign(new Error(`${new URL(url).host} answered ${res.status}`), { status: res.status, after: Number(res.headers.get('retry-after')) });
  return res.json();
}

// The price of a share now, with its lowest and highest of the day and of the last 12 months
// (since its first day on the market for a company listed less than a year ago)
export async function priceOf(symbol) {
  const { chart } = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=1d`);
  const m = chart.result?.[0]?.meta;
  if (!Number.isFinite(m?.regularMarketPrice)) throw new Error(`no price found for ${symbol}`);
  const range = (low, high) => (Number.isFinite(low) && Number.isFinite(high) ? { low, high } : null);
  return {
    symbol: m.symbol, currency: m.currency, market: m.fullExchangeName, price: m.regularMarketPrice,
    change: m.regularMarketChangePercent ?? (m.chartPreviousClose ? (m.regularMarketPrice / m.chartPreviousClose - 1) * 100 : null),
    at: new Date(m.regularMarketTime * 1000).toISOString(),
    day: range(m.regularMarketDayLow, m.regularMarketDayHigh),
    year: range(m.fiftyTwoWeekLow, m.fiftyTwoWeekHigh),
    listed: m.firstTradeDate ? new Date(m.firstTradeDate * 1000).toISOString().slice(0, 10) : null,
  };
}

// Wikidata refuses many questions at once (429): they are asked one after the other, and again after a pause
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
async function askWikidata(params, tries = 3) {
  try {
    return await getJson(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ format: 'json', ...params })}`);
  } catch (error) {
    if (error.status !== 429 || tries < 2) throw error;
    await wait(Math.min(error.after || 5, 30) * 1000);
    return askWikidata(params, tries - 1);
  }
}
let queue = Promise.resolve();
function wikidata(params) {
  const answer = queue.then(() => askWikidata(params));
  queue = answer.catch(() => {});
  return answer;
}
const entitiesOf = async (ids) => (await wikidata({ action: 'wbgetentities', ids: ids.join('|'), props: 'claims|labels', languages: 'en|mul' })).entities ?? {};
const labelOf = (entity) => entity?.labels?.en?.value ?? entity?.labels?.mul?.value;
const claims = (entity, property) => (entity?.claims?.[property] ?? []).filter((c) => c.rank !== 'deprecated' && c.mainsnak.datavalue);
const valueOf = (claim) => claim.mainsnak.datavalue.value;
// Wikidata writes +2021-00-00 when it only knows the year
function dateOf(claim, property) {
  const time = claim.qualifiers?.[property]?.[0]?.datavalue?.value?.time;
  return time ? time.slice(1, 11).replaceAll('-00', '') : null;
}
const isCompany = (entity) => [CEO, STOCK_EXCHANGE, ISIN].some((p) => claims(entity, p).length);

// The name of a company as people say it: ASML for ASML Holding N.V.
const LEGAL = new Set(['holding', 'holdings', 'group', 'groupe', 'inc', 'corp', 'corporation', 'company', 'co', 'ltd', 'limited', 'plc', 'llc', 'pbc', 'nv', 'sa', 'se', 'ag', 'gmbh', 'spa']);
export function shortName(name) {
  const words = name.trim().split(' ');
  while (words.length > 1 && LEGAL.has(words.at(-1).replaceAll(/[.,]/g, '').toLowerCase())) words.pop();
  const short = words.join(' ').trim();
  return short.endsWith(',') ? short.slice(0, -1) : short;
}

// The company of Wikidata with this name, whatever its legal form; null when there is none (a language, a product)
async function findCompany(name) {
  const { search = [] } = await wikidata({ action: 'wbsearchentities', search: name, language: 'en', limit: '7' });
  const same = search.filter((s) => [s.label, s.match?.text].some((found) => found && shortName(found).toLowerCase() === shortName(name).toLowerCase())).map((s) => s.id);
  if (!same.length) return null;
  const entities = await entitiesOf(same);
  return same.map((id) => entities[id]).find(isCompany) ?? null;
}

// The CEO of today and the one before, with their dates
async function ceoOf(entity) {
  const terms = claims(entity, CEO).map((c) => ({ id: valueOf(c).id, since: dateOf(c, START), until: dateOf(c, END), ended: Boolean(c.qualifiers?.[END]), preferred: c.rank === 'preferred' }));
  const latest = (a, b) => b.preferred - a.preferred || (b.since ?? '').localeCompare(a.since ?? '');
  const now = terms.filter((t) => !t.ended).sort(latest)[0];
  if (!now) return null;
  const before = terms.filter((t) => t.until && t.id !== now.id).sort((a, b) => b.until.localeCompare(a.until))[0];
  const people = await entitiesOf([now.id, before?.id].filter(Boolean));
  const name = labelOf(people[now.id]);
  return name ? { name, since: now.since, before: labelOf(people[before?.id]) ?? null, url: `https://www.wikidata.org/wiki/${entity.id}#${CEO}` } : null;
}

// Its share: by its ISIN, which names one share in the world, or else by its symbol on an American market
const AMERICAN = new Set([NASDAQ, NYSE]);
async function symbolOf(entity) {
  for (const isin of claims(entity, ISIN).map(valueOf)) {
    const { quotes = [] } = await getJson(`https://query1.finance.yahoo.com/v1/finance/search?q=${isin}&quotesCount=3&newsCount=0`);
    const share = quotes.find((q) => q.quoteType === 'EQUITY');
    if (share) return share.symbol;
  }
  const listing = claims(entity, STOCK_EXCHANGE).find((c) => AMERICAN.has(valueOf(c).id) && !c.qualifiers?.[END] && c.qualifiers?.[SYMBOL]);
  return listing?.qualifiers[SYMBOL][0].datavalue?.value ?? null;
}

const safe = (s) => s.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
const plain = (s) => s.replaceAll(/[’‘]/g, "'");
// The words that a list of titles writes in lower case: they are no names
export const lowerWords = (texts) => new Set(texts.flatMap((t) => t.match(/(?<![\p{L}\p{N}])\p{Ll}[\p{L}\p{N}]*/gu) ?? []));
// One of these words or phrases, each written as a regular expression
export const oneOf = (words) => new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:${words.join('|')})(?![\p{L}\p{N}_])`, 'iu');
const LEAVES = '(?:steps? down|stepping down|resigns?|resigned|to leave|leaves|departs|retires|to retire|ousted|fired)';
// A guess is not a change
const GUESS = oneOf([
  'predicts?', 'predictions?', 'could', 'would', 'might', 'should', 'if', 'rumou?rs?', 'odds', 'bets?', 'calls? for',
  'urged?',
]);
// What a company buys that is not another company
const NOT_COMPANY = oneOf([
  'stocks?', 'shares?', 'stakes?', 'data', 'propert(?:y|ies)', 'offices?', 'buildings?', 'warehouse', 'land',
  'acres', 'hectares', 'EACs', 'certificates', 'site', 'campus', 'generators?', 'turbines?', 'capacity', 'compute',
  'hq', 'headquarters', 'debt', 'bonds?', 'ads?', 'tokens?', 'chips', 'emails?', 'more of',
  '(?:power|energy|electricity) from', 'tons?', 'tonnes?', 'carbon', 'cdr', 'gpus?', 'units?', 'credits?', 'rsus?',
  'talks',
]);

// The titles that tell each kind of event. The company must be the one that acts: "TXP acquires Microsoft partner" is
// about TXP, and "Google DeepMind CEO steps down" is not about the CEO of Google
function patterns(names, ceo) {
  const company = `(?:${names.map(safe).join('|')})`;
  const start = String.raw`^(?:[^:]{1,30}: )?(?:\p{Lu}\p{L}+'s )?${company}`;
  return {
    ceo: [
      new RegExp(String.raw`(?<!\p{L})${company}(?:'s)? (?:CEO|chief executive)(?: \p{Lu}[\p{L}'-]+){0,3} ${LEAVES}`, 'iu'),
      new RegExp(String.raw`${start} (?:names|appoints|taps|picks|hires|promotes|announces|reinstates|rehires|brings back)(?: [\p{L}'.-]+){0,6}? (?:as )?(?:its |the )?(?:new |next |interim )?(?:CEO|chief executive)(?!\p{L})`, 'iu'),
      ...(ceo ? [new RegExp(String.raw`(?<!\p{L})${safe(ceo)} ${LEAVES}(?! from (?:the )?(?:board|stage))`, 'iu')] : []),
    ],
    acquisition: [new RegExp(`${start}(?: (?:officially|reportedly))? (?:acquires|buys|snaps up|to acquire|to buy|agrees to (?:acquire|buy)|completes (?:its )?(?:acquisition|purchase) of|acquired by|bought by) (?!into )(.+)`, 'iu')],
    listing: [new RegExp(String.raw`${start}(?=[ ']).{0,70}(?<![\p{L}-])(?:IPO|initial public offering|goes public|go public|stock market debut|Nasdaq debut|NYSE debut)(?!\p{L})`, 'iu')],
  };
}

// One event is told by many sites: they are the same when they share a name (Odessia, Howie), even months later: a purchase is
// announced, then completed. A name is a word that no title writes in lower case
const GENERIC = ['startup', 'startups', 'company', 'firm', 'maker', 'team', 'agent', 'assistant', 'app', 'platform', 'tool', 'deal', 'founder', 'million', 'billion'];
const namesIn = (title, common) => (title.match(/\p{Lu}[\p{L}\p{N}]{2,}/gu) ?? []).filter((w) => !common.has(w.toLowerCase()));
function group(list, ignored) {
  const common = new Set([...GENERIC, ...ignored, ...lowerWords(list.map((e) => e.title))]);
  const sites = new Map();
  for (const e of list) for (const w of new Set(namesIn(e.about, common))) sites.set(w, (sites.get(w) ?? new Set()).add(e.site));
  const events = [];
  for (const e of [...list].sort((a, b) => a.date.localeCompare(b.date))) {
    const word = namesIn(e.about, common).sort((a, b) => sites.get(b).size - sites.get(a).size)[0];
    // One site is enough: the title says that the company buys it, and what it buys is a company
    if (!word) continue;
    // A title of the next two days with another name most often speaks of the same event in other words
    const isKnown = events.some((o) => {
      const days = (Date.parse(e.date) - Date.parse(o.date)) / DAY;
      return o.word === word || days < 3;
    });
    if (!isKnown) events.push({ ...e, word });
  }
  return events;
}

// Google News refuses many searches at once (429): they are asked one after the other, and once more after a pause
let searches = Promise.resolve();
async function askTwice(url, rss) {
  try {
    return await rss(url);
  } catch {
    await wait(5000);
    return rss(url);
  }
}
export async function search(words, rss, days = NEWS_DAYS) {
  const query = new URLSearchParams({ q: `(${words}) when:${days}d`, hl: 'en-US', gl: 'US', ceid: 'US:en' });
  const answer = searches.then(() => askTwice(`https://news.google.com/rss/search?${query}`, rss));
  searches = answer.catch(() => {}).then(() => wait(300));
  const items = await answer;
  return items.filter((i) => i.url.startsWith('https://') && i.date <= new Date() && Date.now() - i.date < days * DAY).map((i) => {
    // Google News ends each title with the name of its site
    const cut = i.title.lastIndexOf(' - ');
    const title = plain(cut > 0 ? i.title.slice(0, cut) : i.title);
    return { title, site: cut > 0 ? i.title.slice(cut + 3) : '', url: i.url, date: i.date.toISOString().slice(0, 10) };
  });
}

// The words that follow "CEO" in a title and are no name
const NOT_NAME = new RegExp(`^(?:${[
  'says?', 'said', 'warns?', 'sees?', 'tells?', 'calls?', 'expects?', 'predicts?', 'on', 'to', 'is', 'was', 'has',
  'and', 'the', 'of', 'in', 'for', 'at', 'with', 'as', 'why', 'how', 'pay', 'succession', 'steps?', 'resigns?',
  'joins?', 'talks?', 'wants?', 'believes?', 'defends?', 'reveals?', 'urges?', 'backs?', 'pushes', 'rejects?',
  'explains?', 'discusses', 'interview', 'compensation', 'sells?', 'buys?', 'named', 'new', 'visits?', 'meets?',
].join('|')})$`, 'i');
// Wikidata can be years late for a company that few people follow: when the press of these months gives the title of CEO
// to somebody else, that person is shown, without a date. A change that Wikidata dates of these months is kept
async function checkCeo(ceo, names, rss) {
  if (ceo?.since && Date.now() - Date.parse(ceo.since) < NEWS_DAYS * DAY) return ceo;
  const list = await search(names.map((n) => `"${n} CEO"`).join(' OR '), rss).catch(() => []);
  const person = new RegExp(String.raw`(?<!\p{L})(?:${names.map(safe).join('|')})(?:'s)? (?:CEO|chief executive),? (\p{Lu}[\p{L}'-]+ \p{Lu}[\p{L}'-]+)`, 'u');
  // The press still names the one of Wikidata: nothing to correct
  const lastName = ceo?.name.split(' ').at(-1);
  if (lastName && list.some((e) => e.title.includes(lastName))) return ceo;
  // Some titles write every word with a capital: in "ASML CEO Says AI Demand", Says AI is nobody
  const common = lowerWords(list.map((e) => e.title));
  const isName = (words) => words.split(' ').every((w) => !common.has(w.toLowerCase()) && !NOT_NAME.test(w) && w !== w.toUpperCase());
  const sites = new Map();
  for (const e of list) {
    const name = person.exec(e.title)?.[1];
    if (name && isName(name)) sites.set(name, (sites.get(name) ?? new Set()).add(e.site));
  }
  const [name, seen] = [...sites].sort((a, b) => b[1].size - a[1].size)[0] ?? [];
  if (!name || (ceo && name.split(' ').some((w) => ceo.name.includes(w)))) return ceo;
  // Three sites must name this person with the company
  const also = seen.size < 3 ? await search(`"${name}" "${names[0]}"`, rss).catch(() => []) : [];
  if (new Set([...seen, ...also.map((e) => e.site)]).size < 3) return ceo;
  return { name, since: null, before: null, url: list.find((e) => e.title.includes(name)).url, press: true };
}

// The news of the company, the newest first: at most 3 of each kind, and 5 acquisitions
async function eventsOf({ names, tool, ceo, listed }, rss) {
  const match = patterns(names, ceo);
  const of = (kind, list) => list.flatMap((e) => {
    const m = match[kind].map((p) => p.exec(e.title)).find(Boolean);
    return m ? [{ ...e, kind, about: m[1] ?? e.title }] : [];
  });
  const show = ({ kind, title, site, url, date }) => ({ kind, title, site, url, date });
  const newest = (list, most = 3) => list.sort((a, b) => b.date.localeCompare(a.date)).slice(0, most).map(show);
  const who = `intitle:"${names[0]}"`;
  const ignored = [...names, ...tool.split(' ')].map((n) => n.toLowerCase());
  const [ceoNews, bought, listing, person] = await Promise.all([
    search(`${who} (CEO OR "chief executive") ("steps down" OR resigns OR ousted OR appoints OR names)`, rss),
    // One search for each name: Google News answers badly to a long list of words
    Promise.all(names.map((n) => search(['acquires', 'buys', 'to acquire', 'to buy'].map((verb) => `"${n} ${verb}"`).join(' OR '), rss, ACQUISITION_DAYS))).then((lists) => lists.flat()),
    // A company on the stock market for more than a year has no listing to come
    listed && Date.now() - Date.parse(listed) > YEAR ? [] : search(`${who} IPO`, rss),
    ceo ? search(`intitle:"${ceo}"`, rss) : [],
  ]);
  // A change of CEO is told by many sites on the same day: the first one is enough
  const changes = of('ceo', [...ceoNews, ...person]).filter((e) => !GUESS.test(e.title) && !e.title.endsWith('?')).filter((e, _, all) => all.some((o) => o.site !== e.site && Math.abs(Date.parse(o.date) - Date.parse(e.date)) <= 3 * DAY));
  const first = changes.sort((a, b) => a.date.localeCompare(b.date)).filter((e, i, all) => !i || Date.parse(e.date) - Date.parse(all[i - 1].date) > 14 * DAY);
  const acquisitions = of('acquisition', bought).filter((e) => !NOT_COMPANY.test(e.about) && !e.title.endsWith('?'));
  const listings = of('listing', listing).filter((e) => !e.title.endsWith('?'));
  const about = person.filter((e) => e.title.includes(ceo) && names.some((n) => e.title.includes(n)) && !changes.some((c) => c.url === e.url)).map((e) => ({ ...e, kind: 'about' }));
  return [...newest(first), ...newest(group(acquisitions, ignored), 5), ...newest(listings), ...newest(about)];
}

async function entityOf(given, toolName) {
  if (given?.wikidata) return (await entitiesOf([given.wikidata]))[given.wikidata];
  if (!given?.name) return findCompany(toolName);
  // "Mistral" is a wind for Wikidata, and its company "Mistral AI"
  return await findCompany(given.name) ?? findCompany(`${given.name} AI`);
}

// Everything about the company of a tool; null when it has none. given: the company of tools.json, or else
// the tool is taken for a company when Wikidata knows one with its name
export async function companyOf(tool, rss) {
  const given = tool.company;
  const entity = await entityOf(given, tool.name);
  if (!entity) return null;
  const name = given?.name ?? labelOf(entity) ?? tool.name;
  const names = given?.news ?? [...new Set([labelOf(entity) === `${name} AI` ? `${name} AI` : shortName(name), shortName(name)])];
  const ceo = await checkCeo(await ceoOf(entity), names, rss);
  const symbol = given?.stock ?? await symbolOf(entity);
  const stock = symbol ? await priceOf(symbol).catch(() => null) : null;
  // Google News refuses many searches at once (429): the price and the CEO are shown without the news, which is tried again
  const events = await eventsOf({ names, tool: tool.name, ceo: ceo?.name, listed: stock?.listed }, rss).catch(() => null);
  return { name, ceo, symbol, stock, events };
}
