// The words to watch: shared by the app, for the notifications, and by the page, where build.mjs copies this file as words.js
const MOST = 20;
const plain = (s) => s.toLowerCase().normalize('NFD').replaceAll(/[\u0300-\u036f]/g, '').replaceAll('\u2011', '-');

// Each word or group of words once, without the signs around it; throws a sentence for the user
export function cleanWords(list) {
  if (!Array.isArray(list) || list.some((w) => typeof w !== 'string')) throw new Error('Give the words to watch.');
  const words = new Map();
  for (const word of list.map((w) => w.replaceAll(/\s+/g, ' ').trim()).filter(Boolean)) if (!words.has(plain(word))) words.set(plain(word), word);
  const kept = [...words.values()];
  const wrong = kept.find((w) => w.length < 2 || w.length > 40 || !/[\p{L}\p{N}]/u.test(w));
  if (wrong) throw new Error(`${wrong.slice(0, 40)} cannot be watched: give words of 2 to 40 characters, separated by commas.`);
  if (kept.length > MOST) throw new Error(`Give ${MOST} words at most.`);
  return kept;
}

// What finds these words in a text: whole words only, in any case and with or without accents (AI is not in "said")
export function finderOf(words) {
  const tests = words.map((word) => {
    const own = plain(word).replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
    return [word, new RegExp(String.raw`(?<![\p{L}\p{N}])${own}(?![\p{L}\p{N}])`, 'u')];
  });
  return ({ title, summary }) => {
    const text = plain(`${title} ${summary ?? ''}`);
    return tests.filter(([, test]) => test.test(text)).map(([word]) => word);
  };
}
