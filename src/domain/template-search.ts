import type { CatalogueCard } from "./product-catalogue.ts";
type SearchEntry = { id: string; headings: string[]; primary: string[]; secondary: string[]; related: readonly string[]; order: number };
type SearchResult<T> = { matches: T[]; related: T[] };

const relatedTerms: readonly { query: readonly string[]; ids: readonly string[] }[] = [
  { query: ["marriage", "wedding"], ids: ["TPL-EVT-002", "TPL-CAT-002", "TPL-EVENT-002"] },
  { query: ["property maintenance"], ids: ["TPL-HAND-001", "TPL-LAND-001"] },
  { query: ["tenancy handover", "rental turnover"], ids: ["TPL-MOVC-002", "TPL-MOVC-001"] },
  { query: ["home renovation"], ids: ["TPL-PAINT-002", "TPL-FLOOR-002"] },
  { query: ["industrial clearance"], ids: ["TPL-JUNK-002"] },
];

export function normalizeTemplateSearch(value: string) {
  return value.slice(0, 240).normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function terms(values: readonly string[]) {
  return [...new Set(values.map(normalizeTemplateSearch).filter(Boolean))];
}

function matchesWord(token: string, word: string) {
  return token === word || (token.length >= 3 && word.startsWith(token));
}

function searchIndex(items: readonly CatalogueCard[]): SearchEntry[] {
  return items.map(({ search, id, title, name, description }, order) => ({
    id, order, headings: terms([title, name, search.normalizedName]), primary: terms(search.services),
    secondary: terms([...search.aliases, description]),
    related: search.related,
  }));
}

function directScore(entry: SearchEntry, query: string) {
  if (entry.headings[0] === query) return 110;
  if (entry.headings.includes(query)) return 105;
  if (entry.primary.includes(query)) return 100;
  if (entry.secondary.includes(query)) return 95;
  const tokens = query.split(" ");
  for (const [list, score] of [[entry.headings, 85], [entry.primary, 75], [entry.secondary, 65]] as const) {
    if (list.some((phrase) => phrase.startsWith(query))) return score + 4;
    if (list.some((phrase) => {
      const words = phrase.split(" ");
      return tokens.every((token) => words.some((word) => matchesWord(token, word)));
    })) return score;
  }
  return 0;
}

function editDistance(a: string, b: string, limit: number) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let beforeBefore: number[] = [];
  let before = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(row[j - 1] + 1, before[j] + 1, before[j - 1] + Number(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], beforeBefore[j - 2] + 1);
    }
    beforeBefore = before;
    before = row;
  }
  return before[b.length];
}

function typoScore(entry: SearchEntry, query: string) {
  const tokens = query.split(" ");
  if (tokens.length > 4 || tokens.some((word) => word.length > 28) || !tokens.some((word) => word.length >= 5)) return 0;
  function score(list: string[]) {
    const candidates = list.flatMap((phrase) => {
      const words = phrase.split(" ");
      if (tokens.length > words.length) return [];
      const distances = tokens.map((token) => {
        if (words.some((word) => matchesWord(token, word))) return 0;
        const limit = token.length >= 9 ? 2 : token.length >= 5 ? 1 : 0;
        return Math.min(...words.map((word) => editDistance(token, word, limit)).filter((distance) => distance <= limit));
      });
      const distance = distances.reduce((sum, item) => sum + item, 0);
      return distance > 0 && distance <= 2 ? [distance] : [];
    });
    return Math.min(...candidates);
  }
  const primary = score([...entry.headings, ...entry.primary]);
  const secondary = score(entry.secondary);
  return Number.isFinite(primary) ? 55 - primary : Number.isFinite(secondary) ? 45 - secondary : 0;
}

export function searchOfficialTemplates<T extends CatalogueCard>(items: readonly T[], value: string, catalogue: readonly CatalogueCard[] = items): SearchResult<T> {
  const query = normalizeTemplateSearch(value);
  if (!query) return { matches: [...items], related: [] };
  const index = searchIndex(items);
  const ranked = (scores: (entry: SearchEntry) => number) => index
    .map((entry, position) => ({ item: items[position], order: entry.order, score: scores(entry) }))
    .filter(({ score }) => score > 0).sort((a, b) => b.score - a.score || a.order - b.order).map(({ item }) => item);
  const matches = ranked((entry) => directScore(entry, query));
  if (matches.length) return { matches, related: [] };
  const directButFiltered = (catalogue === items ? index : searchIndex(catalogue)).filter((entry) => directScore(entry, query) >= 95);
  const relatedIds = new Set([
    ...relatedTerms.filter(({ query: synonyms }) => synonyms.includes(query)).flatMap(({ ids }) => ids),
    ...directButFiltered.flatMap(({ related }) => related),
  ]);
  return { matches: [], related: ranked((entry) => Math.max(relatedIds.has(entry.id) ? 70 : 0, typoScore(entry, query))).slice(0, 8) };
}

export function matchesTemplateText(value: string, ...labels: readonly string[]) {
  const query = normalizeTemplateSearch(value);
  if (!query) return true;
  const entries = terms(labels);
  return directScore({ id: "", headings: entries, primary: [], secondary: [], related: [], order: 0 }, query) > 0;
}
