// Finds the agents and assistants of a tool by the sentences that present them, in English and French:
// "Claude Duet, our proactive agent", "Ary, l'assistant IA de Finary", "an assistant named Ary".
// No list of names: what is kept depends only on the sentence and on the words around it.
const WORD = String.raw`\p{Lu}[\p{L}\p{N}]*`;
const NAME = String.raw`(?<![\p{L}\p{N}])(${WORD}(?: ${WORD}){0,2})`;
const THE = "(?:(?:an?|the|our|its|your|une?|le|son|notre|votre) |l')";
// Up to four words describe it: "our proactive work agent"; "the agent" alone speaks of one already named
const KIND = String.raw`(?:(?!${THE})[\p{L}\p{N}-]+ ){0,4}(?:agent|assistant)(?![\p{L}\p{N}-])`;
const SENTENCES = [
  new RegExp(`${NAME}(?: ?[,:] | is | est )(?!(?:the |l')(?:agent|assistant) (?!IA|AI|de |d'|of |from ))${THE}${KIND}`, 'gu'),
  new RegExp(`(?:agent|assistant)(?: IA| AI)? (?:named|called|dubbed|nommé|appelé|baptisé) ${NAME}`, 'gu'),
];
const PROPER = new RegExp(NAME, 'gu');
const OWNER = new RegExp(String.raw`^[^.;:!?]{0,40}?(?<![\p{L}])(?:de |d'|of |from |by |par )(${WORD})`, 'u');
const PRESS_DAYS = 183;

const FRENCH = { agrave: 'à', acirc: 'â', ccedil: 'ç', eacute: 'é', egrave: 'è', ecirc: 'ê', euml: 'ë', icirc: 'î', iuml: 'ï', ocirc: 'ô', ugrave: 'ù', ucirc: 'û', rsquo: "'", lsquo: "'", laquo: '"', raquo: '"', Eacute: 'É', Agrave: 'À' };
const plain = (s) => s.replaceAll(/&(\w+);/g, (all, e) => FRENCH[e] ?? all).replaceAll(/[’‘]/g, "'").replaceAll(/\s+/g, ' ');

// The words that a text also writes without a capital: Meet, Instead, The are common words, Ary is not
const commonWords = (text) => new Set(text.match(/(?<![\p{L}\p{N}])\p{Ll}[\p{L}\p{N}]*/gu));
const startsSentence = (text, index) => /(?:^|[.!?:;"»] ?)$/.test(text.slice(0, index));

// Whose agent it is, for an article about several companies: the one named after it ("l'agent de Google"),
// or else the last one named before it in the sentence ("Telegram lance Dictator")
function belongsTo(tool, text, m, common) {
  const after = OWNER.exec(text.slice(m.index + m[0].length, m.index + m[0].length + 80))?.[1];
  if (after) return tool.startsWith(after);
  const before = text.slice(Math.max(0, m.index - 200), m.index).split(/[.!?] /).at(-1);
  const named = [...before.matchAll(PROPER)].map(([, name]) => name).filter((name) => !common.has(name.toLowerCase()));
  return named.length > 0 && named.at(-1).includes(tool);
}

// A name without the common words before it: Meet Gemini Spark is Gemini Spark
function trimName(words, tool, common) {
  const rest = [...words];
  while (rest.length > 1 && !tool.split(' ').includes(rest[0]) && common.has(rest[0].toLowerCase())) rest.shift();
  return rest.join(' ');
}

// The names that a text presents as an agent or assistant of the tool; press: the text also speaks of others
export function namesIn(text, tool, { press = false, common = commonWords(plain(text)) } = {}) {
  const names = new Set();
  const clean = plain(text);
  for (const sentence of SENTENCES) {
    for (const m of clean.matchAll(sentence)) {
      const name = trimName(m[1].split(' '), tool, common);
      // A model has a number; a common word that starts a sentence is no name: It is an agent
      const isWord = common.has(name.toLowerCase()) && startsSentence(clean, m.index + m[0].indexOf(m[1]));
      if (name.length < 3 || /\d/.test(name) || isWord || name.toLowerCase() === tool.toLowerCase()) continue;
      if (!press || belongsTo(tool, clean, m, common)) names.add(name);
    }
  }
  return [...names];
}

// "Finary Ary", from a heading stuck to a sentence, is Ary when Ary is found alone too
function shortest(found, tool) {
  for (const [name, seen] of found) {
    const alone = name.startsWith(`${tool} `) && found.get(name.slice(tool.length + 1));
    if (!alone) continue;
    alone.push(...seen);
    found.delete(name);
  }
  return found;
}

// In the news of the tool: one release note is enough; an article also presents the products of others,
// so it counts when the name holds the one of the tool, or when two articles give it
export function agentsInNews(list, tool) {
  const found = new Map();
  const common = commonWords(plain(list.map((e) => `${e.title} ${e.summary ?? ''}`).join(' ')));
  for (const e of list) {
    for (const name of namesIn(`${e.title}. ${e.summary ?? ''}`, tool, { common })) found.set(name, [...(found.get(name) ?? []), e]);
  }
  const isNote = (e) => !['article', 'upcoming'].includes(e.type);
  return [...shortest(found, tool)].filter(([name, seen]) => seen.some(isNote) || seen.length > 1 || name.includes(tool)).map(([name]) => name);
}

// The products that carry the name of the tool (Claude Design, Gemini in Chrome), in the titles of two pieces of news
// or more, one of them a release note, or of five articles for a tool without release notes (Microsoft); then those named beside them three times or more ("ChatGPT Work and Codex").
// A name followed by a number is a model, and a name followed by "plans" is a subscription
export function productsInNews(list, tool) {
  const own = tool.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  const isNote = (e) => !['article', 'upcoming'].includes(e.type);
  const said = list.map((e) => ({ e, title: plain(e.title), all: plain(`${e.title}. ${e.summary ?? ''}`) }));
  const everything = said.map((s) => s.all).join('\n');
  const isPlan = (word) => new RegExp(String.raw`(?<![\p{L}\p{N}])${word}(?:(?:,| and| or|, and|, or) ${WORD}){0,4} (?:plans?|subscribers|organizations)(?![\p{L}])`, 'u').test(everything);
  const count = (pattern, texts) => {
    const found = new Map();
    for (const { e, text } of texts) for (const m of text.matchAll(pattern)) found.set(m[1] ?? m[2], (found.get(m[1] ?? m[2]) ?? new Set()).add(e));
    return found;
  };
  const named = count(new RegExp(String.raw`(?<![\p{L}\p{N}.])(${own} (?:(?:in )?${WORD}(?: Agents?)?|agent|assistant))(?![\p{L}\p{N}]|[ -]\d)`, 'gu'), said.map(({ e, title }) => ({ e, text: title })));
  const products = [...named].filter(([name, seen]) => ((seen.size > 1 && [...seen].some(isNote)) || (seen.size > 4 && !list.some(isNote))) && !isPlan(name.slice(tool.length + 1))).map(([name]) => name);
  // One title is enough when it only brings the product out: "Introducing Claude Conjectures", "Introducing Claude 3D Builds, now in beta"
  const part = String.raw`(?:\d+)?${WORD}`;
  const launched = count(new RegExp(String.raw`^(?:Introducing|Announcing|Meet) (?:the )?(${own} (?:in )?${part}(?: ${part}){0,2})(?=$|[:,.!](?!\d))`, 'gu'), said.map(({ e, title }) => ({ e, text: title })));
  // Gemini Helium, also written Gemini 4 Helium, is a model
  const isModel = (word) => new RegExp(String.raw`(?<![\p{L}\p{N}])${own} \d[\d.]* ${word}(?![\p{L}\p{N}])`, 'u').test(everything);
  for (const name of launched.keys()) {
    const word = name.slice(tool.length + 1);
    if (!products.includes(name) && !isPlan(word) && !isModel(word)) products.push(name);
  }
  const beside = count(new RegExp(String.raw`(?<![\p{L}\p{N}.])${own} ${WORD} (?:and|or) (${WORD})(?![\p{L}\p{N}]|[ -]\d)|(?<![\p{L}\p{N}.])(${WORD}) (?:and|or) ${own} ${WORD}`, 'gu'), said.filter((s) => isNote(s.e)).map(({ e, all }) => ({ e, text: all })));
  for (const [name, seen] of beside) if (seen.size > 2 && name !== tool && !isPlan(name)) products.push(name);
  return products;
}

// The products and features that a title of the tool says are over: "Dispatch in Claude Cowork is now retired", "Retiring Atlas",
// "Retiring group chats in ChatGPT", or under another name: "Workbench is now Playground".
// (renamed: the product under its new name). A model has a number. The day given in the summary counts ("scheduled to stop working on August 9, 2026"): until then, it is still there
export function retiredIn(list, tool, now = new Date()) {
  const own = tool.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  // DALL·E GPT, Advanced and Standard Voice
  const part = String.raw`\p{Lu}[\p{L}\p{N}·]*`;
  const words = `${part}(?: (?:and )?${part}){0,3}`;
  const where = `(?: (?:in|from) ${own}(?: ${WORD}){0,2})`;
  const over = '(?:retired|discontinued|sunset)';
  const told = [
    new RegExp(`^(${words})${where}? (?:(?:is|are|has been|have been) (?:now )?)?${over}${where}?[.!]?$`, 'u'),
    new RegExp(`^(${words}) is now (?:generally available as )?(${words})[.!]?$`, 'u'),
  ];
  const shown = new RegExp(String.raw`^(?:Retiring|Sunsetting|Discontinuing) (?:the )?(?:(${words})${where}?|(\p{Ll}+(?: \p{Ll}+){0,2})${where})[.!]?$`, 'u');
  const fullName = (word) => (word === tool || word.startsWith(`${tool} `) ? word : `${tool} ${word}`);
  const found = new Map();
  for (const e of list) {
    const title = plain(e.title);
    const isOver = told.map((t) => t.exec(title)).find(Boolean);
    const announced = shown.exec(title);
    const word = isOver?.[1] ?? announced?.[1] ?? announced?.[2];
    if (!word || /\d/.test(word)) continue;
    const days = isOver ? [] : [...(e.summary ?? '').matchAll(/(?:January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}/g)].map(([day]) => Date.parse(`${day} UTC`));
    if (Math.max(Date.parse(e.date), ...days) > now) continue;
    const full = fullName(word);
    const news = { date: e.date, url: e.url, title: e.title };
    const renamed = isOver?.[2] && isOver[2] !== tool && !/\d/.test(isOver[2]) ? { name: fullName(isOver[2]), ...news } : undefined;
    if (word !== tool && !found.has(full)) found.set(full, { name: full, ...news, retired: true, renamed });
  }
  return [...found.values()];
}

// In the press, for a tool whose own news does not present its assistant: the articles that Bing News finds
// in French and in English are read, and two sites must give the same name as an agent of the tool
const SEARCHES = [['assistant IA', 'fr-FR'], ['AI assistant', 'en-US'], ['AI agent', 'en-US']];
export async function agentsInPress(tool, { rss, page }) {
  const articles = new Map();
  const lists = await Promise.allSettled(SEARCHES.map(([words, market]) => {
    const query = encodeURIComponent(`"${tool}" ${words}`);
    return rss(`https://www.bing.com/news/search?q=${query}&format=rss&setmkt=${market}`);
  }));
  if (lists.every((l) => l.status === 'rejected')) throw lists[0].reason;
  for (const list of lists) {
    for (const item of list.value ?? []) {
      const url = new URL(item.url).searchParams.get('url') ?? item.url;
      if (url.startsWith('https://') && Date.now() - item.date < PRESS_DAYS * 864e5) articles.set(url, { ...item, url });
    }
  }
  const found = new Map();
  await Promise.all([...articles.values()].slice(0, 30).map(async (a) => {
    const body = await page(a.url).catch(() => '');
    for (const name of namesIn(`${a.title}. ${a.summary}. ${body}`, tool, { press: true })) found.set(name, [...(found.get(name) ?? []), a]);
  }));
  const site = (a) => new URL(a.url).host.replace(/^www\./, '');
  return [...shortest(found, tool)].filter(([, seen]) => new Set(seen.map(site)).size > 1).map(([name, seen]) => {
    const last = seen.sort((a, b) => b.date - a.date)[0];
    return { name, date: last.date.toISOString().slice(0, 10), url: last.url, title: last.title };
  });
}
