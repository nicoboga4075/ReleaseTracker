// What was done to a company or to its users, as the title of an article says: a hack, a cyberattack, stolen or leaked data.
// A rumor ("GPT-7 leaks") and what is said of security in general ("How to stop ransomware") are left out
const wordsOf = (list) => String.raw`(?<!\p{L})(?:${list.join('|')})(?!\p{L})`;
const LEAKED = ['stolen', 'stole', 'steals?', 'leaked', 'leaks?', 'exposed', 'exposes?'];
const PRIVATE = ['accounts?', 'source code', 'conversations', 'credentials', 'customers?', 'data', 'e-?mails?', 'files', 'keys', 'passwords?', 'records', 'secrets', 'weights'];
const ATTACKS = ['piratée?s?', 'piratages?', 'cyber-?attaques?', 'cyber-?incidents?', 'rançongiciels?'];
const LOST = ['volée?s?', 'dérobée?s?', 'divulguée?s?', 'exposée?s?'];
const HAPPENED = [
  /\bhacked\b|\bhackers?\b.*\b(?:access|breach|claim|hit|leak|steal|stole|target|took)/i,
  /\b(?:data|security|privacy) (?:breach|leak|theft|incident)|\bbreach(?:ed|es)?\b(?! of (?:contract|trust))/i,
  /\bcyber-?\s?attacks?\b|\bransomware\b|\bmalware\b|\bsupply[- ]chain attack/i,
  new RegExp(`${wordsOf(LEAKED)}.*${wordsOf(PRIVATE)}`, 'iu'),
  /\b(?:source code|credentials|data|keys|passwords|records|weights)\b.*\b(?:stolen|leaked|exposed)\b/i,
  /\b(?:stolen|stole|steals?)\b.*\bcode\b|\bcode\b.*\bstolen\b/i,
  new RegExp(wordsOf(ATTACKS), 'iu'),
  /(?<!\p{L})(?:fuites?|vols?) (?:massive |massif )?(?:de|des|du) (?:clés|code|comptes|données|mots de passe|secrets)(?!\p{L})/iu,
  new RegExp(`${wordsOf(['code', 'données', 'comptes', 'mots de passe', 'secrets'])}.*${wordsOf(LOST)}`, 'iu'),
];
const GENERAL_START = ['how', 'comment', 'why', 'pourquoi', 'what is', 'guide'];
const GENERAL = ['against', 'avoid', 'contre', 'defend', 'defending', 'defenders?', 'detect', 'detecting', 'detection', 'éviter', 'fight', 'fighting',
  'prevent', 'preventing', 'prevention', 'protect', 'protecting', 'protection', 'protéger', 'stop', 'stopping'];
const IN_GENERAL = new RegExp(`^${wordsOf(GENERAL_START)}|${wordsOf(GENERAL)}`, 'iu');
export const isIncident = (title) => !IN_GENERAL.test(title) && HAPPENED.some((test) => test.test(title));
