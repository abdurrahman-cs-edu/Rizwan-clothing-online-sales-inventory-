// City spelling helpers.
// Cities are typed by hand, so the same city appears as "Peshawar", "peshwar", "Peshawer"...
// buildCityIndex() groups spellings that are almost the same and picks the most used
// spelling as the "real" name. It is used for:
//  - suggestions while typing a city (no new spelling mistakes),
//  - a "Did you mean ...?" hint while typing (the user decides; nothing is changed by force),
//  - reports and charts (old spellings are counted under the real city).
// Old orders in the database are NOT changed.

export const toTitleCaseCity = (s) =>
  String(s || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());

const cityKey = (s) => String(s || '').toLowerCase().replace(/[^a-z]/g, '');

function editDistance(a, b) {
  if (a === b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

// Two city keys are "the same city" only when it is clearly a small typo:
// - same first letter (Chakdara is never Shadara),
// - one letter different (peshwar -> Peshawar, kohaat -> Kohat, mingorah -> Mingora),
// - two letters only for long names that also start with the same two letters.
// A genuinely new city is saved as typed.
function sameCity(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const shortest = Math.min(a.length, b.length);
  if (shortest < 4) return false; // too short to guess (e.g. "Dir")
  if (a[0] !== b[0]) return false;
  const d = editDistance(a, b);
  if (d <= 1) return true;
  return d === 2 && shortest >= 9 && a.slice(0, 2) === b.slice(0, 2);
}

// names: city strings (repeats allowed; each repeat counts as one use).
// preferred: known correct spellings (e.g. from postex_city_codes); they win their group.
export function buildCityIndex(names = [], preferred = []) {
  const counts = new Map(); // title-case spelling -> uses
  const add = (n, w) => {
    const t = toTitleCaseCity(n);
    if (!t || !cityKey(t)) return;
    counts.set(t, (counts.get(t) || 0) + w);
  };
  preferred.forEach((n) => add(n, 100000));
  names.forEach((n) => add(n, 1));

  // Most used spellings first, so they become the canonical name of their group.
  const spellings = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const groups = []; // { name, key, uses }
  const canonicalOf = new Map(); // key -> canonical name

  spellings.forEach(([spelling, uses]) => {
    const k = cityKey(spelling);
    const group = groups.find((g) => sameCity(g.key, k));
    if (group) {
      group.uses += uses % 100000;
      canonicalOf.set(k, group.name);
    } else {
      groups.push({ name: spelling, key: k, uses: uses % 100000 });
      canonicalOf.set(k, spelling);
    }
  });

  const canonical = (name) => {
    const t = toTitleCaseCity(name);
    const k = cityKey(t);
    if (!k) return '';
    if (canonicalOf.has(k)) return canonicalOf.get(k);
    const group = groups.find((g) => sameCity(g.key, k));
    return group ? group.name : t;
  };

  // Saving: never change the city to a different one. Only fix capital letters / spaces,
  // or use the known spelling when the letters are exactly the same ("PESHAWAR" -> "Peshawar").
  const exact = (name) => {
    const t = toTitleCaseCity(name);
    const k = cityKey(t);
    if (!k) return '';
    const g = groups.find((x) => x.key === k);
    return g ? g.name : t;
  };

  // Typing: a friendly "Did you mean ...?" (the user decides). Looser than canonical().
  const suggest = (name) => {
    const k = cityKey(name);
    if (k.length < 4 || groups.some((x) => x.key === k)) return null;
    let best = null;
    groups.forEach((g) => {
      if (Math.min(g.key.length, k.length) < 4) return;
      const d = editDistance(g.key, k);
      const limit = Math.min(g.key.length, k.length) >= 7 ? 2 : 1;
      if (d <= limit && (!best || d < best.d || (d === best.d && g.uses > best.uses))) best = { name: g.name, d, uses: g.uses };
    });
    return best ? best.name : null;
  };

  return {
    canonical,
    exact,
    suggest,
    list: groups.sort((a, b) => b.uses - a.uses).map((g) => g.name),
  };
}
