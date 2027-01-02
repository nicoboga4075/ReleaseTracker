// What is public about the company behind a tool: its CEO (Wikidata), the price of its share (Yahoo Finance),
// and the news of a change of CEO, an acquisition, a hack, a leak or a listing on the stock market (Google News).
// No account and no key. Shared by build.mjs and app.mjs, which reads the prices again while the page is open.
import { incidentsOf, isHarmless } from './incident-lib.mjs';

const DAY = 864e5;
const YEAR = 365 * DAY;
// Wikidata gives a number to each kind of fact (P) and to each thing (Q): https://www.wikidata.org/wiki/Property:P169
const CEO = 'P169';
const STOCK_EXCHANGE = 'P414';
// The number that names one share in the world
const ISIN = 'P946';
const SYMBOL = 'P249';
// The number of nine digits of Dun & Bradstreet, that Wikidata knows for few companies
const DUNS = 'P2771';
const SIREN = 'P1616';
const COUNTRY = 'P17';
const FRANCE = 'Q142';
const START = 'P580';
const END = 'P582';
const KIND = 'P31';
const WEBSITE = 'P856';
const CRYPTOCURRENCY = 'Q13479982';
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

// The closes of a share in the last year, [day, price], the days being those of its market. The price of a session under way is no close
export async function closesOf(symbol) {
  const { chart } = await getJson(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1y&interval=1d`);
  const { meta, timestamp = [], indicators } = chart.result[0];
  const dayOf = (seconds) => new Date((seconds + meta.gmtoffset) * 1000).toISOString().slice(0, 10);
  const session = meta.currentTradingPeriod?.regular;
  const open = session && Date.now() / 1000 < session.end ? dayOf(session.start) : '';
  const closes = timestamp.map((t, i) => [dayOf(t), indicators.quote[0].close?.[i]]).filter(([day, price]) => day !== open && Number.isFinite(price));
  return { currency: meta.currency, closes };
}
// The share around a hack or a leak: the last close before its day, then the one of the next session, as it can be known after the close.
// Until then the close of the same day, or none when the market has not opened since
export function shareAround(date, { currency, closes }) {
  const before = closes.findLast(([day]) => day < date);
  if (!before) return undefined;
  const [same, next] = closes.filter(([day]) => day >= date);
  const after = (same?.[0] === date && next) || same;
  return { currency, before, after: after ?? null };
}

// The eight most valuable cryptocurrencies, without those that only follow the dollar or another coin
export async function topCoins() {
  const { finance } = await getJson('https://query1.finance.yahoo.com/v1/finance/screener/predefined/saved?scrIds=all_cryptocurrencies_us&count=40');
  const nameOf = (q) => (q.shortName ?? q.symbol).replace(/ USD$/, '');
  const isCopy = (q) => /usd|dollar|staked|wrapped|bridged|restaked/i.test(nameOf(q)) || Math.abs(q.regularMarketPrice - 1) < 0.01;
  return finance.result[0].quotes.filter((q) => !isCopy(q)).slice(0, 8).map((q) => ({ name: nameOf(q), symbol: q.symbol }));
}
// The prices of several cryptocurrencies; the last one known when a price cannot be read
export const coinsOf = (coins) => Promise.all(coins.map(async (coin) => ({ ...coin, stock: await priceOf(coin.symbol).catch(() => coin.stock ?? null) })));

// Wikidata refuses many questions at once (429): they are asked one after the other, and again after a pause
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
async function askWikidata(params, tries = 3) {
  try {
    const answer = await getJson(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ format: 'json', ...params })}`);
    // It can also refuse in an answer that looks fine: read as such, a known company would be unknown
    if (answer.error) throw Object.assign(new Error(`www.wikidata.org: ${answer.error.info ?? answer.error.code}`), { status: ['ratelimited', 'maxlag'].includes(answer.error.code) ? 429 : 400 });
    return answer;
  } catch (error) {
    if (error.status !== 429 || tries < 2) throw error;
    await wait(Math.min(error.after || 5, 30) * 1000);
    return askWikidata(params, tries - 1);
  }
}
let queue = Promise.resolve();
// The same question (the company of a tool, then its country) is asked once; a failure is asked again
const answers = new Map();
function wikidata(params) {
  const question = JSON.stringify(params);
  if (answers.has(question)) return answers.get(question);
  const answer = queue.then(() => askWikidata(params));
  queue = answer.catch(() => { answers.delete(question); });
  if (answers.size >= 100) answers.clear();
  answers.set(question, answer);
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
const isCoin = (entity) => claims(entity, KIND).some((c) => valueOf(c).id === CRYPTOCURRENCY);
const isCompany = (entity) => [CEO, STOCK_EXCHANGE, ISIN].some((p) => claims(entity, p).length);

// The name of a company as people say it: ASML for ASML Holding N.V.
const LEGAL = new Set(['holding', 'holdings', 'group', 'groupe', 'inc', 'corp', 'corporation', 'company', 'co', 'ltd', 'limited', 'plc', 'llc', 'pbc', 'nv', 'sa', 'se', 'ag', 'gmbh', 'spa', 'platforms']);
export function shortName(name) {
  const words = name.trim().split(' ');
  while (words.length > 1 && LEGAL.has(words.at(-1).replaceAll(/[.,]/g, '').toLowerCase())) words.pop();
  const short = words.join(' ').trim();
  return short.endsWith(',') ? short.slice(0, -1) : short;
}

// The company of Wikidata with this name, whatever its legal form, or else the cryptocurrency; null when there is none (a language, a product)
async function findCompany(name) {
  const { search = [] } = await wikidata({ action: 'wbsearchentities', search: name, language: 'en', limit: '7' });
  const same = search.filter((s) => [s.label, s.match?.text].some((found) => found && shortName(found).toLowerCase() === shortName(name).toLowerCase())).map((s) => s.id);
  if (!same.length) return null;
  const entities = await entitiesOf(same);
  return same.map((id) => entities[id]).find((entity) => isCompany(entity) || isCoin(entity)) ?? null;
}

// The sites of the company with this name, as Wikidata gives them: one for each country for some
export async function officialSites(name) {
  // Neo4j is known as a software, and not as a company
  const entity = await findCompany(name) ?? await findMaker(name);
  return entity && !isCoin(entity) ? claims(entity, WEBSITE).map(valueOf).filter((url) => url.startsWith('https://')) : [];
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

// A cryptocurrency has a price, and neither a CEO nor acquisitions
async function coinOf(name) {
  const { quotes = [] } = await getJson(`https://query1.finance.yahoo.com/v1/finance/search?${new URLSearchParams({ q: name, quotesCount: '10', newsCount: '0' })}`);
  const symbol = quotes.find((q) => q.quoteType === 'CRYPTOCURRENCY' && q.longname?.toLowerCase() === `${name} usd`.toLowerCase())?.symbol;
  return symbol ? { name, isCoin: true, ceo: null, symbol, stock: await priceOf(symbol).catch(() => null), events: [] } : null;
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
  'talks', 'tickets?', 'patents?',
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
    incident: incidentsOf(company),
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
const ENGLISH = { hl: 'en-US', gl: 'US', ceid: 'US:en' };
const FRENCH = { hl: 'fr', gl: 'FR', ceid: 'FR:fr' };
export async function search(words, rss, days = NEWS_DAYS, french = false) {
  const query = new URLSearchParams({ q: `(${words}) when:${days}d`, ...(french ? FRENCH : ENGLISH) });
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

// Another site tells it in the same days
const isConfirmed = (e, _, all) => all.some((o) => o.site !== e.site && Math.abs(Date.parse(o.date) - Date.parse(e.date)) <= 3 * DAY);
// The hacks and the leaks: the titles of a same story follow each other. The one shown holds the name that most sites give (Sift),
// and the story has the day of its first title
const HARM_WORDS = ['breach', 'hacked', 'hackers', 'cyberattack', '"data leak"', 'leaked'];
const MISTAKE_WORDS = ['unintentionally', 'mistakenly', '"user data"', 'apologizes', 'discloses'];
const FRENCH_HARM_WORDS = ['cyberattaque', 'piratage', 'piraté', '"fuite de données"', '"vol de données"'];
const HARM_TITLES = ['admits', 'attack', 'breach', 'code', 'confirms', 'cyber', 'cyberattack', 'data', 'discloses', 'hack', 'hacked', 'hackers', 'leak', 'model', 'models', 'new', 'says', 'security', 'stolen', 'tech', 'user', 'users'];
function stories(list, ignored) {
  const common = new Set([...GENERIC, ...HARM_TITLES, ...ignored, ...lowerWords(list.map((e) => e.title))]);
  const sites = new Map();
  for (const e of list) for (const w of new Set(namesIn(e.title, common))) sites.set(w, (sites.get(w) ?? new Set()).add(e.site));
  const best = (e) => namesIn(e.title, common).sort((a, b) => sites.get(b).size - sites.get(a).size)[0];
  const weight = (e) => sites.get(best(e))?.size ?? 0;
  const found = [];
  for (const e of [...list].sort((a, b) => a.date.localeCompare(b.date))) {
    const story = found.at(-1);
    if (story && Date.parse(e.date) - Date.parse(story.at(-1).date) <= 3 * DAY) story.push(e);
    else found.push([e]);
  }
  return found.map((story) => {
    const [shown] = [...story].sort((a, b) => weight(b) - weight(a) || a.title.length - b.title.length);
    return { ...shown, date: story[0].date, word: weight(shown) > 1 ? best(shown) : undefined };
  });
}

// The news of the company, the newest first: at most 3 of each kind, and 5 acquisitions
async function eventsOf({ names, tool, ceo, listed, isFrench }, rss) {
  const match = patterns(names, ceo);
  const of = (kind, list) => list.flatMap((e) => {
    const m = match[kind].map((p) => p.exec(e.title)).find(Boolean);
    return m ? [{ ...e, kind, about: m[1] ?? e.title }] : [];
  });
  const show = ({ kind, title, site, url, date }) => ({ kind, title, site, url, date });
  const newest = (list, most = 3) => list.sort((a, b) => b.date.localeCompare(a.date)).slice(0, most).map(show);
  const who = `intitle:"${names[0]}"`;
  const ignored = [...names, ...tool.split(' ')].map((n) => n.toLowerCase());
  const [ceoNews, bought, listing, person, harm, harmInFrench] = await Promise.all([
    search(`${who} (CEO OR "chief executive") ("steps down" OR resigns OR ousted OR appoints OR names)`, rss),
    // One search for each name: Google News answers badly to a long list of words
    Promise.all(names.map((n) => search(['acquires', 'buys', 'to acquire', 'to buy'].map((verb) => `"${n} ${verb}"`).join(' OR '), rss, ACQUISITION_DAYS))).then((lists) => lists.flat()),
    // A company on the stock market for more than a year has no listing to come
    listed && Date.now() - Date.parse(listed) > YEAR ? [] : search(`${who} IPO`, rss),
    ceo ? search(`intitle:"${ceo}"`, rss) : [],
    // Two searches, as Google News answers badly to a long list of words
    Promise.all([HARM_WORDS, MISTAKE_WORDS].map((words) => search(`${who} (${words.join(' OR ')})`, rss))).then((lists) => [...new Map(lists.flat().map((e) => [e.url, e])).values()]),
    // The French press tells more of the French companies
    isFrench ? search(`${who} (${FRENCH_HARM_WORDS.join(' OR ')})`, rss, NEWS_DAYS, true) : [],
  ]);
  // A change of CEO is told by many sites on the same day: the first one is enough
  const changes = of('ceo', [...ceoNews, ...person]).filter((e) => !GUESS.test(e.title) && !e.title.endsWith('?')).filter(isConfirmed);
  const first = changes.sort((a, b) => a.date.localeCompare(b.date)).filter((e, i, all) => !i || Date.parse(e.date) - Date.parse(all[i - 1].date) > 14 * DAY);
  const acquisitions = of('acquisition', bought).filter((e) => !NOT_COMPANY.test(e.about) && !e.title.endsWith('?'));
  const listings = of('listing', listing).filter((e) => !e.title.endsWith('?'));
  const about = person.filter((e) => e.title.includes(ceo) && names.some((n) => e.title.includes(n)) && !changes.some((c) => c.url === e.url)).map((e) => ({ ...e, kind: 'about' }));
  const incidents = stories([...of('incident', harm).filter(isConfirmed), ...of('incident', harmInFrench)].filter((e) => !GUESS.test(e.title) && !isHarmless(e.title) && !e.title.endsWith('?')), ignored);
  // The first titles of a story are often written otherwise: those of the 3 days before with its name (Sift) give its first day, when
  // two sites have them: one alone can be dated too early
  const isOurs = (title) => [...names, tool].some((n) => title.includes(n));
  const dated = await Promise.all(incidents.slice(-3).map(async (e) => {
    const list = e.word ? await search(`"${names[0]}" ${e.word}`, rss) : [];
    const before = list.filter((o) => o.title.includes(e.word) && isOurs(o.title) && o.date < e.date && Date.parse(e.date) - Date.parse(o.date) <= 3 * DAY).sort((a, b) => a.date.localeCompare(b.date));
    const second = before.find((o) => o.site !== before[0].site);
    return { ...e, date: second?.date ?? e.date };
  }));
  return [...newest(first), ...newest(dated), ...newest(group(acquisitions, ignored), 5), ...newest(listings), ...newest(about)];
}

async function entityOf(given, toolName) {
  if (given?.wikidata) return (await entitiesOf([given.wikidata]))[given.wikidata];
  if (!given?.name) return findCompany(toolName);
  // "Mistral" is a wind for Wikidata, and its company "Mistral AI"
  return await findCompany(given.name) ?? findCompany(`${given.name} AI`);
}

// The register of French companies, for one that Wikidata does not know (Soft Concept, Galadrim). Many small ones share a name:
// only one with ten employees or more counts (or of a large group, whose head has few), and in computing unless it is sure to be this one
const COMPUTING = /^(?:58\.2|62\.|63\.)/;
const STAFF = { 11: '10 to 19', 12: '20 to 49', 21: '50 to 99', 22: '100 to 199', 31: '200 to 249', 32: '250 to 499', 41: '500 to 999', 42: '1,000 to 1,999', 51: '2,000 to 4,999', 52: '5,000 to 9,999', 53: '10,000 or more' };
const capital = (words) => words.toLowerCase().replace(/(?<!\p{L})\p{L}/gu, (c) => c.toUpperCase());
async function registered(name, isSure) {
  const { results = [] } = await getJson(`https://recherche-entreprises.api.gouv.fr/search?${new URLSearchParams({ q: name, per_page: '25', etat_administratif: 'A' })}`);
  const simple = (words) => shortName(words ?? '').toLowerCase();
  const same = results.filter((r) => simple(r.nom_raison_sociale) === simple(name) && (STAFF[r.tranche_effectif_salarie] || r.categorie_entreprise === 'GE') && (isSure || COMPUTING.test(r.activite_principale ?? '')));
  // Alstom, and not Alstom Holdings
  const exact = same.filter((r) => r.nom_raison_sociale.toLowerCase() === name.toLowerCase());
  if (exact.length === 1) return exact[0];
  return same.length === 1 ? same[0] : null;
}
// Its CEO: its president, or its managing director when its president is another company (Tervan for Soft Concept)
function headOf({ dirigeants = [] }, url) {
  const isPublic = (d) => d.nom && d.prenoms && !d.nom.startsWith('[');
  const people = dirigeants.filter((d) => d.type_dirigeant === 'personne physique' && isPublic(d));
  // Many French companies are led by a president or a manager: they keep this title
  const roles = [[/^Président(?!.*conseil)/i, 'President'], [/^Directeur Général/i, 'CEO'], [/^Gérant/i, 'Manager']];
  const [head, title] = roles.map(([role, name]) => [people.find((d) => role.test(d.qualite ?? '')), name]).find(([d]) => d) ?? [];
  return head ? { title, name: capital(`${head.prenoms.split(' ')[0]} ${head.nom.replace(/ \([^()]*\)$/, '')}`), since: null, before: null, url } : null;
}
// What the register says of it, with its number for its pages on the other sites. Its accounts: a turnover of 0 is one that it keeps secret
// The company with this number: no doubt about its name, its size or its trade
async function bySiren(siren) {
  const { results = [] } = await getJson(`https://recherche-entreprises.api.gouv.fr/search?q=${siren}`);
  return results.find((r) => r.siren === siren) ?? null;
}
// Flaminem is the name of Flaminem Factory
export async function isNamedInRegister(siren, name) {
  const found = await bySiren(siren);
  const simple = (words) => words.toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '');
  return Boolean(found) && simple(found.nom_complet ?? found.nom_raison_sociale).startsWith(simple(name));
}
// A tool whose SIREN is given takes the company of this number, when it has another name (Ethnos, of Soft Concept)
export async function nameCompany(tool) {
  if (!tool.siren) return;
  // The register does not answer: the number is kept, and read at the next update
  const found = await bySiren(tool.siren).catch(() => undefined);
  if (found === null) throw new Error(`No company has the SIREN ${tool.siren} in the French register: check it and try again.`);
  const name = shortName(found?.nom_raison_sociale ?? '');
  if (name && !tool.company && name.toLowerCase() !== shortName(tool.name).toLowerCase()) tool.company = { name: capital(name) };
}
// Is this company of Wikidata the one of the register? Its number says so; the one that Wikidata gives to a large group can be of a branch (Capgemini)
function isSameCompany(entity, found) {
  const sirens = claims(entity, SIREN).map(valueOf);
  if (sirens.includes(found.siren)) return true;
  return isFrom(entity, FRANCE) && (!sirens.length || found.categorie_entreprise === 'GE');
}
// The names to propose while a name is typed: the companies and products of Wikidata that have a site, and the French companies
// of the register, each with what it needs to be found without a doubt
const PLACE = 'P625';
const BIRTH = 'P569';
// Business, company, public company, technology company, software company, software, free software, proprietary software, web application, programming language, chatbot
const MAKERS = ['Q4830453', 'Q783794', 'Q891723', 'Q18388277', 'Q1058914', 'Q7397', 'Q341', 'Q218616', 'Q189210', 'Q9143', 'Q870780'];
// The best known of the softwares and services with exactly this name
async function findMaker(name) {
  const { search = [] } = await wikidata({ action: 'wbsearchentities', search: name, language: 'en', limit: '7' });
  const same = search.filter((s) => s.label?.toLowerCase() === name.toLowerCase()).map((s) => s.id);
  const found = same.length ? Object.values(await entitiesOf(same)) : [];
  return found.find((entity) => claims(entity, KIND).some((c) => MAKERS.includes(valueOf(c).id)) && claims(entity, WEBSITE).length) ?? null;
}
// What only a software has in Wikidata: a version, a programming language, an operating system, a repository of its code, a developer, a platform
const OF_SOFTWARE = ['P348', 'P277', 'P306', 'P1324', 'P178', 'P400'];
const PYTHON_LIBRARY = 'Q29642901';
// Is there a software or a service with this name (Neo4j, Figma), and not only a company (Capgemini)?
// The Python library that a company gives its clients does not count
async function softwaresNamed(name) {
  // Postman is also a family name, a band and a film: the software comes far in the list
  const { search = [] } = await wikidata({ action: 'wbsearchentities', search: name, language: 'en', limit: '20' });
  const same = search.filter((s) => s.label?.toLowerCase() === name.toLowerCase()).map((s) => s.id);
  const found = same.length ? Object.values(await entitiesOf(same)) : [];
  return found.filter((entity) => !claims(entity, KIND).some((c) => valueOf(c).id === PYTHON_LIBRARY) && OF_SOFTWARE.some((p) => claims(entity, p).length));
}
export const isSoftware = async (name) => (await softwaresNamed(name)).length > 0;
// Where a company, or else a software, comes from: its country in two letters (US; its own, or the one of its developer), null when
// Wikidata does not say it, and the names of its founders, or of those who created the software (Guido van Rossum for Python)
const ORIGIN = 'P495';
const DEVELOPER = 'P178';
const ISO_CODE = 'P297';
const FOUNDER = 'P112';
const DESIGNER = 'P287';
const CREATOR = 'P170';
const HUMAN = 'Q5';
function countryIn(entity) {
  const now = [COUNTRY, ORIGIN].flatMap((p) => claims(entity, p).filter((c) => !c.qualifiers?.[END]));
  return (now.find((c) => c.rank === 'preferred') ?? now[0])?.mainsnak.datavalue.value.id;
}
const isHuman = (entity) => claims(entity, KIND).some((c) => valueOf(c).id === HUMAN);
// The names alone: everything that Wikidata knows about a founder is long to read
async function namesOf(ids) {
  if (!ids.length) return [];
  const { entities = {} } = await wikidata({ action: 'wbgetentities', ids: ids.slice(0, 50).join('|'), props: 'labels', languages: 'en|mul' });
  return ids.map((id) => labelOf(entities[id])).filter(Boolean);
}
// The letters of a country, read once: many companies share it
const codes = new Map();
async function codeOf(country) {
  if (!codes.has(country)) codes.set(country, claims((await entitiesOf([country]))[country], ISO_CODE).map(valueOf)[0] ?? null);
  return codes.get(country);
}
// Nonprofit organization, foundation, charity, 501(c)(3), mutual-benefit nonprofit corporation, association
const NONPROFIT = new Set(['Q163740', 'Q157031', 'Q708676', 'Q18325436', 'Q6944143', 'Q48204']);
// Business, enterprise, company, public company, technology company, software company, Delaware corporation
const BUSINESS = new Set(['Q4830453', 'Q6881511', 'Q783794', 'Q891723', 'Q18388277', 'Q1058914', 'Q88537331']);
const LEGAL_FORM = 'P1454';
// The Python Software Foundation, and not OpenAI, which is a business too
function isNonprofit(entity) {
  const kinds = [KIND, LEGAL_FORM].flatMap((p) => claims(entity, p)).map((c) => valueOf(c).id);
  return kinds.some((id) => NONPROFIT.has(id)) && !kinds.some((id) => BUSINESS.has(id));
}
// When a company was founded (1967-10-01, 1967-10 or 1967), or null. Wikidata gives two days for Alphabet: what they share is kept, here the year
const INCEPTION = 'P571';
function foundedOn(entity) {
  const all = claims(entity, INCEPTION);
  const best = all.filter((c) => c.rank === 'preferred');
  // The precision is 9 for a year, 10 for a month and 11 for a day; a decade says too little
  const dates = (best.length ? best : all).map(valueOf).filter((v) => v.precision >= 9 && v.time.startsWith('+')).map((v) => v.time.slice(1, 11).split('-').slice(0, v.precision - 8));
  if (!dates.length) return null;
  const end = dates[0].findIndex((part, i) => dates.some((d) => d[i] !== part));
  return dates[0].slice(0, end < 0 ? undefined : end).join('-') || null;
}
// The countries of which these people are citizens today, by their names: { 'Ilya Sutskever': ['CA', 'IL'] }. Wikidata does not know them all
const CITIZENSHIP = 'P27';
// The Soviet Union, Yugoslavia, East Germany, Czechoslovakia, Serbia and Montenegro
const FORMER = new Set(['SU', 'YU', 'DD', 'CS']);
async function nationalitiesOf(ids) {
  if (!ids.length) return {};
  const people = await entitiesOf(ids.slice(0, 50));
  const countries = (id) => claims(people[id], CITIZENSHIP).filter((c) => !c.qualifiers?.[END]).map((c) => valueOf(c).id);
  // All the new countries in one question
  const unknown = [...new Set(ids.flatMap(countries))].filter((id) => !codes.has(id));
  const found = unknown.length ? await entitiesOf(unknown) : {};
  for (const id of unknown) codes.set(id, claims(found[id], ISO_CODE).map(valueOf)[0] ?? null);
  const all = ids.map((id) => [labelOf(people[id]), [...new Set(countries(id).map((c) => codes.get(c)))].filter((code) => code && !FORMER.has(code))]);
  return Object.fromEntries(all.filter(([name, its]) => name && its.length));
}
// The founder who is its president today, when Wikidata says so (Daniela Amodei, of Anthropic), or null
const CHAIR = 'P488';
function presidentOf(entity, founders) {
  return claims(entity, CHAIR).filter((c) => !c.qualifiers?.[END]).map((c) => valueOf(c).id).find((id) => founders.includes(id)) ?? null;
}
export async function originOf(given, name) {
  const company = await entityOf(given, name);
  const entity = company ?? (await softwaresNamed(name))[0];
  const idsOf = (property) => [...new Set(claims(entity, property).map((c) => valueOf(c).id))];
  let country = countryIn(entity);
  let founders = [FOUNDER, DESIGNER, CREATOR].map(idsOf).find((ids) => ids.length) ?? [];
  const developers = idsOf(DEVELOPER).slice(0, 15);
  if (developers.length && !(country && founders.length)) {
    const known = await entitiesOf(developers);
    country ??= developers.map((id) => countryIn(known[id])).find(Boolean);
    if (!founders.length) founders = developers.filter((id) => isHuman(known[id]));
  }
  const president = presidentOf(company, founders);
  return { code: country ? await codeOf(country) : null, president: president && ((await namesOf([president]))[0] ?? null), founders: await namesOf(founders), nationalities: await nationalitiesOf(founders), isCreated: !company, isNonprofit: isNonprofit(company), founded: foundedOn(company) };
}
// Asked at once and only once, so as not to hold the typing back. After a refusal (429), nothing is asked before the time it gives
let quietUntil = 0;
async function askOnce(params) {
  if (Date.now() < quietUntil) throw new Error('Wikidata asks to wait');
  try {
    return await getJson(`https://www.wikidata.org/w/api.php?${new URLSearchParams({ format: 'json', ...params })}`);
  } catch (error) {
    if (error.status === 429) quietUntil = Date.now() + (error.after || 5) * 1000;
    throw error;
  }
}
async function namedInWikidata(words) {
  // The first search knows the beginning of a word (mistr); the second one, the names of other kinds (Azure, a platform)
  const start = words.replace(/[^\p{L}\p{N}. ]/gu, ' ').trim();
  const kinds = MAKERS.map((kind) => `${KIND}=${kind}`).join('|');
  const [makers, others] = await Promise.all([
    askOnce({ action: 'query', list: 'search', srsearch: `${start}* haswbstatement:${kinds}`, srlimit: '10' }),
    askOnce({ action: 'wbsearchentities', search: words, language: 'en', limit: '10' }),
  ]);
  const ids = [...new Set([...(makers.query?.search ?? []).map((s) => s.title), ...(others.search ?? []).map((s) => s.id)])];
  if (!ids.length) return [];
  const { entities = {} } = await askOnce({ action: 'wbgetentities', ids: ids.join('|'), props: 'claims|labels|descriptions|sitelinks', languages: 'en|mul' });
  const found = ids.flatMap((id) => {
    const entity = entities[id];
    const label = labelOf(entity);
    // An address with a "?" is not a home page: books.google.com/books?id=... is the page of one book on the site of Google
    const site = claims(entity, WEBSITE).slice(0, 1).map((c) => valueOf(c).replace(/^http:/, 'https:')).find((url) => URL.canParse(url) && !new URL(url).search);
    const isMaker = isCompany(entity) || claims(entity, KIND).some((c) => MAKERS.includes(valueOf(c).id));
    // A town, a person, an episode, or another name that does not have these letters
    if (!site || !label || label.length > 40 || !` ${label.toLowerCase()}`.includes(` ${words}`)) return [];
    if (!isMaker && (claims(entity, PLACE).length || claims(entity, BIRTH).length)) return [];
    // The pages of Wikipedia about it tell how well known it is: Azure before Azure Power
    const fame = Math.min(Object.keys(entity.sitelinks ?? {}).length, 40) / 20;
    return [{ name: shortName(label), note: entity.descriptions?.en?.value ?? '', site: new URL(site).origin, rank: 2 * isMaker + isCompany(entity) + 2 * label.toLowerCase().startsWith(words) + 4 * (label.toLowerCase() === words) + fame, french: isFrom(entity, FRANCE) }];
  }).sort((a, b) => b.rank - a.rank);
  // Figma, its product and its company: one line
  return found.filter((a, i) => found.findIndex((b) => b.name.toLowerCase() === a.name.toLowerCase()) === i);
}
async function namedInRegister(words) {
  const { results = [] } = await getJson(`https://recherche-entreprises.api.gouv.fr/search?${new URLSearchParams({ q: words, per_page: '25', etat_administratif: 'A' })}`);
  const word = words.toLowerCase();
  const named = results.filter((r) => r.nom_raison_sociale?.toLowerCase().startsWith(word));
  const large = named.filter((r) => STAFF[r.tranche_effectif_salarie] || r.categorie_entreprise === 'GE');
  // The small ones (Legal2Digital) only when there is no other, for a word long enough
  const small = word.length > 4 ? named.slice(0, 3) : [];
  return (large.length ? large : small).map((r) => {
    const { name, city, staff, siren } = registerOf(r);
    return { name: capital(shortName(name)), note: ['French company', city, staff && `${staff} employees`].filter(Boolean).join(', '), siren, french: true };
  });
}
export async function namesLike(words) {
  // One of the two can be silent: the other one still answers, and the list is not whole
  let isWhole = true;
  const [known, french] = await Promise.all([namedInWikidata(words), namedInRegister(words)].map((list) => list.catch(() => {
    isWhole = false;
    return [];
  })));
  const isSame = (a, b) => a.name.toLowerCase() === b.name.toLowerCase();
  // Alstom is in both: one line, with its site and its number
  await Promise.all(known.filter((n) => n.french).slice(0, 3).map(async (k) => {
    const same = french.filter((f) => isSame(f, k));
    k.siren = same.length === 1 ? same[0].siren : (await registered(k.name, true).catch(() => null))?.siren;
  }));
  const others = french.filter((f) => !known.some((k) => k.siren === f.siren || isSame(k, f))).slice(0, 3);
  const names = [...known.slice(0, 7 - others.length), ...others].map(({ name, note, site, siren }) => ({ name, note, site, siren }));
  return { names, isWhole };
}
const isFrom = (entity, country) => claims(entity, COUNTRY).some((c) => valueOf(c).id === country);
function registerOf(found) {
  const { siren, siege, dirigeants, finances } = found;
  const parent = (dirigeants ?? []).find((d) => d.type_dirigeant === 'personne morale' && /^Président/i.test(d.qualite ?? ''))?.denomination;
  const [year, accounts] = Object.entries(finances ?? {}).sort(([a], [b]) => b.localeCompare(a))[0] ?? [];
  return {
    isAssociation: found.complements?.est_association || undefined,
    siren, siret: siege?.siret, name: found.nom_raison_sociale, since: found.date_creation?.slice(0, 4), city: capital(siege?.libelle_commune ?? ''),
    staff: STAFF[found.tranche_effectif_salarie], parent: parent && capital(parent),
    accounts: year && { year, turnover: accounts.ca || null, result: accounts.resultat_net || null },
  };
}
const pageOf = (siren) => `https://annuaire-entreprises.data.gouv.fr/entreprise/${siren}`;
// What proves that a site is the one of a French company: its number, or the postcode of its head office; null when it is not in the register
export async function frenchProofs(name, siren) {
  const found = siren ? await bySiren(siren) : await registered(name);
  return found && { siren: found.siren, postcode: found.siege?.code_postal };
}
async function frenchCompany(tool, rss, numbered) {
  const given = tool.company?.name;
  const found = numbered ?? await registered(given ?? tool.name, Boolean(given));
  if (!found) return null;
  const name = given ?? tool.name;
  const ceo = headOf(found, pageOf(found.siren));
  const events = await eventsOf({ names: tool.company?.news ?? [name], tool: tool.name, ceo: ceo?.name, isFrench: true }, rss).catch(() => null);
  return { name, ceo, stock: null, register: registerOf(found), events };
}

// Everything about the company of a tool; null when it has none. given: the company of tools.json, or else
// the tool is taken for a company when Wikidata knows one with its name
export async function companyOf(tool, rss) {
  const given = tool.company;
  if (given?.coins) return { name: given.name, coins: await coinsOf(given.coins), events: [] };
  const numbered = tool.siren ? await bySiren(tool.siren) : null;
  const entity = await entityOf(given, tool.name);
  if (!entity || (numbered && !isSameCompany(entity, numbered))) return frenchCompany(tool, rss, numbered);
  const name = given?.name ?? labelOf(entity) ?? tool.name;
  if (isCoin(entity)) return coinOf(name);
  const names = given?.news ?? [...new Set([labelOf(entity) === `${name} AI` ? `${name} AI` : shortName(name), shortName(name)])];
  // A French company that Wikidata knows (Galadrim) is in the register too, which gives its CEO when nobody else does (Alstom)
  const isFromFrance = isFrom(entity, FRANCE) || claims(entity, SIREN).length > 0;
  const found = numbered ?? (isFromFrance ? await registered(shortName(name), true).catch(() => null) : null);
  const ceo = await checkCeo(await ceoOf(entity), names, rss) ?? (found && headOf(found, pageOf(found.siren)));
  const symbol = given?.stock ?? await symbolOf(entity);
  const stock = symbol ? await priceOf(symbol).catch(() => null) : null;
  // Google News refuses many searches at once (429): the price and the CEO are shown without the news, which is tried again
  const events = await eventsOf({ names, tool: tool.name, ceo: ceo?.name, listed: stock?.listed, isFrench: isFromFrance }, rss).catch(() => null);
  // The accounts of a listed company are those of its head only
  const register = found ? { ...registerOf(found), ...(symbol && { accounts: undefined }) } : undefined;
  const [duns] = claims(entity, DUNS).map(valueOf);
  return { name, ceo, symbol, stock, register, duns, events };
}
