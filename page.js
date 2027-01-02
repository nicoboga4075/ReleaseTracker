import { finderOf } from './words.js';

const data = JSON.parse(document.getElementById('data').textContent);
const { updated } = data;
const { tools } = data;
const entries = [...data.entries];
const TYPES = [
  ['model', 'AI models', 'bot'], ['update', 'New and improved', 'sparkle'], ['beta', 'Beta or preview', 'beaker'],
  ['incident', 'Hacks and leaks', 'warning'], ['security', 'Security fixes', 'shield_checkmark'], ['retired', 'Retired', 'prohibited'], ['article', 'Articles', 'news'],
  ['upcoming', 'Coming soon', 'calendar_ltr'],
];
// What each kind of news holds, shown when the pointer rests on it
const HINTS = { incident: 'The articles about a hack, a cyberattack, or stolen or leaked data', upcoming: 'The articles of TestingCatalog and NewsIA about what the companies prepare or test' };
const PERIODS = [[30, '30 days'], [91, '3 months'], [183, '6 months'], [365, '1 year'], [0, 'All']];
const START = 183;
// Clear filters shows all the news, of every period
const ALL = 0;
const STEP = 60;
const DAY = 864e5;
const $ = (id) => document.getElementById(id);
const state = { tool: new Set(), type: new Set(), days: START, words: [], isUnseen: false, isWatched: false, shown: STEP };

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  svg.setAttribute('class', 'i');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}
// The logo of a tool, or its initial in its color when tools.json gives no picture
// A white one ("isWhite" in tools.json) is black in the light theme
// A logo from the web (the picture of the GitHub account, the icon of the feed) gives way to the initial if it cannot load
function logo(tool) {
  const initial = () => el('span', { className: `initial t-${tool.id}`, textContent: tool.name.replace(/[^\p{L}\p{N}]/gu, '').charAt(0).toUpperCase() });
  if (!tool.logo) return initial();
  const img = el('img', { src: tool.logo, alt: '', className: [tool.logo.startsWith('https:') && 'web', tool.isWhite && 'white'].filter(Boolean).join(' ') });
  img.onerror = () => img.replaceWith(initial());
  return img;
}
// The flag of a country, with its name in the tooltip; its letters when the picture is missing
const countryNames = new Intl.DisplayNames(['en'], { type: 'region' });
const isCountry = (code) => /^[A-Z]{2}$/.test(code ?? '');
function flag(code, note = '') {
  if (!isCountry(code)) return [];
  const name = `${countryNames.of(code)}${note}`;
  const img = el('img', { src: `flags/${code.toLowerCase()}.png`, alt: name, title: name, className: 'flag' });
  img.onerror = () => img.replaceWith(el('small', { className: 'flag', textContent: code, title: name }));
  return [img];
}
// The countries of a tool: where it was created, when tools.json says it, and the one of its company (Python: the Netherlands, then the United States)
const countriesOf = (t) => [...new Set([t.country, t.origin?.code].filter(isCountry))];
const byId = Object.fromEntries(tools.map((t) => [t.id, t]));
const typeById = Object.fromEntries(TYPES.map((t) => [t[0], t]));
const format = (date, options) => new Date(date).toLocaleDateString('en-GB', { timeZone: 'UTC', ...options });
const simple = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replaceAll('\u2011', '-');
// The tools of a piece of news: its own, and the others that the same page is about
const toolsOf = (e) => [e.tool, ...(e.also ?? [])];
for (const e of entries) e.words = simple(`${toolsOf(e).map((id) => byId[id].name).join(' ')} ${e.title} ${e.summary}`);

// What is new: the news of today and yesterday, and the models and versions out in the last 7 days
const isWithin = (date, days) => date >= new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
const newBadge = (title) => el('span', { className: 'new', title }, icon('flash'), 'New');
function picker(group, id, ...children) {
  const n = el('span', { className: 'n' });
  const small = group === 'tool' ? children.pop() : '';
  const button = el('button', { type: 'button', className: group === 'type' ? `pick type ${id}` : `pick t-${id}` }, ...children, n, small);
  // Several tools can be chosen: each one has a box to tick, and the whole line ticks it
  if (group === 'tool') {
    button.setAttribute('role', 'checkbox');
    button.prepend(el('span', { className: 'box' }));
  }
  const isOn = group === 'tool' ? 'aria-checked' : 'aria-pressed';
  button.setAttribute(isOn, 'false');
  button.onclick = () => {
    if (!state[group].delete(id)) state[group].add(id);
    show();
  };
  return { group, id, button, n, isOn };
}
const pickers = [
  ...tools.map((t) => {
    // Its newest model or version, or else its latest piece of news
    const last = entries.find((e) => e.tool === t.id);
    const version = t.versions?.latest;
    let latest = 'Not available';
    if (version) latest = version.name;
    else if (last) latest = `${format(last.date, { day: 'numeric', month: 'short' })}: ${last.title}`;
    const title = version ? `${version.name}, out on ${format(version.date, { day: 'numeric', month: 'short', year: 'numeric' })}` : latest;
    return picker('tool', t.id, logo(t), el('strong', { textContent: t.name }), el('small', { textContent: latest, title }));
  }),
  ...TYPES.map(([id, name, glyph]) => {
    const p = picker('type', id, icon(glyph), el('strong', { textContent: name }));
    if (HINTS[id]) p.button.title = HINTS[id];
    return p;
  }),
];
// All the kinds together come first, with the number of news of the tools, the period and the search chosen
const allKinds = el('button', { type: 'button', className: 'pick type', title: 'Show every kind of news' }, icon('filter'), el('strong', { textContent: 'All news' }), el('span', { className: 'n' }));
allKinds.onclick = () => { state.type.clear(); show(); };
// The news with one of the words to watch, given in My tools; without a word, no button
let watchedIn = finderOf([]);
const watching = el('button', { type: 'button', className: 'pick type watching', title: 'Show only the news with one of your words to watch', hidden: true }, icon('eye'), el('strong', { textContent: 'My words' }), el('span', { className: 'n' }));
watching.onclick = () => { state.isWatched = !state.isWatched; show(); };
function watchWords(words) {
  watchedIn = finderOf(words);
  for (const e of entries) e.watched = watchedIn(e);
  watching.hidden = !words.length;
  if (!words.length) state.isWatched = false;
}
watchWords([]);
$('types').append(allKinds);
pickers.forEach((p) => $(p.group === 'tool' ? 'tools' : 'types').append(p.button));
$('types').append(watching);

for (const [days, name] of PERIODS) {
  const input = el('input', { type: 'radio', name: 'period', value: days, checked: days === START });
  input.onchange = () => { state.days = days; show(); };
  $('periods').append(el('label', {}, input, el('span', { textContent: name })));
}
for (const t of tools) {
  for (const source of t.failed) {
    const p = el('p', {}, `${source.name} could not be read this time: open `, el('a', { href: source.url, textContent: 'its page' }), '.');
    $('failed').append(el('div', { className: 'note' }, icon('warning'), p));
  }
}
const updatedOn = `Updated on ${new Date(updated).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`;
// While the app reads every tool again, the footer says so; the page then reloads, or keeps its news when nothing could be read
function showUpdating(isUpdating) {
  const text = isUpdating ? 'Updating the news\u2026' : updatedOn;
  const { parentElement } = $('updated');
  if ($('updated').textContent !== text) $('updated').textContent = text;
  parentElement.classList.toggle('updating', isUpdating);
  parentElement.querySelector('use').setAttribute('href', isUpdating ? '#i-arrow_reset' : '#i-checkmark');
}
showUpdating(false);

// The theme: the one of the computer, or the light or the dark one that the button chose
const THEMES = { '': ['dark_theme', 'as on the computer'], light: ['weather_sunny', 'light'], dark: ['weather_moon', 'dark'] };
function paintTheme() {
  const { theme } = document.documentElement.dataset;
  const [glyph, name] = THEMES[theme] ?? THEMES[''];
  $('theme').querySelector('use').setAttribute('href', `#i-${glyph}`);
  nameButton($('theme'), `Theme: ${name}`);
}
$('theme').onclick = () => {
  const names = Object.keys(THEMES);
  const theme = names[(names.indexOf(document.documentElement.dataset.theme) + 1) % names.length];
  document.documentElement.dataset.theme = theme;
  localStorage.setItem('theme', theme);
  paintTheme();
  showTip($('theme'));
};
paintTheme();

// The time of the build that the app gave; null until it answers
let built = null;
let isAppThere = false;

// The last visit: the page remembers when it was last used. After half an hour without a move, the next one is a new visit,
// and the news found since then are marked; a page that reloads by itself is not a visit
const BREAK = 30 * 60_000;
const visit = { get since() { return localStorage.getItem('since') ?? ''; }, get active() { return Number(localStorage.getItem('active')); } };
function startVisit() {
  const { active, since } = visit;
  if (!active) localStorage.setItem('active', Date.now());
  if (!active || Date.now() - active < BREAK) return false;
  const last = new Date(active).toISOString();
  localStorage.setItem('since', last);
  return last !== since;
}
startVisit();
const isUnseen = (e) => Boolean(visit.since && e.found > visit.since);
function onActivity() {
  if (Date.now() - visit.active < 30_000) return;
  const isNewVisit = startVisit();
  localStorage.setItem('active', Date.now());
  if (isNewVisit) show(true);
}
for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel']) document.addEventListener(type, onActivity, { passive: true });
function showSince() {
  const n = entries.filter((e) => isUnseen(e) && matches(e, 'unseen')).length;
  $('since').hidden = !n && !state.isUnseen;
  if ($('since').hidden) return;
  const last = new Date(visit.since);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(last).setHours(0, 0, 0, 0)) / DAY);
  const day = ['today', 'yesterday'][days] ?? `on ${last.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}`;
  const text = `${n} ${n === 1 ? 'piece' : 'pieces'} of news since your last visit, ${day} at ${last.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
  if ($('since-text').textContent !== text) $('since-text').textContent = text;
  $('since-only').setAttribute('aria-pressed', String(state.isUnseen));
}
$('since-only').onclick = () => { state.isUnseen = !state.isUnseen; show(); };
$('since-seen').onclick = () => {
  localStorage.setItem('since', new Date().toISOString());
  state.isUnseen = false;
  show();
};

function matches(e, except) {
  return (except === 'unseen' || !state.isUnseen || isUnseen(e))
    && (except === 'watched' || !state.isWatched || e.watched.length > 0)
    && (except === 'tool' || !state.tool.size || toolsOf(e).some((id) => state.tool.has(id)))
    && (except === 'type' || !state.type.size || state.type.has(e.type))
    && (!state.days || Date.parse(e.date) > Date.parse(updated) - state.days * DAY)
    && state.words.every((w) => e.words.includes(w));
}

function drawBars(found) {
  // One column per week, its blocks shared between the tools in proportion to their news
  const weeks = Array.from({ length: 16 }, () => []);
  for (const e of found) {
    const week = Math.floor((Date.parse(updated) - Date.parse(e.date)) / (7 * DAY));
    if (week < weeks.length) weeks[weeks.length - 1 - week].push(e.tool);
  }
  const top = Math.max(...weeks.map((w) => w.length), 1);
  $('bars').replaceChildren(...weeks.map((week, i) => {
    const n = week.length;
    const when = i === weeks.length - 1 ? 'last 7 days' : `${weeks.length - 1 - i} weeks before`;
    const bar = el('i', { title: `${n} ${n === 1 ? 'piece' : 'pieces'} of news, ${when}` });
    bar.style.opacity = 0.35 + (0.65 * i) / (weeks.length - 1);
    const blocks = Math.ceil((n / top) * 6);
    week.sort((a, b) => a.localeCompare(b));
    for (let k = 0; k < blocks; k += 1) bar.append(el('b', { className: `t-${week[Math.floor((k / blocks) * n)]}` }));
    return bar;
  }));
}

// The picture of a piece of news, or the rocket of Release Tracker when it has none or it cannot load
function thumb(address) {
  const rocket = () => {
    const box = el('span', { className: 'thumb default' }, icon('rocket'));
    box.setAttribute('aria-hidden', 'true');
    return box;
  };
  if (!address) return rocket();
  const img = el('img', { className: 'thumb', src: address, alt: '', loading: 'lazy', referrerPolicy: 'no-referrer' });
  img.onerror = () => img.replaceWith(rocket());
  return img;
}
const watchedBadge = (word) => el('span', { className: 'watched', title: 'One of your words to watch' }, icon('eye'), word);
function newsRow(e) {
  const [id, name, glyph] = typeById[e.type] ?? typeById.article;
  const images = toolsOf(e).map((toolId, i) => {
    // A saved piece of news can be about a tool no longer followed: it keeps its name
    const tool = byId[toolId] ?? { id: toolId, name: e.names?.[i] || toolId };
    const image = logo(tool);
    if (image.tagName === 'IMG') image.alt = tool.name;
    else image.setAttribute('aria-label', tool.name);
    image.title = tool.name;
    return image;
  });
  const image = images.length > 1 ? el('span', { className: 'logos' }, ...images) : images[0];
  // An article names its site (testingcatalog.com, newsia.fr) and the minutes it takes to read
  const site = ['article', 'incident', 'upcoming'].includes(e.type) ? e.site || new URL(e.url).hostname.replace(/^www\./, '') : '';
  const details = [site && el('small', { textContent: site, title: site }), e.read && el('small', { textContent: `${e.read} min read` })].filter(Boolean);
  const label = details.length ? el('span', {}, name, ...details) : name;
  const row = el('li', { className: `t-${e.tool}` }, image, el('h3', {}, ...(isUnseen(e) ? [el('span', { className: 'unseen', title: 'Found since your last visit' })] : []), ...(isWithin(e.date, 1) ? [newBadge('Out today or yesterday')] : []), ...(e.watched ?? watchedIn(e)).map(watchedBadge), el('a', { href: e.url, target: '_blank', rel: 'noopener', textContent: e.title })), el('span', { className: `tag ${id}` }, icon(glyph), label));
  const share = el('button', { type: 'button', className: 'share', title: 'Share' }, icon('share'));
  share.setAttribute('aria-label', `Share: ${e.title}`);
  share.onclick = () => openShare(share, e);
  row.append(thumb(e.image), saveButton(e), share);
  if (e.summary) row.append(el('p', { textContent: e.summary }));
  return row;
}
// The news under their day
function dayList(list) {
  const days = new Map();
  for (const e of list) days.set(e.date, [...(days.get(e.date) ?? []), e]);
  return [...days].map(([date, news]) => el('section', { className: 'day' },
    el('h2', {}, format(date, { day: 'numeric', month: 'short', ...(date.slice(0, 4) !== updated.slice(0, 4) && { year: 'numeric' }) }), el('small', { textContent: format(date, { weekday: 'long' }) })),
    el('ul', {}, ...news.map(newsRow))));
}
// Each page has its own search, on what it shows; the News page has the one of its filters
const isFound = (view, text) => simple($(`find-${view}`).value).split(/\s+/).filter(Boolean).every((w) => simple(text).includes(w));
// What a page says when nothing is left: the search explains it first
function sayNone(id, view, count, text) {
  $(id).hidden = count > 0;
  $(id).textContent = $(`find-${view}`).value.trim() ? 'Nothing matches this search.' : text;
}
// The news saved for later: the app keeps them whole in saved.json, for every browser and whatever its port
const saved = new Map();
const keyOf = (e) => `${e.url} ${e.title}`;
// Once shown, a tooltip is in data-tip and no longer in the title
function tipText(button, text) {
  if (button.dataset.tip) {
    button.dataset.tip = text;
    button.setAttribute('aria-description', text);
  } else button.title = text;
}
function nameButton(button, text) {
  button.setAttribute('aria-label', text);
  tipText(button, text);
  // The tooltip says nothing more than its name
  button.removeAttribute('aria-description');
}
function paintSave(button) {
  const isSaved = saved.has(button.dataset.key);
  const text = isSaved ? 'Unsave' : 'Save for later';
  button.classList.toggle('saved', isSaved);
  button.setAttribute('aria-label', `${text}: ${button.dataset.title}`);
  tipText(button, text);
  button.querySelector('use').setAttribute('href', isSaved ? '#i-bookmark_filled' : '#i-bookmark');
}
function showSavedState() {
  $('saved-count').textContent = saved.size || '';
  for (const button of document.querySelectorAll('.save')) paintSave(button);
}
function saveButton(e) {
  const button = el('button', { type: 'button', className: 'save' }, icon('bookmark'));
  button.dataset.key = keyOf(e);
  button.dataset.title = e.title;
  button.onclick = () => toggleSaved(button, e);
  paintSave(button);
  return button;
}
// On the Saved page, a piece of news taken out stays in view until the list is shown again: a second click keeps it
async function toggleSaved(button, e) {
  // One request at a time for each piece of news
  if (button.getAttribute('aria-busy') === 'true') return;
  const key = keyOf(e);
  const isSaved = saved.has(key);
  const { tool, also, type, date, title, url, summary, site, image, read } = e;
  const names = toolsOf(e).map((id, i) => byId[id]?.name ?? e.names?.[i] ?? id);
  const entry = { tool, also, names, type, date, title, url, summary, site, image, read };
  button.setAttribute('aria-busy', 'true');
  try {
    await ask(isSaved ? 'DELETE' : 'PUT', '/api/saved', isSaved ? { url, title } : entry);
    if (isSaved) saved.delete(key);
    else saved.set(key, entry);
    $('save-failed')?.remove();
    showSavedState();
  } catch {
    if (!$('save-failed')) $('failed').append(el('div', { className: 'note', id: 'save-failed', role: 'alert' }, icon('warning'), el('p', { textContent: 'The saved news could not be changed: check that the app still runs, then try again.' })));
    $('save-failed').scrollIntoView({ block: 'nearest' });
  } finally {
    button.removeAttribute('aria-busy');
  }
}
// The tools chosen on the left, or all of them; the period and the search of the News page do not hide any
function showSaved() {
  const list = [...saved.values()].filter((e) => !state.tool.size || toolsOf(e).some((id) => state.tool.has(id)))
    .filter((e) => isFound('saved', `${toolsOf(e).map((id, i) => byId[id]?.name ?? e.names?.[i] ?? id).join(' ')} ${e.title} ${e.summary ?? ''} ${e.site ?? ''}`)).sort((a, b) => b.date.localeCompare(a.date));
  $('saved-list').replaceChildren(...dayList(list));
  sayNone('no-saved', 'saved', list.length, saved.size ? 'Nothing is saved for the tools chosen.' : 'Nothing is saved yet: click the bookmark at the end of a piece of news.');
}
// Read at the start, and when the page comes back in view: another tab may have changed them
async function readSaved() {
  if (document.hidden) return;
  const answer = await ask('GET', '/api/saved').catch(() => null);
  if (!answer) return;
  const news = new Map(answer.saved.map((e) => [keyOf(e), e]));
  if (news.size === saved.size && [...news.keys()].every((key) => saved.has(key))) return;
  saved.clear();
  for (const [key, e] of news) saved.set(key, e);
  showSavedState();
  showSaved();
}
document.addEventListener('visibilitychange', readSaved);
function show(keep) {
  if (!keep) state.shown = STEP;
  const found = entries.filter((e) => matches(e));
  for (const p of pickers) {
    p.button.setAttribute(p.isOn, state[p.group].has(p.id));
    const mine = (e) => (p.group === 'tool' ? toolsOf(e).includes(p.id) : e.type === p.id);
    const n = entries.filter((e) => mine(e) && matches(e, p.group)).length;
    p.n.textContent = n;
    // A kind without news keeps its place, so that the others do not move
    if (p.group === 'type') p.button.disabled = !n && !state.type.has(p.id);
  }
  allKinds.setAttribute('aria-pressed', String(!state.type.size));
  allKinds.querySelector('.n').textContent = entries.filter((e) => matches(e, 'type')).length;
  watching.setAttribute('aria-pressed', String(state.isWatched));
  watching.querySelector('.n').textContent = entries.filter((e) => e.watched.length && matches(e, 'watched')).length;
  paintTools();
  showSince();
  $('list').replaceChildren(...dayList(found.slice(0, state.shown)));
  drawBars(found);
  $('count').textContent = `${found.length} of ${entries.length} pieces of news`;
  $('more').hidden = found.length <= state.shown;
  $('empty').hidden = found.length > 0;
  // Always shown, so that it does not move the other controls; it only works once a filter is set
  $('clear').disabled = !(state.tool.size || state.type.size || state.words.length || state.isUnseen || state.isWatched || state.days !== ALL);
  showWeek();
  showDeadlines();
  showModels();
  showCompanies();
  showSaved();
}
// The menu of a button, under it or else above: to share, or to add a date to a calendar
const menu = $('share');
const close = () => menu.hidePopover();
function openMenu(button, name, items) {
  menu.setAttribute('aria-label', name);
  menu.replaceChildren(...items);
  menu.showPopover();
  const at = button.getBoundingClientRect();
  const above = at.bottom + menu.offsetHeight + 8 > window.innerHeight && at.top > menu.offsetHeight + 8;
  menu.style.left = `${Math.max(8, at.right - menu.offsetWidth) + window.scrollX}px`;
  menu.style.top = `${(above ? at.top - menu.offsetHeight - 4 : at.bottom + 4) + window.scrollY}px`;
  items[0].focus({ preventScroll: true });
}
// The ways to share a piece of news: always its own address, that of its source
function openShare(button, { title, url }) {
  const copy = el('button', { type: 'button' }, icon('copy'), 'Copy the link');
  copy.onclick = async () => {
    const copied = await navigator.clipboard.writeText(url).then(() => true, () => false);
    copy.className = copied ? 'good' : 'bad';
    copy.replaceChildren(icon(copied ? 'checkmark' : 'warning'), copied ? 'Link copied' : 'The link could not be copied');
    if (copied) setTimeout(() => { if (copy.isConnected) close(); }, 1000);
  };
  const mail = el('a', { href: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent([title, url].join('\r\n'))}`, onclick: close }, icon('mail'), 'Email');
  const linkedin = el('a', { href: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`, target: '_blank', rel: 'noopener', onclick: close }, icon('linkedin'), 'LinkedIn');
  const items = [copy, mail, linkedin];
  // The window of Windows or of the phone, with the other apps, when the browser has it
  if (navigator.share) {
    const others = el('button', { type: 'button' }, icon('apps'), 'Other apps\u2026');
    others.onclick = () => {
      close();
      // Closed without a choice: nothing to say
      navigator.share({ title, url }).catch(() => {});
    };
    items.push(others);
  }
  openMenu(button, 'Share', items);
}
// The share of a listed company before and after a hack or a leak
const SHARE_HINT = 'The last close before the news, then the close of the next day of the market, or of the same day until then. Other news can move a share too.';
const percentOf = (change) => `${change < 0 ? '\u2212' : '+'}${Math.abs(change).toFixed(2)}%`;
const changeAround = ({ before, after }) => (after ? (after[1] / before[1] - 1) * 100 : null);
function aroundRow(share) {
  if (!share) return [];
  const { currency, before, after } = share;
  const at = ([day, price]) => `${money(price, currency)} on ${shortDay(day)}`;
  if (!after) return [el('small', { className: 'around', title: SHARE_HINT, textContent: `Share: ${at(before)}, the market has not closed since` })];
  const change = changeAround(share);
  return [el('small', { className: 'around', title: SHARE_HINT }, 'Share ', el('b', { className: change < 0 ? 'down' : 'up', textContent: percentOf(change) }), `: ${at(before)}, ${at(after)}`)];
}
// The line of a fact, on the pages This week and Deadlines: its day, its tool, what it is and its link
const shortDay = (date) => format(date, { day: 'numeric', month: 'short' });
function factRow({ t, date, day = shortDay(date), note, isNear, name, url, by = t.name, what, share, actions = [] }) {
  return el('li', { className: `t-${t.id}` },
    el('time', { dateTime: date }, day, ...(note ? [el('small', { className: isNear ? 'near' : '', textContent: note })] : [])),
    logo(t),
    el('span', {}, el('a', { href: url, target: '_blank', rel: 'noopener', textContent: name }), el('small', { textContent: by }), ...aroundRow(share)),
    el('span', { className: 'what', textContent: what ?? '' }), ...actions);
}
const isFactFound = (view, { t, name, by = '', what = '', date }, title = '') => isFound(view, `${t.name} ${name} ${by} ${what} ${title} ${format(date, { day: 'numeric', month: 'long', year: 'numeric' })}`);
const factList = (title, rows) => el('section', { className: 'facts' }, el('h2', { textContent: title }), el('ul', {}, ...rows));
const toolsChosen = () => tools.filter((t) => !state.tool.size || state.tool.has(t.id));

// The Deadlines page. The models of a tool that end on the same day share one line
const ENDS = { fixes: 'Only security fixes after this day', support: 'End of support', model: 'Retired', earliest: 'Not retired before this day', news: 'Said in its release notes' };
const today = () => new Date().toLocaleDateString('sv');
function deadlinesIn(list) {
  const groups = new Map();
  for (const t of list) {
    for (const d of (t.deadlines ?? []).filter((o) => o.date >= today())) {
      const id = `${t.id} ${d.date} ${d.kind} ${d.kind === 'news' ? d.name : ''}`;
      if (groups.has(id)) groups.get(id).names.push(d.name);
      else groups.set(id, { ...d, t, names: [d.name] });
    }
  }
  return [...groups.values()].map((d) => ({ ...d, name: new Intl.ListFormat('en-GB').format(d.names) })).sort((a, b) => a.date.localeCompare(b.date));
}
// The dates in a calendar: an event of a whole day, by a link to Google or Outlook, or in a file that the others open.
// The file reminds a week before; read again, it changes the events already there instead of adding them twice
const nextDay = (date) => new Date(Date.parse(date) + DAY).toISOString().slice(0, 10);
const dense = (date) => date.replaceAll('-', '');
const eventOf = (d) => ({ title: d.name.startsWith(d.t.name) ? d.name : `${d.t.name}: ${d.name}`, text: `${ENDS[d.kind]}. ${d.url}` });
function googleOf(d) {
  const { title, text } = eventOf(d);
  const dates = `${dense(d.date)}/${dense(nextDay(d.date))}`;
  return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: 'TEMPLATE', text: title, dates, details: text })}`;
}
// Outlook shows the + of a form as it is: its spaces are written %20
const outlookOf = (d) => `https://outlook.live.com/calendar/0/deeplink/compose?${new URLSearchParams({ path: '/calendar/action/compose', rru: 'addevent', allday: 'true', startdt: d.date, enddt: nextDay(d.date), subject: eventOf(d).title, body: eventOf(d).text }).toString().replaceAll('+', '%20')}`;
// A line has 75 bytes at most: the rest goes to the next one, after a space
function foldLine(line) {
  const lines = [''];
  let size = 0;
  for (const c of line) {
    const bytes = new TextEncoder().encode(c).length;
    if (size + bytes > 74) {
      lines.push(' ');
      size = 1;
    }
    lines[lines.length - 1] += c;
    size += bytes;
  }
  return lines.join('\r\n');
}
function calendarOf(list) {
  const inFile = (s) => s.replaceAll(/[\\;,]/g, String.raw`\$&`).replaceAll(/\s+/g, ' ');
  const stamp = new Date().toISOString().replaceAll(/[-:]|\.\d+/g, '');
  const events = list.flatMap((d) => {
    const { title, text } = eventOf(d);
    const id = simple(`${d.t.id} ${d.date} ${d.kind} ${d.name}`).replaceAll(/[^a-z0-9]+/g, '-').slice(0, 120);
    return ['BEGIN:VEVENT', `UID:${id}@release-tracker`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${dense(d.date)}`, `DTEND;VALUE=DATE:${dense(nextDay(d.date))}`, `SUMMARY:${inFile(title)}`, `DESCRIPTION:${inFile(text)}`, 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${inFile(title)}`, 'TRIGGER:-P7D', 'END:VALARM', 'END:VEVENT'];
  });
  return `${['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Release Tracker//EN', ...events, 'END:VCALENDAR'].map(foldLine).join('\r\n')}\r\n`;
}
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
const saveCalendar = (list, name) => download(`${name}.ics`, calendarOf(list), 'text/calendar');
function openCalendar(button, d) {
  const away = (name, href) => el('a', { href, target: '_blank', rel: 'noopener', onclick: close }, icon('calendar_add'), name);
  const file = el('button', { type: 'button' }, icon('arrow_download'), 'Calendar file (.ics)');
  file.onclick = () => { saveCalendar([d], `${d.t.id}-${d.date}`); close(); };
  openMenu(button, 'Add to a calendar', [away('Google Calendar', googleOf(d)), away('Outlook.com', outlookOf(d)), file]);
}
function calendarButton(d) {
  const button = el('button', { type: 'button', className: 'icon-button' }, icon('calendar_add'));
  nameButton(button, 'Add to a calendar');
  button.setAttribute('aria-label', `Add to a calendar: ${d.name}`);
  button.onclick = () => openCalendar(button, d);
  return button;
}
const NEAR = 30;
function deadlineRow(d) {
  const days = Math.round((Date.parse(d.date) - Date.parse(today())) / DAY);
  const note = days > NEAR * 3 ? '' : new Intl.RelativeTimeFormat('en-GB', { numeric: 'auto' }).format(days, 'day');
  return factRow({ ...d, by: d.isUsed ? `${d.t.name}, your version` : d.t.name, note, isNear: days <= NEAR && d.kind !== 'earliest', what: ENDS[d.kind], actions: [calendarButton(d)] });
}
// Your versions, at the top: until when each one gets fixes, the first to end first, with those that no longer get any
function usedRow({ t, used, date, kind }) {
  const days = Math.round((Date.parse(date) - Date.parse(today())) / DAY);
  const isOver = days < 0;
  const d = { t, date, kind, name: `${t.lifecycle.label} ${used.version}`, url: t.lifecycle.url };
  const note = Math.abs(days) > NEAR * 3 ? '' : new Intl.RelativeTimeFormat('en-GB', { numeric: 'auto' }).format(days, 'day');
  return factRow({ ...d, day: fullDay(date), note, isNear: days <= NEAR, by: sinceUsed(used)[0], what: isOver ? 'No longer gets any fix' : ENDS[kind], actions: isOver ? [] : [calendarButton(d)] });
}
function usedEnds(list) {
  return list.filter((t) => t.used?.support || t.used?.fixes).map((t) => {
    const { fixes, support } = t.used;
    const isFixed = fixes && fixes >= today();
    return { t, used: t.used, kind: isFixed ? 'fixes' : 'support', date: isFixed ? fixes : support ?? fixes };
  }).filter((d) => isFactFound('deadlines', { ...d, name: `${d.t.lifecycle.label} ${d.used.version}`, what: 'Your version' })).sort((a, b) => a.date.localeCompare(b.date));
}
let deadlines = [];
function showDeadlines() {
  const months = new Map();
  deadlines = deadlinesIn(toolsChosen()).filter((o) => isFactFound('deadlines', { ...o, what: ENDS[o.kind] }));
  for (const d of deadlines) months.set(d.date.slice(0, 7), [...(months.get(d.date.slice(0, 7)) ?? []), d]);
  const own = usedEnds(toolsChosen());
  $('deadlines-list').replaceChildren(...(own.length ? [factList('Your versions', own.map(usedRow))] : []), ...[...months].map(([month, list]) => factList(format(month, { month: 'long', year: 'numeric' }), list.map(deadlineRow))));
  $('deadlines-file').disabled = !deadlines.length;
  sayNone('no-deadline', 'deadlines', months.size + own.length, 'No date is known for the tools chosen.');
}

$('deadlines-file').onclick = () => saveCalendar(deadlines, 'release-tracker-deadlines');

// The page This week: what is important in the last 7 days, and what ends in the next 30
const WEEK = 7;
const inWeek = (date) => Boolean(date) && isWithin(date, WEEK - 1);
function newVersions(list) {
  return list.flatMap((t) => {
    const v = t.versions;
    const isNamed = (name) => name.toLowerCase().startsWith(t.name.toLowerCase());
    return [v?.latest, ...(v?.others ?? []), v?.version].filter((o) => inWeek(o?.date)).map((o) => ({ ...o, t, name: v.kind === 'releases' && !isNamed(o.name) ? `${t.name} ${o.name}` : o.name }));
  });
}
const newAgents = (list) => list.flatMap((t) => (t.agents ?? []).filter((a) => !a.retired && inWeek(a.released)).map((a) => ({ t, name: a.name, url: a.url, date: a.released })));
const newsOf = (list, type) => entries.filter((e) => e.type === type && inWeek(e.date) && toolsOf(e).some((id) => list.includes(byId[id]))).map((e) => ({ t: byId[e.tool], name: e.title, url: e.url, date: e.date, share: e.share }));
// Two tools can share a company (Microsoft and .NET), and the press repeats an event: three titles for each company
function companyNews(list, isWanted) {
  const seen = new Set();
  return list.flatMap((t) => {
    if (!t.company?.name || seen.has(t.company.name)) return [];
    seen.add(t.company.name);
    return (t.company.events ?? []).filter((e) => isWanted(e.kind) && inWeek(e.date)).slice(0, 3).map((e) => ({ t, name: e.title, url: e.url, date: e.date, by: `${t.company.name}, in ${e.site}`, what: EVENTS[e.kind], share: e.share }));
  });
}
// What a hack or a leak is, as its title says: the first that fits
const HARMS = [
  [/ransom|rançon/i, 'Ransomware'], [/malware|supply[- ]chain/i, 'Malware'], [/stole|steal|theft|thief|volé|(?<!\p{L})vols? d|dérobé/iu, 'Stolen data or code'],
  [/leak|expos|shar(?:ed|ing)|sen(?:t|ding)(?!\p{L})|fuite|divulgu/iu, 'Data leak'], [/attack|attaque/i, 'Cyberattack'],
];
const harmOf = (title) => HARMS.find(([test]) => test.test(title))?.[1] ?? 'Hack';
function weekOf(list) {
  const limit = new Date(Date.now() + NEAR * DAY).toISOString().slice(0, 10);
  const ends = deadlinesIn(list).filter((d) => d.kind !== 'earliest' && d.date <= limit).map((d) => ({ ...d, what: ENDS[d.kind] }));
  const byDate = (a, b) => b.date.localeCompare(a.date);
  return [
    ['Hacks and leaks', [...newsOf(list, 'incident'), ...companyNews(list, (kind) => kind === 'incident')].map((f) => ({ ...f, what: harmOf(f.name) })).sort(byDate)], ['New models and versions', newVersions(list).sort(byDate)], ['New agents and products', newAgents(list).sort(byDate)], ['Security fixes', newsOf(list, 'security')],
    ['Retired or to be retired', newsOf(list, 'retired')], ['Companies', companyNews(list, (kind) => !['about', 'incident'].includes(kind)).sort(byDate)], [`Ending in the next ${NEAR} days`, ends],
  ].filter(([, facts]) => facts.length);
}
const weekTitle = () => `${shortDay(new Date(Date.now() - (WEEK - 1) * DAY))} to ${format(new Date(), { day: 'numeric', month: 'short', year: 'numeric' })}`;
const shareText = ({ share }) => (share?.after ? ` (share ${percentOf(changeAround(share))})` : '');
const factText = (f) => `${shortDay(f.date)}, ${f.by ?? f.t.name}: ${f.name}${shareText(f)}`;
function weekText(sections, withLinks) {
  const line = (f) => ['-', factText(f), ...(withLinks ? [f.url] : [])].join(' ');
  return [`Release Tracker, ${weekTitle()}`, ...sections.map(([title, facts]) => [title, ...facts.map(line)].join('\n'))].join('\n\n');
}
// For a document or an email: titles, lists and links
function weekHtml(sections) {
  const line = (f) => el('li', {}, `${shortDay(f.date)}, ${f.by ?? f.t.name}: `, el('a', { href: f.url, textContent: f.name }), shareText(f));
  return el('div', {}, el('h2', { textContent: `Release Tracker, ${weekTitle()}` }), ...sections.flatMap(([title, facts]) => [el('h3', { textContent: title }), el('ul', {}, ...facts.map(line))])).innerHTML;
}
// Windows cuts the longer addresses, and an email opens with its text in one
const LONGEST = 1900;
function mailOf(sections) {
  const lines = weekText(sections, false).split('\n');
  const subject = encodeURIComponent(`Release Tracker, ${weekTitle()}`);
  const address = (list) => `mailto:?subject=${subject}&body=${encodeURIComponent(list.join('\r\n'))}`;
  if (address(lines).length <= LONGEST) return address(lines);
  while (address([...lines, '…']).length > LONGEST) lines.pop();
  return address([...lines, '…']);
}
let week = [];
function showWeek() {
  const list = toolsChosen();
  week = weekOf(list).map(([title, facts]) => [title, facts.filter((f) => isFactFound('week', f, title))]).filter(([, facts]) => facts.length);
  const n = entries.filter((e) => inWeek(e.date) && toolsOf(e).some((id) => list.includes(byId[id]))).length;
  $('week-intro').textContent = `From ${weekTitle()}: what matters in the ${n} pieces of news of the last ${WEEK} days, for the tools chosen on the left or all of them.`;
  $('week-list').replaceChildren(...week.map(([title, facts]) => factList(title, facts.map(factRow))));
  sayNone('no-week', 'week', week.length, 'Nothing important in the last 7 days for the tools chosen.');
  $('week-copy').disabled = !week.length;
  $('week-mail').href = mailOf(week);
}
$('week-copy').onclick = async () => {
  const parts = { 'text/plain': weekText(week, true), 'text/html': weekHtml(week) };
  const item = new ClipboardItem(Object.fromEntries(Object.entries(parts).map(([type, text]) => [type, new Blob([text], { type })])));
  const isCopied = await navigator.clipboard.write([item]).then(() => true, () => false);
  const label = $('week-copy').querySelector('span');
  label.textContent = isCopied ? 'Copied' : 'Not copied';
  setTimeout(() => { label.textContent = 'Copy'; }, 2000);
};

// The Models page: the tools chosen on the left, or all of them
const outOn = (v) => `Out on ${format(v.date, { day: 'numeric', month: 'short', year: 'numeric' })}`;
const away = (v, className) => el('a', { href: v.url, target: '_blank', rel: 'noopener', title: outOn(v), className }, ...(className === 'chip' && isWithin(v.date, 7) ? [icon('flash')] : []), v.name);
const KINDS = { models: ['Newest model', 'Other models'], releases: ['Newest version', 'Also maintained'], announced: ['Newest model or version in its news', 'Also in its news'] };
// An agent or product out in the last 7 days
const isNewAgent = (a) => Boolean(a.released && isWithin(a.released, 7));
// An agent has no version: its link opens the last piece of news that names it
function agentTip(a, creator) {
  const news = a.date ? `${format(a.date, { day: 'numeric', month: 'short', year: 'numeric' })}: ${a.title}` : 'Open its page';
  // Who created it comes first, when tools.json says so (Claude Code)
  return creator ? `Created by ${creator}. ${news}` : news;
}
const agentChip = (a, creator) => el('a', { href: a.url, target: '_blank', rel: 'noopener', className: a.retired ? 'chip retired' : 'chip', title: agentTip(a, creator) }, ...(isNewAgent(a) ? [icon('flash')] : []), ...(a.retired ? [icon('dismiss')] : []), a.name);
// The version that the user has: what came out since in its line, and until when it gets fixes
const fullDay = (date) => format(date, { day: 'numeric', month: 'short', year: 'numeric' });
function sinceUsed({ version, line, isWhole, latest, gap, later, security, isCounted }) {
  if (!latest) return ['No release of this version is known.', ''];
  if (!isWhole) return [`Newest of ${line ?? version}: ${latest.name}`, ''];
  if (!gap) return ['Up to date', 'good'];
  if (gap < 0) return [`Newer than the newest one known, ${latest.name}: check it`, 'near'];
  const fixes = security.length ? `, ${security.length} with security fixes` : '';
  const least = isCounted ? '' : 'at least ';
  const releases = later === 1 ? 'release' : 'releases';
  const count = later ? `: ${least}${later} ${releases} since${fixes}` : '';
  return [`${latest.name} is out${count}`, security.length ? 'bad' : 'near'];
}
function endOfUsed({ fixes, support }) {
  if (support && support < today()) return [`No longer gets any fix since ${fullDay(support)}`, 'bad'];
  const until = support ? `, security fixes until ${fullDay(support)}` : '';
  if (fixes && fixes >= today()) return [`Fixes until ${fullDay(fixes)}${until}`, ''];
  return support ? [`Security fixes until ${fullDay(support)}`, ''] : null;
}
// The field to give this version, in the card of the tool; empty, it takes the version away
function askVersion(t, row) {
  const input = el('input', { value: t.used?.version ?? '', placeholder: '3.13.5', maxLength: 20, autocomplete: 'off', spellcheck: false });
  input.setAttribute('aria-label', `The version of ${t.name} that you use`);
  const save = el('button', { type: 'submit', className: 'chip' }, 'Save');
  const answer = el('output');
  const form = el('form', { className: 'version-form' }, input, save, answer);
  form.onsubmit = async (event) => {
    event.preventDefault();
    save.disabled = true;
    answer.className = '';
    answer.textContent = 'Saving\u2026';
    try {
      // The page then reloads by itself, as after every build
      await ask('PUT', `/api/tools/${t.id}/version`, { version: input.value });
    } catch (error) {
      answer.className = 'bad';
      answer.textContent = error.message;
      save.disabled = false;
    }
  };
  row.replaceChildren(form);
  input.focus();
}
function usedRows(t) {
  const hasVersions = t.used || t.versions?.kind === 'releases' || t.versions?.version;
  if (!hasVersions || (!isAppThere && !t.used)) return [];
  const row = el('dd', { className: 'used' });
  const change = el('button', { type: 'button', className: 'chip', onclick: () => askVersion(t, row) }, ...(t.used ? [t.used.version, icon('edit')] : ['Which one do you use?']));
  if (t.used) change.title = 'Change the version that you use';
  change.disabled = !isAppThere;
  row.append(change, ...(t.used ? [sinceUsed(t.used), endOfUsed(t.used)].filter(Boolean).map(([text, className]) => el('span', { className, textContent: text })) : []));
  return [el('dt', { textContent: 'Your version' }), row];
}
function modelCard(t) {
  const v = t.versions;
  const card = el('li', { className: `t-${t.id}` }, el('div', { className: 'who' }, logo(t), el('span', { textContent: t.name }), ...(v?.latest && isWithin(v.latest.date, 7) ? [newBadge('Out in the last 7 days')] : [])));
  // The new ones first and the retired ones last, the others stay in the order of their last news
  const rank = (a) => (a.retired ? 2 : Number(!isNewAgent(a)));
  const agents = [...(t.agents ?? [])].sort((a, b) => rank(a) - rank(b));
  if (v?.latest) card.append(el('h3', {}, away(v.latest)), el('p', { className: 'when', textContent: `${KINDS[v.kind][0]}. ${outOn(v.latest)}` }));
  else if (!agents.length) card.append(el('p', { className: 'when', textContent: 'No model, agent or version found in its news yet.' }));
  const rows = usedRows(t);
  if (v?.others.length) rows.push(el('dt', { textContent: KINDS[v.kind][1] }), el('dd', {}, ...v.others.map((o) => away(o, 'chip'))));
  if (v?.preview) rows.push(el('dt', { textContent: 'Coming next' }), el('dd', {}, away(v.preview, 'chip')));
  if (v?.version) rows.push(el('dt', { textContent: 'Newest version' }), el('dd', {}, away(v.version, 'chip')));
  if (agents.length) rows.push(el('dt', { textContent: 'Agents and products' }), el('dd', {}, ...agents.map((a) => agentChip(a, t.creators?.[a.name]))));
  if (rows.length) card.append(el('dl', { className: 'rest' }, ...rows));
  return card;
}
function showModels() {
  // A cryptocurrency has no model nor version: its card shows only when it is chosen
  const hasCard = (t) => (state.tool.size ? state.tool.has(t.id) : !t.company?.isCoin && !t.company?.coins);
  const cards = tools.filter(hasCard).map(modelCard).filter((card) => isFound('models', card.textContent));
  $('cards').replaceChildren(...cards);
  sayNone('no-model', 'models', cards.length, 'No model, agent or version is known for the tools chosen.');
}
// The Companies page. The prices of the build give way to those of now, which the app reads while the page is open
const prices = {};
const longDay = (date) => {
  // Wikidata may only know the year or the month
  const parts = date.split('-').length;
  return format(date, { year: 'numeric', ...(parts > 1 && { month: 'short' }), ...(parts > 2 && { day: 'numeric' }) });
};
// A coin can be worth less than a cent
const money = (value, currency) => new Intl.NumberFormat('en-GB', { style: 'currency', currency, currencyDisplay: 'code', ...(value < 1 && { maximumSignificantDigits: 4 }) }).format(value);
function range(name, { low, high }, stock) {
  const at = high > low ? Math.min(100, Math.max(0, ((stock.price - low) / (high - low)) * 100)) : 50;
  const bar = el('i');
  bar.style.setProperty('--at', `${at}%`);
  return el('div', { className: 'range' }, el('b', { textContent: name }), bar, el('span', { textContent: `Lowest ${money(low, stock.currency)}` }), el('span', { textContent: `Highest ${money(high, stock.currency)}` }));
}
const changeOf = (stock) => (Number.isFinite(stock.change) ? [el('span', { className: stock.change < 0 ? 'down' : 'up', textContent: percentOf(stock.change), title: 'Since the close of the day before' })] : []);
// The prices of several cryptocurrencies, one on each line
function coinRow(coin) {
  const stock = prices[coin.symbol] ?? coin.stock;
  const link = el('a', { href: `https://finance.yahoo.com/quote/${encodeURIComponent(coin.symbol)}`, target: '_blank', rel: 'noopener', textContent: coin.name });
  return el('li', {}, link, ...(stock ? [el('b', { textContent: money(stock.price, stock.currency) }), ...changeOf(stock)] : [el('b', { textContent: 'Price not read' })]));
}
function shareOf(c) {
  if (c.coins) return [el('ul', { className: 'coins' }, ...c.coins.map(coinRow))];
  const stock = prices[c.symbol] ?? c.stock;
  if (!stock) return [el('h3', { className: 'none', textContent: c.symbol ? 'The price of its share could not be read' : 'Not on the stock market' })];
  const time = new Date(stock.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const isNew = stock.listed && Date.parse(updated) - Date.parse(stock.listed) < 365 * DAY;
  return [
    el('h3', {}, money(stock.price, stock.currency), ...changeOf(stock)),
    el('p', { className: 'when' }, `${stock.market}, `, el('a', { href: `https://finance.yahoo.com/quote/${encodeURIComponent(stock.symbol)}`, target: '_blank', rel: 'noopener', textContent: stock.symbol }), `. Price on ${time}`),
    ...(stock.day ? [range('Last trading day', stock.day, stock)] : []),
    ...(stock.year ? [range(isNew ? `Since its listing on ${longDay(stock.listed)}` : 'Last 12 months', stock.year, stock)] : []),
  ];
}
const EVENTS = { ceo: 'Change of CEO', incident: 'Hacks and leaks', acquisition: 'Acquisitions', listing: 'Listing on the stock market', about: 'Its CEO in the news' };
// A French company: what the register says of it, its last accounts, and its page on the sites that tell more
const euros = (value) => new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR', currencyDisplay: 'code', notation: 'compact', maximumFractionDigits: 1 }).format(Math.abs(value));
const REGISTERS = [
  ['pappers', 'Pappers', (name, siren) => `https://www.pappers.fr/entreprise/${name}-${siren}`],
  ['societe', 'Societe.com', (name, siren) => `https://www.societe.com/societe/${name}-${siren}.html`],
  ['infogreffe', 'Infogreffe', (name, siren) => `https://www.infogreffe.fr/entreprise/${siren}`],
];
const spaced = (number) => number.replace(/^(\d{3})(\d{3})(\d{3})/, '$1 $2 $3 ').trim();
// Dun & Bradstreet gives a DUNS number to a person who looks for it, not to a program: without it, the card opens this search
const dunsRow = (duns) => [el('h4', { textContent: 'DUNS' }), el('p', {}, duns ? duns.replace(/^(\d{2})(\d{3})(\d{4})$/, '$1-$2-$3') : el('a', { href: 'https://www.dnb.com/en-us/smb/duns/duns-lookup.html', target: '_blank', rel: 'noopener', textContent: 'Look for it', title: 'At Dun & Bradstreet. Then write it in the gear: Edit, More options' }))];
function registerRows({ siren, siret, name, since, city, staff, parent, accounts }, duns) {
  const link = (href, ...content) => el('a', { href, target: '_blank', rel: 'noopener' }, ...content);
  const facts = [since && `Since ${since}`, city, staff && `${staff} employees`].filter(Boolean).join(', ');
  const rows = [el('h4', { textContent: 'In the French register' }), el('p', {}, link(`https://annuaire-entreprises.data.gouv.fr/entreprise/${siren}`, facts), ...(parent ? [el('small', { textContent: `Its president is another company, ${parent}` })] : []))];
  const numbers = [[el('h4', { textContent: 'SIREN' }), el('p', { textContent: spaced(siren) })], siret && [el('h4', { textContent: 'SIRET of its head office' }), el('p', { textContent: spaced(siret) })], dunsRow(duns)];
  rows.push(el('div', { className: 'numbers' }, ...numbers.filter(Boolean).map((row) => el('div', {}, ...row))));
  const { turnover, result } = accounts ?? {};
  const figures = [turnover && `Turnover ${euros(turnover)}`, result && `${result < 0 ? 'Loss' : 'Profit'} ${euros(result)}`].filter(Boolean).join(', ');
  if (figures) rows.push(el('h4', { textContent: `Accounts of ${accounts.year}` }), el('p', { textContent: figures }));
  const slug = simple(name).replace(/[^a-z0-9]+/g, '-');
  rows.push(el('p', { className: 'registers' }, ...REGISTERS.map(([id, site, page]) => link(page(slug, siren), el('img', { src: `logos/site-${id}.png`, alt: '' }), site))));
  return rows;
}
// When a company was founded: Wikidata first, as the register only knows the company of today (1984 for Capgemini, founded in 1967)
// tools.json can give several dates, each with its name: Google, then Alphabet, its holding. It is a list of [name, date], with no name for a single date
// The date given in More options comes first
const foundedOf = ({ company, origin, founded: given }) => {
  const founded = given ?? (origin?.isCreated ? undefined : origin?.founded) ?? company?.register?.since;
  if (!founded) return [];
  return typeof founded === 'string' ? [['', founded]] : Object.entries(founded);
};
// The countries of a founder, when none is the one of the company (Ilya Sutskever, of OpenAI: Canada and Israel)
const foreignOf = (t, name) => {
  const codes = (t.origin?.nationalities?.[name] ?? []).filter(isCountry);
  return codes.includes(t.origin?.code ?? t.country) ? [] : codes;
};
// The names of founders in a sentence, each with its flags; and the same in words, for the screen readers
const withFlags = (t, name, codes = foreignOf(t, name)) => {
  const flags = codes.flatMap((code) => flag(code));
  if (!flags.length) return [name];
  // The flags stay on the line of the last word of the name
  const at = name.lastIndexOf(' ') + 1;
  return [name.slice(0, at), el('span', { className: 'with-flags' }, name.slice(at), ...flags)];
};
const named = (t, names) => new Intl.ListFormat('en-GB').formatToParts(names).flatMap(({ type, value }) => (type === 'element' ? withFlags(t, value) : [value]));
const inWords = (t, names) => new Intl.ListFormat('en-GB').format(names.map((name) => {
  const codes = foreignOf(t, name);
  return codes.length ? `${name} (${codes.map((code) => countryNames.of(code)).join(', ')})` : name;
}));
// The president of the company, beside its CEO: the one given in tools.json or More options, or else a founder (Daniela Amodei, of Anthropic)
function presidentOf({ company, origin, president: given }) {
  const president = given ?? origin?.president;
  return president === company?.ceo?.name ? undefined : president;
}
// In the card of a company: its CEO, then when and by whom it was founded, then its news
function ceoRows(ceo) {
  if (!ceo) return [];
  const details = [ceo.since && `since ${longDay(ceo.since)}`, ceo.before && `after ${ceo.before}`, ceo.press && 'as the press says'].filter(Boolean).join(', ');
  return [el('h4', { textContent: ceo.title ?? 'CEO' }), el('p', {}, el('a', { href: ceo.url, target: '_blank', rel: 'noopener', textContent: ceo.name }), el('small', { textContent: details }))];
}
function founderRows(its) {
  const [t] = its;
  const rows = [];
  const president = presidentOf(its.find((o) => o.president) ?? t);
  if (president) rows.push(el('h4', { textContent: 'President' }), el('p', {}, ...withFlags(t, president)));
  const founded = foundedOf(its.find((o) => o.founded) ?? t);
  if (founded.length) rows.push(el('h4', { textContent: 'Founded' }), el('p', { textContent: founded.map(([name, date]) => longDay(date) + (name && ` (${name})`)).join(', ') }));
  const founders = t.origin?.isCreated ? [] : t.origin?.founders ?? [];
  if (founders.length) rows.push(el('h4', { textContent: founders.length > 1 ? 'Founders' : 'Founder' }), el('p', {}, ...named(t, founders)));
  return rows;
}
const eventRows = (events = []) => Object.entries(EVENTS).flatMap(([kind, name]) => {
  const list = events.filter((e) => e.kind === kind);
  return list.length ? [el('h4', { textContent: name }), el('ul', {}, ...list.map((e) => el('li', {}, el('a', { href: e.url, target: '_blank', rel: 'noopener', textContent: e.title }), el('small', { textContent: `${longDay(e.date)}, ${e.site}` }), ...aroundRow(e.share))))] : [];
});
// One card for a company, with the names of its other tools: Microsoft, .NET
function companyCard([t, ...others]) {
  const c = t.company;
  const names = [t, ...others].map((o) => o.name).filter((name) => name !== c.name);
  const card = el('li', { className: `t-${t.id}` }, el('div', { className: 'who' }, logo(t), el('span', {}, c.name, ...flag(t.origin?.code)), ...(names.length ? [el('small', { textContent: names.join(', ') })] : [])), ...shareOf(c));
  card.append(...ceoRows(c.ceo), ...founderRows([t, ...others]));
  const duns = [t, ...others].find((o) => o.duns)?.duns ?? c.duns;
  // All that follows the CEO scrolls in the card, which keeps its size
  const news = el('div', { className: 'rest' });
  if (c.register) news.append(...registerRows(c.register, duns));
  else if (duns) news.append(...dunsRow(duns));
  news.append(...eventRows(c.events));
  if (news.childElementCount) card.append(news);
  return card;
}
// A nonprofit organization is no company (the Python Software Foundation), and one with nothing but its name has no card either
const isNonprofit = ({ company, origin }) => Boolean(origin?.isNonprofit || company.register?.isAssociation);
const hasCard = (t) => !isNonprofit(t) && isKnown(t);
const isKnown = ({ company: c, origin, duns, president }) => Boolean(president || c.symbol || c.coins || c.stock || c.ceo || c.register || c.duns || duns || c.events?.length || (!origin?.isCreated && origin?.founders?.length));
function showCompanies() {
  const shown = new Map();
  for (const t of tools) if (t.company?.name && (!state.tool.size || state.tool.has(t.id))) shown.set(t.company.name, [...(shown.get(t.company.name) ?? []), t]);
  // The prices are written again every minute: each card keeps its place in its news
  const places = new Map([...$('company-cards').children].map((card) => [card.className, card.querySelector('.rest')?.scrollTop]));
  const cards = [...shown.values()].filter((its) => its.some(hasCard)).map((its) => [companyCard(its), its])
    .filter(([card, its]) => isFound('companies', `${card.textContent} ${its.flatMap((t) => [t.name, ...countriesOf(t).map((code) => countryNames.of(code))]).join(' ')}`)).map(([card]) => card);
  $('company-cards').replaceChildren(...cards);
  for (const card of $('company-cards').children) if (places.get(card.className)) card.querySelector('.rest').scrollTop = places.get(card.className);
  sayNone('no-company', 'companies', cards.length, 'Nothing is known about a company for the tools chosen.');
}
async function readPrices() {
  if (location.hash !== '#companies' || document.hidden) return;
  const answer = await fetch('/api/prices').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  if (!answer.prices) return;
  Object.assign(prices, answer.prices);
  // A link reached with the keyboard keeps its place
  if (!$('company-cards').contains(document.activeElement)) showCompanies();
}
setInterval(readPrices, 60_000);
document.addEventListener('visibilitychange', readPrices);
// The page shown comes from the address (#saved, #models, #companies), so that a reload keeps it
const VIEWS = new Set(['news', 'saved', 'week', 'models', 'deadlines', 'companies']);
function showView() {
  const shown = VIEWS.has(location.hash.slice(1)) ? location.hash : '#news';
  for (const view of VIEWS) $(`${view}-view`).hidden = shown !== `#${view}`;
  if (shown === '#saved') showSaved();
  for (const a of document.querySelectorAll('.views a')) a.setAttribute('aria-current', String(a.hash === shown && 'page'));
  fitTools();
  void readPrices();
}
// Too long for the window, the list of tools scrolls, with three tools in view at least
const FEWEST = 3;
function fitTools() {
  const list = $('tools');
  const { scrollTop } = list;
  list.style.maxHeight = '';
  if (matchMedia('(max-width: 760px)').matches) return;
  const footer = document.querySelector('footer').offsetHeight;
  document.documentElement.style.setProperty('--footer', `${footer}px`);
  const room = window.innerHeight - document.querySelector('header').offsetHeight - footer;
  const over = $('filters').scrollHeight - room;
  if (over <= 0) return;
  const row = list.offsetHeight / Math.max(1, list.querySelectorAll(':scope > :not([hidden])').length);
  list.style.maxHeight = `${Math.max(FEWEST * row, list.offsetHeight - over)}px`;
  list.scrollTop = scrollTop;
}
// The tools with these words in their name or in the one of their company
function finder(value) {
  const words = simple(value).split(/\s+/).filter(Boolean);
  return (t) => words.every((w) => simple(`${t.name} ${t.company?.name ?? ''}`).includes(w));
}
// The line above a list of tools: how many are selected, and a box that selects all those in view, or none
function paintBulk(box, count, inView, chosen) {
  const n = inView.filter((id) => chosen.has(id)).length;
  box.disabled = !inView.length;
  box.checked = n > 0 && n === inView.length;
  box.indeterminate = n > 0 && n < inView.length;
  const text = `${chosen.size} of ${tools.length} selected`;
  if (count.textContent !== text) count.textContent = text;
}
function chooseAll(box, inView, chosen) {
  for (const id of inView) {
    if (box.checked) chosen.add(id);
    else chosen.delete(id);
  }
}
const toolsInView = () => pickers.filter((p) => p.group === 'tool' && !p.button.hidden).map((p) => p.id);
function paintTools() {
  paintBulk($('all-tools'), $('tools-chosen'), toolsInView(), state.tool);
  $('clear-tools').hidden = !state.tool.size;
  // Only the app can remove them
  $('remove-tools').hidden = !state.tool.size || $('manage').hidden;
}
$('all-tools').onchange = () => { chooseAll($('all-tools'), toolsInView(), state.tool); show(); };
$('clear-tools').onclick = () => { state.tool.clear(); findTools(); show(); $('all-tools').focus(); };
// In the list on the left, those already chosen stay in view
function findTools() {
  const isFound = finder($('find-tool').value);
  for (const { group, id, button } of pickers) {
    if (group !== 'tool') continue;
    button.hidden = !state.tool.has(id) && !isFound(byId[id]);
  }
  $('no-tool').hidden = Boolean($('tools').querySelector(':scope > :not([hidden])'));
  paintTools();
  fitTools();
}
$('find-tool').oninput = findTools;
window.addEventListener('resize', fitTools);
void document.fonts.ready.then(fitTools);
window.addEventListener('hashchange', showView);
function clearFilters() {
  state.tool.clear();
  state.type.clear();
  state.words = [];
  state.isUnseen = false;
  state.isWatched = false;
  state.days = ALL;
  $('search').value = '';
  $('find-tool').value = '';
  findTools();
  document.querySelector(`input[value="${ALL}"]`).checked = true;
  show();
  $('search').focus();
}
// Add or remove a tool: the app (app.mjs) changes tools.local.json and rebuilds the page
async function ask(method, path, body) {
  const res = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const answer = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(answer.error ?? 'The app did not answer: double-click Release Tracker on the Desktop to start it again.'), { ask: answer.ask });
  return answer;
}
function working(text, kind = '') {
  $('work').textContent = text;
  $('work').className = kind;
  $('manager').setAttribute('aria-busy', String(kind === 'busy'));
}
let changing = false;
// again: what to do when the app asks first, and the answer is yes
async function change(text, request, done, again) {
  changing = true;
  working(text, 'busy');
  try {
    const answer = await request();
    working(done(answer), 'good');
    setTimeout(() => location.reload(), 900);
  } catch (error) {
    changing = false;
    working(error.message, error.ask ? 'ask' : 'bad');
    if (error.ask) askFirst(again);
  }
}
// Two buttons under the question of the app
function askFirst(again) {
  const add = el('button', { type: 'button', className: 'button', onclick: again }, icon('add'), 'Add it anyway');
  const cancel = el('button', { type: 'button', className: 'button', onclick: () => { working(''); $('name').focus(); } }, icon('dismiss'), 'Cancel');
  $('work').append(' Its news can be the same.', el('div', { className: 'actions' }, add, cancel));
  cancel.focus();
  $('work').scrollIntoView({ block: 'nearest' });
}
// The form adds a tool, or changes the one of the list whose Edit was clicked
let editing = null;
function setForm(tool = null) {
  editing = tool;
  chosen = null;
  closeNames();
  const form = $('add');
  form.reset();
  if (tool) {
    Object.assign(form.elements.name, { value: tool.name });
    for (const field of ['repo', 'feed', 'company', 'siren', 'duns', 'founded', 'president', 'license', 'pricing']) form.elements[field].value = tool[field];
    form.elements.agents.value = tool.agents.join(', ');
  }
  $('options').open = Boolean(tool?.agents.length || tool?.company || tool?.siren || tool?.duns || tool?.founded || tool?.president || tool?.license || tool?.pricing);
  $('form-title').textContent = tool ? `Edit ${tool.name}` : 'Add a tool';
  const kept = tool?.others === 1 ? 'Its other source stays the same.' : `Its ${tool?.others} other sources stay the same.`;
  if (!tool) $('form-hint').textContent = 'The name is enough: its official feed or its site is then looked for, or else the articles of the press about it. You can also give its repository, its feed or both.';
  else $('form-hint').textContent = tool.others ? kept : 'Without a repository or a feed, the page follows the articles of the press about it.';
  $('save').replaceChildren(icon(tool ? 'checkmark' : 'add'), tool ? 'Save the changes' : 'Add the tool');
  $('cancel').hidden = !tool;
  linkFields();
  $('name').removeAttribute('aria-invalid');
  $('name-error').textContent = '';
  for (const list of document.querySelectorAll('#add .suggest')) list.replaceChildren();
  for (const row of $('followed').children) row.classList.toggle('edited', row.dataset.tool === tool?.id);
}
async function startEdit(id) {
  working('');
  try {
    const tool = (await ask('GET', '/api/tools')).tools.find((t) => t.id === id);
    if (!tool) throw new Error('This tool is no longer followed.');
    setForm(tool);
    $('form-title').scrollIntoView({ block: 'nearest' });
    $('name').focus();
  } catch (error) {
    working(error.message, 'bad');
  }
}
// The row of a tool in the list, with its two buttons. The second one asks first: Yes and No take their place
function toolRow(t, text, first, last, question, act) {
  const yes = el('button', { type: 'button', className: 'remove yes' }, icon('checkmark'), 'Yes');
  const no = el('button', { type: 'button', className: 'remove no' }, icon('dismiss'), 'No');
  yes.setAttribute('aria-label', `Yes: ${question} ${t.name}`);
  no.setAttribute('aria-label', `No, keep ${t.name}`);
  const detail = el('small', { textContent: text });
  last.onclick = () => {
    detail.textContent = question;
    first.replaceWith(yes);
    last.replaceWith(no);
    no.focus();
  };
  no.onclick = () => {
    detail.textContent = text;
    yes.replaceWith(first);
    no.replaceWith(last);
    last.focus();
  };
  yes.onclick = act;
  const row = el('li', {}, logo(t), el('span', {}, el('strong', { textContent: t.name }), detail), first, last);
  row.dataset.tool = t.id;
  row.tool = t;
  return row;
}
// The tools selected in this list, to remove several at once; the button asks first, and another selection takes the question away
const marked = new Set();
let asking = false;
const listed = (names) => (names.length > 3 ? `${names.length} tools` : new Intl.ListFormat('en-GB').format(names));
const isMarkable = (row) => !row.classList.contains('removed');
const followedInView = () => [...$('followed').children].filter((row) => isMarkable(row) && !row.hidden).map((row) => row.tool.id);
function paintFollowed(isAsking = false) {
  asking = isAsking && marked.size > 0;
  for (const row of $('followed').children) if (isMarkable(row)) row.querySelector('input').checked = marked.has(row.tool.id);
  paintBulk($('all-followed'), $('followed-chosen'), followedInView(), marked);
  if (asking) $('followed-chosen').textContent = `Remove ${listed([...marked].map((id) => byId[id].name))}?`;
  $('remove-followed').hidden = asking;
  $('remove-followed').disabled = !marked.size;
  $('remove-yes').hidden = !asking;
  $('remove-no').hidden = !asking;
  if (asking) $('remove-no').focus();
}
$('all-followed').onchange = () => { chooseAll($('all-followed'), followedInView(), marked); paintFollowed(); };
$('remove-followed').onclick = () => paintFollowed(true);
$('remove-no').onclick = () => { paintFollowed(); $('remove-followed').focus(); };
$('remove-yes').onclick = () => {
  const ids = [...marked];
  void change(`Removing ${listed(ids.map((id) => byId[id].name))}\u2026`, () => ask('DELETE', '/api/tools', { ids }), (a) => `${listed(a.names)} removed.`);
};
// Who leads its company and who founded it: one line when it is the same person; the line of several founders has its own icon
function leadersOf(t, ceo, founders, verb) {
  const title = t.company?.ceo?.title ?? 'CEO';
  const role = founders.length > 1 ? 'co-founder' : 'founder';
  const president = presidentOf(t);
  const second = president ? [['person', ...withFlags(t, president), founders.includes(president) ? `, President and ${role}` : ', President']] : [];
  if (ceo && founders.includes(ceo)) return [['person', ...withFlags(t, ceo), `, ${title} and ${role}`], ...second];
  const lines = ceo ? [['person', `${ceo}, ${title}`], ...second] : second;
  const short = founders.length > 3 ? [...withFlags(t, founders[0]), ', ', ...withFlags(t, founders[1]), ` and ${founders.length - 2} others`] : named(t, founders);
  if (founders.length) lines.push([founders.length > 1 ? 'people' : 'person', `${verb} by `, ...short]);
  return lines;
}
// The question mark after a name: all the founders, when some are left out, then the other lines
function helpOn(t, founders, verb, more) {
  const all = [...(founders.length ? [`${verb} by ${inWords(t, founders)}`] : []), ...more].join('\n');
  const help = el('button', { type: 'button', className: 'help', title: all }, icon('question_circle'));
  // The tooltip shows the flags instead of the names of the countries
  if (founders.length) help.tipContent = () => [`${verb} by `, ...named(t, founders), ...more.map((text) => `\n${text}`)];
  help.setAttribute('aria-label', all);
  // A finger has no pointer to rest on it: a tap shows it too
  help.onclick = () => showTip(help);
  return help;
}
// Who leads its company and who founded it, or who created the tool (Python). A question mark after the first name
// gives the founders left out, and who created its products (Claude Code): the line itself has no tooltip, which would come up in passing
function peopleOf(t) {
  const { name, company, origin, creators = {} } = t;
  const ceo = company?.ceo?.name;
  const founders = origin?.founders ?? [];
  const verb = origin?.isCreated ? 'Created' : 'Founded';
  const lines = leadersOf(t, ceo, founders, verb);
  // Who created the tool itself, when its company did not (Python)
  if (creators[name]) lines.push(['person', 'Created by ', ...withFlags(t, creators[name], countriesOf(t).slice(0, -1))]);
  const more = Object.entries(creators).filter(([product]) => product !== name).map(([product, creator]) => `${product} created by ${creator}`);
  // Nobody else is known: there is no name to put the question mark after
  if (!lines.length) lines.push(...more.splice(0).map((text) => ['person', text]));
  if (!lines.length) return [];
  const spans = lines.map(([glyph, ...line]) => el('span', {}, icon(glyph), ...line));
  const isShort = founders.length > (founders.includes(ceo) ? 1 : 3);
  if (isShort || more.length) spans[0].append(helpOn(t, isShort ? founders : [], verb, more));
  return [el('small', { className: 'people' }, ...spans)];
}
// The license and the price of a tool, as tools.json or Edit give them
const LICENSES = { 'open-source': 'Open source', proprietary: 'Proprietary' };
const PRICINGS = { free: 'Free', freemium: 'Freemium', premium: 'Premium' };
const STAT_ICONS = { 'open-source': 'branch_fork', proprietary: 'lock_closed', free: 'gift', freemium: 'star_half', premium: 'premium' };
// Some are companies rather than tools (Capgemini): their company has their own name. They have no license and no price;
// one that is also a software (Neo4j) is a tool: the build finds it, or else its license or its price says so
const isCompany = ({ name, company, software, license, pricing }) => !software?.is && !license && !pricing && !company?.isCoin && !company?.coins && simple(company?.name ?? '') === simple(name);
// My tools in numbers: how many, and how many companies, under which license and at which price
// Each number is a button that shows only its tools in the list; Total shows them all again.
// Two of the same kind add up (free or freemium), two of different kinds narrow the list (open source and free)
const kept = { kind: new Set(), license: new Set(), pricing: new Set(), continent: new Set(), country: new Set(), company: new Set() };
const isFiltered = () => Object.values(kept).some((values) => values.size);
// What a filter reads in a tool
const READ = {
  kind: (t) => (isCompany(t) ? 'company' : 'tool'),
  license: (t) => t.license,
  pricing: (t) => t.pricing,
  continent: (t) => countriesOf(t).map(continentOf),
  country: countriesOf,
  company: (t) => (t.company?.isCoin || t.company?.coins ? undefined : t.company?.name),
};
// Some have several: a tool with two countries is found by each of them
const valuesOf = (field, t) => [...new Set([READ[field](t)].flat().filter(Boolean))];
const isKept = (t) => Object.entries(kept).every(([field, values]) => !values.size || valuesOf(field, t).some((value) => values.has(value)));
// The lists under the numbers only offer what the numbers chosen keep: with Companies, the company behind a tool is not in them
const isCounted = (t) => ['kind', 'license', 'pricing'].every((field) => !kept[field].size || valuesOf(field, t).some((value) => kept[field].has(value)));
// The countries of each continent, by their two letters; the others are in Asia
const CONTINENTS = {
  Africa: 'AO BF BI BJ BW CD CF CG CI CM CV DJ DZ EG EH ER ET GA GH GM GN GQ GW KE KM LR LS LY MA MG ML MR MU MW MZ NA NE NG RE RW SC SD SH SL SN SO SS ST SZ TD TG TN TZ UG YT ZA ZM ZW',
  Europe: 'AD AL AT AX BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM UA VA XK',
  'North America': 'AG AI AW BB BL BM BQ BS BZ CA CR CU CW DM DO GD GL GP GT HN HT JM KN KY LC MF MQ MS MX NI PA PM PR SV SX TC TT US VC VG VI',
  'South America': 'AR BO BR CL CO EC FK GF GY PE PY SR UY VE',
  Oceania: 'AS AU CK FJ FM GU KI MH MP NC NF NR NU NZ PF PG PN PW SB TK TO TV UM VU WF WS',
};
const continentOf = (code) => code && (Object.keys(CONTINENTS).find((name) => CONTINENTS[name].split(' ').includes(code)) ?? 'Asia');
// The lists of the continents, the countries and the companies of the tools, each with its number of tools.
// The countries are those of the continent chosen
const PLACES = { continent: 'All continents', country: 'All countries', company: 'All companies' };
function fillPlaces() {
  for (const [field, all] of Object.entries(PLACES)) {
    const isHere = (value) => field !== 'country' || !kept.continent.size || kept.continent.has(continentOf(value));
    const values = tools.filter(isCounted).flatMap((t) => valuesOf(field, t)).filter(isHere);
    for (const value of kept[field]) if (!values.includes(value)) kept[field].delete(value);
    const nameOf = (value) => (field === 'country' ? countryNames.of(value) : value);
    const names = [...new Set(values)].map((value) => [value, nameOf(value)]).sort((a, b) => a[1].localeCompare(b[1]));
    const select = $(`by-${field}`);
    select.replaceChildren(el('option', { value: '', textContent: all }), ...names.map(([value, name]) => el('option', { value, textContent: `${name} (${values.filter((v) => v === value).length})` })));
    select.value = [...kept[field]][0] ?? '';
  }
}
for (const field of Object.keys(PLACES)) {
  $(`by-${field}`).onchange = (event) => {
    kept[field].clear();
    if (event.target.value) kept[field].add(event.target.value);
    paintStats();
    findFollowed();
  };
}
function clearKept() {
  for (const values of Object.values(kept)) values.clear();
}
function paintStats() {
  fillPlaces();
  for (const button of $('stats').querySelectorAll('button')) {
    const { field, value } = button.dataset;
    button.setAttribute('aria-pressed', String(field ? kept[field].has(value) : !isFiltered()));
  }
}
function statButton([name, n, glyph, field, value, note = '']) {
  const button = el('button', { type: 'button', title: field ? `Show only: ${name}${note}` : 'Show them all' }, el('strong', {}, icon(glyph), String(n)), el('span', { textContent: name }));
  if (field) Object.assign(button.dataset, { field, value });
  button.disabled = !n;
  button.onclick = () => {
    if (!field) clearKept();
    else if (!kept[field].delete(value)) kept[field].add(value);
    paintStats();
    findFollowed();
  };
  return button;
}
function showStats() {
  const counts = (field, names) => Object.entries(names).map(([value, name]) => [name, tools.filter((t) => t[field] === value).length, STAT_ICONS[value], field, value]);
  const companies = tools.filter(isCompany).length;
  const real = tools.length - companies;
  // The list of the companies is longer than this number: it also has those behind the tools (Anthropic)
  const own = new Set(tools.filter(isCompany).flatMap((t) => valuesOf('company', t)));
  const behind = [...new Set(tools.flatMap((t) => valuesOf('company', t)))].filter((name) => !own.has(name));
  const note = behind.length ? `, followed for themselves\nNot counted, as they are only behind a tool: ${new Intl.ListFormat('en-GB').format(behind)}` : '';
  // Two blocks with a line between them: how many, then the licenses and the prices of the tools
  const blocks = [
    [['Total', tools.length, 'collections'], [real === 1 ? 'Tool' : 'Tools', real, 'apps', 'kind', 'tool'], [companies === 1 ? 'Company' : 'Companies', companies, 'building', 'kind', 'company', note]],
    [...counts('license', LICENSES), ...counts('pricing', PRICINGS)],
  ];
  $('stats').replaceChildren(...blocks.map((block) => el('div', {}, ...block.map(statButton))));
  paintStats();
  const unknown = tools.filter((t) => !isCompany(t) && (!t.license || !t.pricing)).map((t) => t.name);
  $('not-given').hidden = !unknown.length;
  $('not-given').textContent = `License or price not given for ${new Intl.ListFormat('en-GB').format(unknown)}: add it with Edit, in More options.`;
}
// The same search in this list, removed tools included, where those selected stay in view; it keeps its height, so that the form under it does not move
function findFollowed() {
  const list = $('followed');
  const { value } = $('find-followed');
  const isNarrowed = Boolean(value) || isFiltered();
  if (isNarrowed && !list.style.minHeight) list.style.minHeight = `${list.offsetHeight}px`;
  if (!isNarrowed) list.style.minHeight = '';
  const isFound = finder(value);
  for (const row of list.children) row.hidden = !marked.has(row.tool.id) && !(isFound(row.tool) && (isMarkable(row) ? isKept(row.tool) : !isFiltered()));
  $('no-followed').textContent = isFiltered() ? 'No tool matches these filters.' : 'No tool has this name.';
  $('no-followed').hidden = [...list.children].some((row) => !row.hidden);
  paintFollowed(asking);
}
$('find-followed').oninput = findFollowed;
function fillManager() {
  const rows = tools.map((t) => {
    const count = entries.filter((e) => toolsOf(e).includes(t.id)).length;
    const edit = el('button', { type: 'button', className: 'remove edit', title: `Edit ${t.name}` }, icon('edit'), el('span', { textContent: 'Edit' }));
    edit.setAttribute('aria-label', `Edit ${t.name}`);
    edit.onclick = () => startEdit(t.id);
    const remove = el('button', { type: 'button', className: 'remove' }, icon('delete'), 'Remove');
    const row = toolRow(t, `${count} pieces of news`, edit, remove, 'Remove it?', () => change(`Removing ${t.name}…`, () => ask('DELETE', `/api/tools/${t.id}`), (a) => `${a.name} removed.`));
    const box = el('input', { type: 'checkbox' });
    box.setAttribute('aria-label', `Select ${t.name}`);
    box.onchange = () => {
      if (box.checked) marked.add(t.id);
      else marked.delete(t.id);
      paintFollowed();
    };
    row.prepend(box);
    // Its license and its price, side by side under its news, with the icons of the numbers above; the company behind it, when there is one, is beside its name
    const dates = foundedOf(t);
    const founded = dates[0]?.[1].slice(0, 4);
    const tags = [isCompany(t) && ['Company', 'building'], isCompany(t) && founded && [`Founded in ${founded}`, 'calendar_ltr'], ...[[LICENSES, t.license], [PRICINGS, t.pricing]].map(([names, value]) => value && [names[value], STAT_ICONS[value]])].filter(Boolean);
    if (t.company?.name && !isCompany(t) && !t.company.isCoin && !t.company.coins) row.querySelector('strong').after(el('span', { className: 'maker' }, icon('building'), ...(founded ? [dates.map(([name, date]) => `${name || t.company.name} (${date.slice(0, 4)})`).join(', ')] : [t.company.name])));
    const maker = row.querySelector('.maker');
    const [created, its = created] = countriesOf(t);
    // Two countries: the one of the company is beside it, the one of the tool beside who created it (Guido van Rossum), or else beside its name
    if (maker && its !== created && !t.creators?.[t.name]) row.querySelector('strong').after(...flag(created, `, where ${t.name} was created`));
    (maker ?? row.querySelector('strong')).after(...flag(its));
    row.querySelector('strong').parentElement.append(...peopleOf(t));
    if (tags.length) row.querySelector('strong').parentElement.append(el('small', { className: 'tags' }, ...tags.map(([name, glyph]) => el('span', {}, icon(glyph), name))));
    return row;
  });
  $('followed').replaceChildren(...rows);
  showStats();
  paintFollowed();
  void showRemoved();
}
// The tools removed on this computer, under the others: one click follows them again, as they were.
// Those added here can also be forgotten; those of tools.json always stay
async function showRemoved() {
  const { removed = [] } = await ask('GET', '/api/tools').catch(() => ({}));
  $('followed').querySelectorAll('.removed').forEach((row) => row.remove());
  $('followed').append(...removed.map((t) => {
    const restore = el('button', { type: 'button', className: 'remove restore' }, icon('add'), 'Add back');
    restore.onclick = () => change(`Reading the news of ${t.name}: it can take a minute\u2026`, () => ask('POST', `/api/tools/${t.id}/restore`), (a) => `${a.name} is followed again.`);
    const forget = el('button', { type: 'button', className: 'remove', title: 'Forget it for good, with its settings' }, icon('delete'), 'Forget');
    const row = toolRow(t, 'Removed', restore, forget, 'Forget it for good?', async () => {
      try {
        await ask('DELETE', `/api/removed/${t.id}`);
        working(`${t.name} forgotten.`, 'good');
        row.remove();
      } catch (error) {
        working(error.message, 'bad');
      }
    });
    row.classList.add('removed');
    if (!t.own) {
      forget.remove();
      restore.classList.add('alone');
    }
    return row;
  }));
  findFollowed();
}
// The page of a repository on GitHub, and of a feed on Feedly (a browser shows the feed itself as code); none while the field is not complete
const PAGES = {
  repo(value) {
    const repo = value.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, '');
    return /^[\w.-]+\/[\w.-]+$/.test(repo) ? `https://github.com/${repo}` : '';
  },
  feed(value) {
    const url = URL.canParse(value.trim()) ? new URL(value.trim()) : null;
    return ['http:', 'https:'].includes(url?.protocol) ? `https://feedly.com/i/subscription/${encodeURIComponent(['feed', url.href].join('/'))}` : '';
  },
};
function linkFields() {
  for (const [field, pageOf] of Object.entries(PAGES)) {
    const page = pageOf($(field).value);
    $(`${field}-open`).hidden = !page;
    if (page) $(`${field}-open`).href = page;
  }
}
for (const field of Object.keys(PAGES)) $(field).oninput = linkFields;
// The buttons that find the repository and the feed from the name of the tool
const big = (n) => (n >= 1000 ? `${Math.round(n / 100) / 10}k` : String(n));
const FINDERS = {
  // The most starred repositories with the name, those of the official account first (nodejs/node, python/cpython)
  async repo(name) {
    const word = simple(name).replace(/[^a-z0-9]+/g, '');
    const query = encodeURIComponent(`${word || name} in:name`);
    const res = await fetch(`https://api.github.com/search/repositories?per_page=10&sort=stars&q=${query}`, { headers: { accept: 'application/vnd.github+json' } });
    if (res.status === 403 || res.status === 429) throw new Error('GitHub refuses more searches for now: try again in a minute.');
    if (!res.ok) throw new Error(`GitHub answered ${res.status}: try again later.`);
    const official = (r) => (r.owner.login.toLowerCase().replace(/[^a-z0-9]/g, '') === word ? 0 : 1);
    const items = (await res.json()).items.map((r, i) => ({ r, i })).sort((a, b) => official(a.r) - official(b.r) || a.i - b.i).slice(0, 5);
    return items.map(({ r }) => ({ value: r.full_name, title: r.full_name, side: `${big(r.stargazers_count)} stars`, note: r.description ?? '' }));
  },
  // Feedly does not let a page of another site search it: the app asks it
  // Feedly finds "nodejs" but not "Node.js": the name is tried as typed, then without its signs
  async feed(name) {
    const word = simple(name).replace(/[^a-z0-9]+/g, '');
    let results = [];
    for (const query of [...new Set([name, word])].filter(Boolean)) {
      const res = await fetch(`/api/feeds?q=${encodeURIComponent(query)}`);
      if (!res.ok) throw new Error(`Feedly answered ${res.status}: try again later.`);
      results = (await res.json()).results ?? [];
      if (results.length) break;
    }
    return results.filter((f) => f.feedId?.startsWith('feed/')).map((f) => ({
      value: f.feedId.slice(5), title: f.title ?? f.feedId.slice(5), side: `${big(f.subscribers ?? 0)} readers`, note: f.feedId.slice(5),
    }));
  },
};
// The name is the only field that must be filled: without it, its field says so and nothing is sent
function nameGiven() {
  const name = $('name').value.trim();
  $('name').setAttribute('aria-invalid', String(!name));
  $('name-error').textContent = name ? '' : 'Give the name of the tool first.';
  if (!name) $('name').focus();
  return name;
}
// Names proposed while one is typed, with their logo: the one chosen also gives its site and its SIREN
let chosen = null;
let typing = 0;
const closeNames = () => { typing += 1; $('names').hidden = true; };
function nameRow(found) {
  const isFollowed = tools.some((t) => simple(t.name) === simple(found.name));
  const initial = found.name.replace(/[^\p{L}\p{N}]/gu, '').charAt(0).toUpperCase();
  const picture = logo({ id: 'proposed', name: initial, logo: found.site && `https://icons.duckduckgo.com/ip3/${new URL(found.site).host}.ico` });
  const pick = el('button', { type: 'button' }, picture, el('strong', { textContent: found.name }), el('span', { textContent: isFollowed ? 'Already followed' : '' }), el('small', { textContent: found.note }));
  // A company of the French register comes without its site: its logo takes the place of its initial once it is found
  if (!found.site && found.siren) {
    const its = encodeURIComponent(`${found.siren} ${found.name}`);
    ask('GET', `/api/icon?q=${its}`).then(({ icon: address }) => {
      if (address) picture.replaceWith(logo({ id: 'proposed', name: initial, logo: address }));
    }).catch(() => {});
  }
  pick.onclick = () => {
    $('name').value = found.name;
    $('siren').value = found.siren ? spaced(found.siren) : '';
    chosen = found;
    closeNames();
    nameGiven();
    $('name').focus();
  };
  return el('li', {}, pick);
}
async function proposeNames() {
  closeNames();
  const words = $('name').value.trim();
  // The SIREN of a name chosen before goes away with it
  if (chosen && words !== chosen.name) {
    if (chosen.siren && $('siren').value === spaced(chosen.siren)) $('siren').value = '';
    chosen = null;
  }
  if (editing || chosen || words.length < 2) return;
  const turn = typing;
  // Nothing is asked before a pause in the typing
  await new Promise((resolve) => { setTimeout(resolve, 300); });
  if (turn !== typing) return;
  const { names } = await ask('GET', `/api/names?q=${encodeURIComponent(words)}`).catch(() => ({ names: [] }));
  if (turn !== typing || !names.length) return;
  $('names').replaceChildren(...names.map(nameRow));
  $('names').hidden = false;
}
$('name').oninput = () => {
  if ($('name').value.trim()) nameGiven();
  void proposeNames();
};
const nameField = document.querySelector('.names');
nameField.addEventListener('focusout', (event) => { if (!nameField.contains(event.relatedTarget)) closeNames(); });
// The arrows go through the names, Escape closes them and not the window
nameField.addEventListener('keydown', (event) => {
  if ($('names').hidden) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    closeNames();
    $('name').focus();
  }
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (!step) return;
  event.preventDefault();
  const places = [$('name'), ...$('names').querySelectorAll('button')];
  places.at((places.indexOf(document.activeElement) + step) % places.length).focus();
});
for (const button of document.querySelectorAll('[data-find]')) {
  const field = button.dataset.find;
  const list = $(`${field}-found`);
  const say = (text, bad) => list.replaceChildren(el('li', { className: bad ? 'none bad' : 'none', textContent: text }));
  button.onclick = async () => {
    const name = nameGiven();
    if (!name) return;
    say(`Searching for ${name}\u2026`);
    try {
      const found = await FINDERS[field](name);
      if (!found.length) return say(`Nothing found for ${name}: try another name, or paste the address yourself.`, true);
      list.replaceChildren(...found.map((f) => {
        const pick = el('button', { type: 'button', title: f.note }, el('strong', { textContent: f.title }), el('span', { textContent: f.side }), el('small', { textContent: f.note }));
        pick.onclick = () => {
          $(field).value = f.value;
          linkFields();
          list.replaceChildren();
          $(field).focus();
        };
        const site = field === 'repo' ? 'GitHub' : 'Feedly';
        const open = el('a', { className: 'open', href: PAGES[field](f.value), target: '_blank', rel: 'noopener', title: `Open on ${site}` }, icon('open'));
        open.setAttribute('aria-label', `Open ${f.title} on ${site}`);
        return el('li', {}, pick, open);
      }));
    } catch (error) {
      say(error instanceof TypeError ? 'The search could not be reached: check the Internet connection.' : error.message, true);
    }
  };
}

$('cancel').onclick = () => { setForm(); working(''); };
function openManager(chosen = []) {
  $('find-followed').value = '';
  marked.clear();
  clearKept();
  $('followed').style.minHeight = '';
  for (const id of chosen) marked.add(id);
  fillManager();
  setForm();
  working('');
  $('manager').showModal();
  paintFollowed(marked.size > 0);
  $('followed').querySelector('li:has(:checked)')?.scrollIntoView({ block: 'nearest' });
}
$('manage').onclick = () => openManager();
// The tools selected on the left are removed from My tools, which asks first
$('remove-tools').onclick = () => openManager(state.tool);
$('close').onclick = () => $('manager').close();
$('add').onsubmit = (event) => {
  event.preventDefault();
  if (!nameGiven()) return;
  closeNames();
  const form = Object.fromEntries(new FormData($('add')));
  const missedOf = (a) => (a.failed.length ? ` ${a.failed.join(' and ')} could not be read.` : '');
  const reading = `Reading the news of ${form.name.trim()}: it can take a minute…`;
  const agents = form.agents.split(',');
  if (editing) {
    void change(reading, () => ask('PUT', `/api/tools/${editing.id}`, { ...form, agents }), (a) => `${a.name} changed.${missedOf(a)}`);
    return;
  }
  const done = (a) => {
    const missed = missedOf(a);
    return `${a.name} added with ${a.found} pieces of news.${missed}`;
  };
  const add = (anyway) => change(reading, () => ask('POST', '/api/tools', { name: form.name, repos: [form.repo], feeds: [form.feed], agents, company: form.company, siren: form.siren, duns: form.duns, founded: form.founded, president: form.president, license: form.license, pricing: form.pricing, site: chosen?.site, anyway }), done, () => add(true));
  void add(false);
};
// The buttons that change the tools show only when the app answers
// The page listens to the app: it reloads itself when the page was built again (a tool added
// elsewhere, the news of the day), when the app starts again after it stopped, or when it is started again
let stopped = false;
function showStopped() {
  if (stopped) return;
  stopped = true;
  showUpdating(false);
  if ($('manager').open) $('manager').close();
  $('manage').hidden = true;
  isAppThere = false;
  showModels();
  paintTools();
  const text = el('p', { textContent: 'The app is stopped. The news stay readable here; this page reloads by itself when you double-click Release Tracker on the Desktop.' });
  $('failed').prepend(el('output', { className: 'note stopped' }, icon('checkmark'), text));
}
function watchApp() {
  const source = new EventSource('/api/events');
  source.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (stopped || message.reload || (built !== null && message.built !== built)) {
      // While a tool is added or removed, the page reloads once it shows the answer
      if (!changing) location.reload();
      return;
    }
    if (built === null) {
      $('manage').hidden = false;
      isAppThere = true;
      showModels();
      paintTools();
      $('update').hidden = false;
      $('stop').hidden = false;
    }
    built = message.built;
    showUpdating(Boolean(message.updating));
  };
  // The browser tries again every second: the message shows until the app answers
  source.onerror = () => { if (built !== null) showStopped(); };
}
$('search').oninput = () => { state.words = simple($('search').value).split(/\s+/).filter(Boolean); show(); };
for (const [view, paint] of Object.entries({ saved: showSaved, week: showWeek, models: showModels, deadlines: showDeadlines, companies: showCompanies })) $(`find-${view}`).oninput = paint;
$('clear').onclick = clearFilters;
$('clear-empty').onclick = clearFilters;
// Waits until the app no longer answers, three seconds at most
async function closed() {
  for (let i = 0; i < 20; i += 1) {
    try {
      await fetch('/api/status', { cache: 'no-store' });
    } catch {
      return;
    }
    await new Promise((resolve) => { setTimeout(resolve, 150); });
  }
}
$('update').onclick = () => change('Reading every tool again: it can take a minute…', () => ask('POST', '/api/update'), () => 'The page is up to date.');
$('stop').onclick = async () => {
  try {
    await ask('POST', '/api/stop');
    // Once the port is closed, the tab reloads: the browser shows that the app cannot be reached
    await closed();
    location.reload();
  } catch (error) {
    working(error.message, 'bad');
  }
};
// The notifications of Windows: each box is kept at once
const TOLD = [['model', 'New models'], ['incident', 'Hacks and leaks'], ['security', 'Security fixes'], ['retired', 'Retired'], ['deadline', 'What ends within 7 days'], ['ceo', 'Changes of CEO']];
const boxesOf = (id) => [...$(id).querySelectorAll('input')];
function paintNotify({ on, kinds, muted }) {
  $('notify-on').checked = on;
  $('notify-state').textContent = on ? 'On' : 'Off';
  for (const id of ['notify-kinds', 'notify-tools']) $(id).disabled = !on;
  for (const box of boxesOf('notify-kinds')) box.checked = kinds.includes(box.value);
  for (const box of boxesOf('notify-tools')) box.checked = !muted.includes(box.value);
}
function sayNotify(text, kind) {
  $('notify-work').textContent = text;
  $('notify-work').className = kind;
}
async function saveNotify() {
  const valuesIf = (id, isOn) => boxesOf(id).filter((b) => b.checked === isOn).map((b) => b.value);
  try {
    paintNotify(await ask('PUT', '/api/notify', { on: $('notify-on').checked, kinds: valuesIf('notify-kinds', true), muted: valuesIf('notify-tools', false) }));
    sayNotify('', '');
  } catch (error) {
    sayNotify(error.message, 'bad');
  }
}
// The words to watch, kept as soon as the field is left or Enter is pressed
function paintWords(words) {
  $('watch-words').value = words.join(', ');
  $('watch-count').textContent = words.length || 'None';
  watchWords(words);
  show(true);
}
function sayWords(text, kind) {
  $('watch-work').textContent = text;
  $('watch-work').className = kind;
}
$('watch-words').onchange = async () => {
  try {
    const { words } = await ask('PUT', '/api/words', { words: $('watch-words').value.split(',') });
    paintWords(words);
    const n = entries.filter((e) => e.watched.length).length;
    const pieces = n === 1 ? 'piece' : 'pieces';
    sayWords(words.length ? `Saved: ${n} ${pieces} of news with these words.` : 'No word is watched.', 'good');
  } catch (error) {
    sayWords(error.message, 'bad');
  }
};
async function readNotify() {
  const choices = await ask('GET', '/api/notify').catch(() => null);
  if (!choices) return;
  $('watch').hidden = false;
  paintWords(choices.words);
  if (!choices.isAvailable) return;
  const box = (value, name) => el('label', {}, el('input', { type: 'checkbox', value, onchange: saveNotify }), name);
  $('notify-kinds').append(...TOLD.map(([id, name]) => box(id, name)));
  $('notify-tools').append(...tools.map((t) => box(t.id, t.name)));
  $('notify-on').onchange = saveNotify;
  paintNotify(choices);
  $('notify').hidden = false;
}
$('notify-test').onclick = async () => {
  sayNotify('Sending…', '');
  await ask('POST', '/api/notify/test').then(() => sayNotify('Sent: look at the corner of the screen, or press Windows + N.', 'good'), (error) => sayNotify(error.message, 'bad'));
};
// The start with Windows
function sayComputer(text, kind = '') {
  $('computer-work').textContent = text;
  $('computer-work').className = kind;
}
async function readStartup() {
  const startup = await ask('GET', '/api/startup').catch(() => null);
  if (!startup) return;
  $('computer').hidden = false;
  for (const id of ['startup', 'startup-hint']) $(id).hidden = !startup.canStart;
  $('startup-on').checked = startup.on;
}
$('startup-on').onchange = async () => {
  const box = $('startup-on');
  box.disabled = true;
  try {
    box.checked = (await ask('PUT', '/api/startup', { on: box.checked })).on;
    sayComputer(box.checked ? 'Release Tracker will start with Windows.' : 'Release Tracker will no longer start with Windows.', 'good');
  } catch (error) {
    box.checked = !box.checked;
    sayComputer(error.message, 'bad');
  }
  box.disabled = false;
};
// The user's own data in one file. An import says what the file holds, then asks before it takes the place of what is here
$('export').onclick = async () => {
  try {
    const backup = await ask('GET', '/api/backup');
    download(`release-tracker-${today()}.json`, JSON.stringify(backup, null, 2), 'application/json');
    sayComputer('Exported: the file is in your downloads.', 'good');
  } catch (error) {
    sayComputer(error.message, 'bad');
  }
};
const counted = (n, one, several) => `${n} ${n === 1 ? one : several}`;
function askImport(backup) {
  const parts = [counted(backup.tools?.added?.length ?? 0, 'tool of your own', 'tools of your own'), counted(backup.saved?.length ?? 0, 'saved piece of news', 'saved pieces of news'), counted(backup.notify?.words?.length ?? 0, 'word to watch', 'words to watch')];
  sayComputer(`This file of ${fullDay(backup.at)} holds ${new Intl.ListFormat('en-GB').format(parts)}. It takes the place of everything that you have here, which is first kept in before-import.json.`, 'ask');
  const yes = el('button', { type: 'button', className: 'button' }, icon('checkmark'), 'Import it');
  const no = el('button', { type: 'button', className: 'button', onclick: () => sayComputer('') }, icon('dismiss'), 'Cancel');
  yes.onclick = () => {
    sayComputer('');
    void change('Importing, and reading the news of the new tools: it can take a few minutes\u2026', () => ask('PUT', '/api/backup', backup), (a) => `Imported: ${counted(a.tools, 'tool', 'tools')} and ${counted(a.saved, 'saved piece of news', 'saved pieces of news')}.`);
  };
  $('computer-work').append(el('div', { className: 'actions' }, yes, no));
  no.focus();
}
$('import').onclick = () => $('import-file').click();
$('import-file').onchange = async () => {
  const [file] = $('import-file').files;
  // The same file can be chosen again
  const text = await file?.text();
  $('import-file').value = '';
  if (!text) return;
  try {
    const backup = JSON.parse(text);
    if (backup?.app !== 'release-tracker' || Number.isNaN(Date.parse(backup.at))) throw new Error('Not an export');
    askImport(backup);
  } catch {
    sayComputer('This file is not an export of Release Tracker.', 'bad');
  }
};
// The tooltips: the title of an element moves to data-tip, so that the browser does not show its own
const tip = $('tip');
let tipOf = null;
let tipTimer;
function hideTip() {
  clearTimeout(tipTimer);
  tipOf = null;
  if (tip.matches(':popover-open')) tip.hidePopover();
}
function placeTip() {
  if (!tipOf?.isConnected) return hideTip();
  tip.replaceChildren(...(tipOf.tipContent?.() ?? [tipOf.dataset.tip]));
  if (tip.matches(':popover-open')) tip.hidePopover();
  tip.showPopover();
  const at = tipOf.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = tip;
  const { clientWidth } = document.documentElement;
  const middle = at.left + at.width / 2;
  const left = Math.max(8, Math.min(middle - width / 2, clientWidth - width - 8));
  const above = at.bottom + height + 18 > window.innerHeight && at.top > height + 18;
  tip.classList.toggle('above', above);
  tip.style.left = `${left}px`;
  tip.style.top = `${above ? at.top - height - 10 : at.bottom + 10}px`;
  tip.style.setProperty('--arrow', `${Math.max(14, Math.min(middle - left, width - 14))}px`);
}
function showTip(target) {
  const owner = target.closest?.('[title], [data-tip]') ?? null;
  if (owner?.title) {
    owner.dataset.tip = owner.title;
    // The screen readers keep the text, unless it is already the name of the element
    if (owner.title !== (owner.getAttribute('aria-label') ?? owner.alt)) owner.setAttribute('aria-description', owner.title);
    owner.removeAttribute('title');
  }
  if (owner === tipOf) return;
  // From one tooltip to the next, no wait
  const open = tip.matches(':popover-open');
  hideTip();
  if (!owner) return;
  tipOf = owner;
  tipTimer = setTimeout(placeTip, open ? 0 : 350);
}
if (tip.showPopover) {
  document.addEventListener('pointerover', (event) => { if (event.pointerType !== 'touch') showTip(event.target); });
  document.documentElement.addEventListener('pointerleave', hideTip);
  document.addEventListener('focusin', (event) => { if (event.target.matches(':focus-visible')) showTip(event.target); });
  document.addEventListener('focusout', hideTip);
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') hideTip(); });
  document.addEventListener('pointerdown', hideTip);
  // A tooltip still to come takes its place after the scroll
  document.addEventListener('scroll', () => { if (tip.matches(':popover-open')) hideTip(); }, { capture: true, passive: true });
}
$('more').onclick = () => { state.shown += STEP; show(true); };
show();
showView();

if (location.protocol !== 'file:') {
  watchApp();
  void readSaved();
  void readNotify();
  void readStartup();
}
