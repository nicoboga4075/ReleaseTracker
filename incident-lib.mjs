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
// An attack that failed took nothing, and some titles say that there was none
const FAILED = new RegExp(wordsOf([
  'no (?:breach|cyber-?attack|hack|leak)', 'not (?:a|an|hacked|breached)', 'denies', 'dément', 'rules out', 'attempts?', 'attempted', 'blocked', 'blocks', 'échoue',
  'failed', 'foils?', 'foiled', 'thwarts?', 'thwarted', 'tentatives?', 'tried to', 'unsuccessful',
]), 'iu');
export const isHarmless = (title) => IN_GENERAL.test(title) || FAILED.test(title);
export const isIncident = (title) => !isHarmless(title) && HAPPENED.some((test) => test.test(title));

// The press speaks of many companies in such a title: the one followed must be the victim, or the one that lets the data out, and not
// the one that warns of an attack on others ("Microsoft says hackers hit ConnectWise") nor the maker of a stolen object
const HARM = `(?:breach|hack|leak|ransomware|cyber-?attack|theft|stolen|(?:data|privacy|security) incident|piratage|cyberattaque|fuite|vol de données)`;
const BY_MISTAKE = String.raw`['"\u2018\u201C]?(?:unintentionally|unintentional|mistakenly|accidentally|accidental|erroneously|erroneous)['"\u2019\u201D]?`;
export function incidentsOf(company) {
  const start = String.raw`^(?:[^:]{1,30}: )?${company}(?!\p{L})`;
  const whole = String.raw`(?=$|['\u2019]s |[,.:;]| (?:again|and|by|code|data|for|in|source|systems|through|using|via|with)(?!\p{L}))`;
  return [
    String.raw`${start} (?:acknowledges|admits|apologi[sz]es|confirms|discloses|investigates|investigating|notifies|probes|suffers|confirme|enquête|reconnaît|subit)(?!\p{L}).{0,60}(?<!\p{L})${HARM}`,
    String.raw`${start}.{0,40}(?<!\p{L})${BY_MISTAKE} (?:sent|sending|shared|sharing|exposed|leaked)`,
    String.raw`${start} (?:admits|apologi[sz]es (?:for|after)|discloses) (?:\p{L}+ )?(?:sending|sharing) `,
    String.raw`${start} (?:was |is |has been |gets? |est |a été )?(?:hacked|breached|piratée?)(?=$|[,.:;]| (?:again|by|for|in|par|via)(?!\p{L}))`,
    String.raw`${start} (?:was |is |est |a été )?(?:hit|targeted|touchée?|victime|visée?) (?:by|d['\u2019]une?|de|par) .{0,40}(?:attack|hack|ransom|attaque|pirat|fuite|vol )`,
    String.raw`(?<!\p{L})(?:attackers?|gang|group|guys|hackers?|researchers) .{0,30}(?<!\p{L})(?:break into|breach|breached|broke into|hacked|hacked into|hit|steal|stole|target|targeted) ${company}${whole}`,
    String.raw`(?<!\p{L})${company}(?:['\u2019]s)? (?:AI |customer |source |user ){0,2}(?:code|data|privacy|security) (?:breach|leak|theft)(?! claim)`,
    String.raw`(?<!\p{L})(?:cyber-?attaque|fuite de données|piratage|vol de données)(?!\p{L}).{0,30} (?:chez|contre|de|touche|vise) ${company}(?!\p{L})`,
  ].map((p) => new RegExp(p, 'iu'));
}
