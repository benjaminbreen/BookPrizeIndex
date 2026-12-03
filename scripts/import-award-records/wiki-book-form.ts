/**
 * Reads a book's literary form from Wikipedia articles, for importers whose
 * source list has no form column (mixed-form prizes such as the Somerset
 * Maugham Award). Every answer comes from article text; nothing is guessed.
 *
 * API
 *
 * - `classifyBookArticle(wikitext, { author? })` -> BookForm | undefined
 *   Pure. Reads the article's infobox (type and `genre`) and the head noun of
 *   the lead's first sentence ("is a 1954 novel", "is a collection of short
 *   stories", "is a memoir", "is a book of poems", "is a play"). Returns a form
 *   only when the signals found agree; film, album, magazine and similar
 *   articles return undefined. With `author`, the article must also name the
 *   author's surname in the first sentence or the infobox `author` field, so an
 *   article about something else with the same title is not used.
 *
 * - `findTitleFormInAuthorArticle(wikitext, title)` -> { form, phrase } | undefined
 *   Pure. Fallback for rows whose title has no article: looks in the author's
 *   article (body text, not the infobox) for the italicised title with a form
 *   noun directly before it ("his first novel, ''Lucky Jim''", "collection of
 *   essays, ''Time of Arrival''") or in an appositive directly after it
 *   ("''Elmet'' (2017), a novel"). A prize name such as "Fiction Prize for
 *   ''X''" does not count. Returns undefined when no mention says the form or
 *   mentions disagree; `phrase` is the words that gave the form.
 *
 * - `wikiLinkTarget(cell)` -> string | undefined
 *   Pure. The article a table cell links to: the first `[[Target|...]]`, or a
 *   `{{sortname}}` template's link (honours `link=`, `nolink=`, `dab=`).
 *
 * - `fetchWikiArticles(targets, options?)` -> Map<target, WikiArticle>
 *   Fetches wikitext for link targets, 50 titles per MediaWiki query, following
 *   redirects. Results are cached in data/cache/wiki-book-form.cache.json
 *   (gitignored), so later runs make no requests for known targets. Pass
 *   `{ refresh: true }` to refetch.
 *
 * - `fetchBookForms(requests, options?)` -> Map<target, BookFormLookup>
 *   Fetches each `{ target, author? }`, then classifies it with
 *   `classifyBookArticle`. A redirect to an article with a different title (for
 *   example a book title that redirects to its author) gives no form, and
 *   `usable: false` tells the caller it may try the author-article fallback.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { cleanText, decodeHtmlEntities, root, slugify } from "./helpers";

export type BookForm = "fiction" | "nonfiction" | "poetry" | "drama";

export type WikiArticle = {
  /** The link target as asked for. */
  target: string;
  /** The article title after normalisation and redirects. */
  title: string;
  url: string;
  missing: boolean;
  /** True when the target redirected to a differently titled article or to a section. */
  redirectedAway: boolean;
  wikitext?: string;
};

export type BookFormLookup = {
  form?: BookForm;
  /** The article the form was read from (or would have been). */
  url?: string;
  /** False when the target has no article of its own (missing, or redirects away). */
  usable: boolean;
};

const CACHE_PATH = path.join(root, "data", "cache", "wiki-book-form.cache.json");
const CACHE_VERSION = 1;
const BATCH_SIZE = 50;

// ---------------------------------------------------------------------------
// Pure classification

const NOT_A_BOOK = /\b(?:film|films|movie|television|tv|album|song|magazine|newspaper|journal|opera|musical|band|video game|game|graphic novel|comics?|manga|anthology series|podcast)\b/i;
const FORM_PATTERNS: Array<[BookForm, RegExp]> = [
  ["nonfiction", /\bnon-?fiction\b|\bmemoirs?\b|\bbiography\b|\bautobiography\b|\btravel (?:book|writing|narrative|literature|memoir)\b|\btravelogue\b|(?<!\balternat(?:e|ive) )(?<!\bcounterfactual )(?<!\bfuture )\bhistory\b|\bessays?\b|\bjournalism\b/i],
  ["fiction", /\bnovels?\b|\bnovellas?\b|\bshort[- ]stor(?:y|ies)\b|\bstory collection\b|\bstories\b|(?<!non-)(?<!non)\bfiction\b/i],
  ["poetry", /\bpoetry\b|\bpoems?\b|\bverse\b/i],
  ["drama", /\bplays?\b|\bdrama\b/i],
];

/** Forms named in a short phrase. More than one means the phrase is ambiguous. */
function formsInPhrase(phrase: string): Set<BookForm> {
  const forms = new Set<BookForm>();
  for (const [form, pattern] of FORM_PATTERNS) if (pattern.test(phrase)) forms.add(form);
  return forms;
}

function singleForm(phrase: string): BookForm | undefined {
  if (NOT_A_BOOK.test(phrase)) return undefined;
  const forms = formsInPhrase(phrase);
  return forms.size === 1 ? [...forms][0] : undefined;
}

export function classifyBookArticle(wikitext: string, options: { author?: string } = {}): BookForm | undefined {
  const text = stripNoise(wikitext);
  const infobox = findInfobox(text);
  const sentence = leadFirstSentence(text);

  if (options.author) {
    const surname = fold(surnameOf(options.author));
    const authorField = fold(plainText(infobox?.fields.get("author") ?? ""));
    const named = new RegExp(`(?<![\\p{L}\\p{N}])${surname.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u");
    if (!surname || !(named.test(fold(sentence)) || named.test(authorField))) return undefined;
  }

  const found = new Set<BookForm>();
  if (infobox) {
    if (/\b(?:film|television|album|song|magazine|newspaper|video game|comic|musical|opera)\b/i.test(infobox.name)) return undefined;
    if (/\bpoe(?:m|try)\b/i.test(infobox.name)) found.add("poetry");
    if (/\bplay\b/i.test(infobox.name)) found.add("drama");
    const genre = plainText(infobox.fields.get("genre") ?? "");
    if (genre) {
      const genreForm = singleForm(genre);
      if (genreForm) found.add(genreForm);
      else if (formsInPhrase(genre).size > 1) return undefined;
    }
  }
  const head = leadHeadPhrase(sentence);
  if (head !== undefined) {
    if (NOT_A_BOOK.test(head)) return undefined;
    const headForms = formsInPhrase(head);
    if (headForms.size > 1) return undefined;
    for (const form of headForms) found.add(form);
  }
  return found.size === 1 ? [...found][0] : undefined;
}

/** A form noun that ends the words right before a title: "her debut novel ''X''", "collection of essays, ''X''". */
const FORM_NOUN_AT_END = /(?:\bnovels?|\bnovellas?|\bstories|\bstory collection|\bmemoirs?|\bbiography|\bautobiography|\btravel book|\btravelogue|\bessays|\bhistory|\bnon-?fiction(?: book| work)?|\bpoems|\bpoetry collection|\bcollection of poetry|\bplay)$/i;

export function findTitleFormInAuthorArticle(wikitext: string, title: string): { form: BookForm; phrase: string } | undefined {
  const text = italicText(stripNoise(wikitext));
  const wanted = fold(title);
  if (!wanted) return undefined;
  const found = new Map<BookForm, string>();
  let ambiguous = false;
  const italic = /''(.+?)''/g;
  let match: RegExpExecArray | null;
  while ((match = italic.exec(text))) {
    if (fold(match[1]) !== wanted) continue;
    const phrases: string[] = [];
    // The words right before the title, back to the previous italic title or sentence break.
    let before = text.slice(Math.max(0, match.index - 80), match.index);
    if (match.index > 80) before = before.replace(/^\S*\s/, ""); // drop a cut-off first word
    const lastItalic = before.lastIndexOf("''");
    if (lastItalic >= 0) before = before.slice(lastItalic + 2);
    const lastBreak = Math.max(before.lastIndexOf(". "), before.lastIndexOf("; "), before.lastIndexOf("\n"));
    if (lastBreak >= 0) before = before.slice(lastBreak + 2);
    before = before.replace(/\s+/g, " ").trim().replace(/(?:\s*,|\s+(?:called|entitled|titled|named))+$/i, "").trim();
    if (FORM_NOUN_AT_END.test(before)) phrases.push(before.split(" ").slice(-5).join(" "));
    // An appositive straight after it: "''Title'' (1954), a novel about ..."
    const after = text.slice(match.index + match[0].length, match.index + match[0].length + 80);
    const appositive = after.match(/^\s*(?:\([^)]*\))?\s*,\s*((?:a|an|his|her|their|the)\s[^,;.'(]{0,60})/i)?.[1];
    if (appositive) phrases.push(appositive.split(/\s+(?:by|about|which|that|in|set|published|written)\b/)[0].trim().split(" ").slice(0, 6).join(" "));
    for (const phrase of phrases) {
      if (NOT_A_BOOK.test(phrase)) { ambiguous = true; continue; }
      const forms = formsInPhrase(phrase);
      if (forms.size > 1) ambiguous = true;
      else for (const form of forms) if (!found.has(form)) found.set(form, phrase);
    }
  }
  if (ambiguous || found.size !== 1) return undefined;
  const [[form, phrase]] = [...found];
  return { form, phrase };
}

export function wikiLinkTarget(cell: string): string | undefined {
  const link = cell.match(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/);
  if (link) return cleanText(link[1]);
  const sortname = cell.match(/\{\{\s*[Ss]ortname\s*\|([^{}]*)\}\}/);
  if (!sortname) return undefined;
  const params = new Map<string, string>();
  const positional: string[] = [];
  for (const part of sortname[1].split("|")) {
    const eq = part.indexOf("=");
    if (eq > 0) params.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
    else positional.push(part.trim());
  }
  if (params.get("nolink")) return undefined;
  if (params.get("link")) return cleanText(params.get("link")!);
  if (params.has("1") && params.has("2")) return cleanText(`${params.get("1")} ${params.get("2")}`);
  const first = params.get("first") ?? positional[0] ?? "";
  const last = params.get("last") ?? positional[1] ?? "";
  if (positional[2]) return cleanText(positional[2]);
  const name = cleanText(`${first} ${last}`);
  if (!name) return undefined;
  return params.get("dab") ? `${name} (${params.get("dab")})` : name;
}

// ---------------------------------------------------------------------------
// Wikitext helpers (pure)

function stripNoise(wikitext: string) {
  return wikitext
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref\b[^>]*\/>/gi, "")
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, "");
}

/** Removes balanced `{{...}}` templates (and `[[File:...]]` blocks), keeping everything else. */
function removeTemplates(input: string) {
  let out = "";
  let depth = 0;
  for (let i = 0; i < input.length; i += 1) {
    const pair = input.slice(i, i + 2);
    if (pair === "{{") { depth += 1; i += 1; continue; }
    if (pair === "}}" && depth > 0) { depth -= 1; i += 1; continue; }
    if (depth === 0) out += input[i];
  }
  return removeFileLinks(out);
}

function removeFileLinks(input: string) {
  let result = input;
  for (let guard = 0; guard < 200; guard += 1) {
    const start = result.search(/\[\[\s*(?:File|Image):/i);
    if (start === -1) break;
    let depth = 0;
    let end = -1;
    for (let i = start; i < result.length - 1; i += 1) {
      const pair = result.slice(i, i + 2);
      if (pair === "[[") { depth += 1; i += 1; }
      else if (pair === "]]") { depth -= 1; i += 1; if (depth === 0) { end = i + 1; break; } }
    }
    if (end === -1) break;
    result = result.slice(0, start) + result.slice(end);
  }
  return result;
}

function findInfobox(text: string): { name: string; fields: Map<string, string> } | undefined {
  const start = text.search(/\{\{\s*Infobox\b/i);
  if (start === -1) return undefined;
  let depth = 0;
  let end = text.length;
  for (let i = start; i < text.length - 1; i += 1) {
    const pair = text.slice(i, i + 2);
    if (pair === "{{") { depth += 1; i += 1; }
    else if (pair === "}}") { depth -= 1; i += 1; if (depth === 0) { end = i + 1; break; } }
  }
  const body = text.slice(start + 2, end - 2);
  // Split on top-level pipes only.
  const parts: string[] = [];
  let level = 0;
  let current = "";
  for (let i = 0; i < body.length; i += 1) {
    const pair = body.slice(i, i + 2);
    if (pair === "{{" || pair === "[[") { level += 1; current += pair; i += 1; continue; }
    if ((pair === "}}" || pair === "]]") && level > 0) { level -= 1; current += pair; i += 1; continue; }
    if (body[i] === "|" && level === 0) { parts.push(current); current = ""; continue; }
    current += body[i];
  }
  parts.push(current);
  const name = cleanText(parts.shift() ?? "");
  const fields = new Map<string, string>();
  for (const part of parts) {
    const eq = part.indexOf("=");
    if (eq > 0) fields.set(part.slice(0, eq).trim().toLowerCase(), part.slice(eq + 1).trim());
  }
  return { name, fields };
}

function plainText(input: string) {
  return cleanText(
    decodeHtmlEntities(removeTemplates(input))
      .replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, "$1")
      .replace(/\[\[([^\]]+)\]\]/g, "$1")
      .replace(/\[https?:\/\/[^\s\]]+\s+([^\]]+)\]/g, "$1")
      .replace(/<[^>]+>/g, " ")
      .replace(/'{2,}/g, ""),
  );
}

/** Plain text that keeps `''italic''` markers so titles can be found. */
function italicText(input: string) {
  return decodeHtmlEntities(removeTemplates(input))
    .replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, "$1")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/'''''/g, "''")
    .replace(/'''/g, "")
    .replace(/[ \t]+/g, " ");
}

/** The first sentence of the lead, with the bolded subject replaced by "SUBJECT". */
export function leadFirstSentence(wikitext: string) {
  const body = removeTemplates(stripNoise(wikitext));
  const headingAt = body.search(/^==[^=]/m);
  const lead = headingAt === -1 ? body : body.slice(0, headingAt);
  const paragraph = lead
    .replace(/\{\|[\s\S]*?\|\}/g, "")
    .replace(/'''''(.+?)'''''|'''(.+?)'''/g, " SUBJECT ")
    .split(/\n\s*\n/)
    .map((block) => plainText(block))
    .find((block) => /\b(?:is|was|are|were)\b/.test(block));
  if (!paragraph) return "";
  const enders = /[.!?](?=\s+["“'(]?[A-Z]|\s*$)/g;
  let match: RegExpExecArray | null;
  while ((match = enders.exec(paragraph))) {
    const word = paragraph.slice(0, match.index).split(/\s+/).pop() ?? "";
    if (/^(?:[A-Z]|[A-Z]\.[A-Z]|Mr|Mrs|Ms|Dr|St|Jr|Sr|Vol|No|vs|c|ca)$/.test(word)) continue;
    return paragraph.slice(0, match.index + 1);
  }
  return paragraph;
}

/** The noun phrase after the first "is a/an/the", cut at "by", a comma, "about", etc. */
function leadHeadPhrase(sentence: string) {
  const copula = sentence.match(/\b(?:is|was|are|were)\s+(?:(?:a|an|the)\s+)?/);
  if (!copula || copula.index === undefined) return undefined;
  const rest = sentence.slice(copula.index + copula[0].length);
  const cut = rest.search(/\s(?:by|written|published|that|which|who|whose|about|set|directed|based|from|following|telling|in which|for|with|on|and\s+the)\b|[,;:(.]/);
  const phrase = (cut === -1 ? rest : rest.slice(0, cut)).split(/\s+/).slice(0, 8).join(" ");
  return phrase;
}

function surnameOf(author: string) {
  const parts = author.replace(/\(.*?\)/g, "").trim().split(/\s+/);
  return parts[parts.length - 1] ?? "";
}

function fold(input: string) {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[‘’`´]/g, "'")
    .replace(/[“”]/g, "\"")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

// ---------------------------------------------------------------------------
// Fetching and cache

type CacheFile = { version: number; articles: Record<string, WikiArticle> };

async function readCache(cachePath: string): Promise<Record<string, WikiArticle>> {
  try {
    const parsed = JSON.parse(await fs.readFile(cachePath, "utf8")) as CacheFile;
    return parsed.version === CACHE_VERSION ? parsed.articles : {};
  } catch {
    return {};
  }
}

async function writeCache(cachePath: string, fresh: Record<string, WikiArticle>) {
  // Re-read before writing so runs from other importers are not lost.
  const merged = { ...(await readCache(cachePath)), ...fresh };
  await fs.mkdir(path.dirname(cachePath), { recursive: true });
  const tmp = `${cachePath}.${process.pid}.tmp`;
  await fs.writeFile(tmp, `${JSON.stringify({ version: CACHE_VERSION, articles: merged } satisfies CacheFile)}\n`);
  await fs.rename(tmp, cachePath);
}

export function wikipediaUrl(title: string) {
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, "_")).replace(/%2F/g, "/").replace(/%3A/g, ":")}`;
}

function sameWork(target: string, title: string) {
  const strip = (value: string) => slugify(value.replace(/\s*\([^)]*\)\s*$/, "").replace(/^(?:the|a|an)\s+/i, ""));
  const a = strip(target);
  const b = strip(title);
  return Boolean(a && b) && (a === b || a.startsWith(`${b}-`) || b.startsWith(`${a}-`));
}

type ApiResponse = {
  continue?: Record<string, string>;
  query?: {
    normalized?: Array<{ from: string; to: string }>;
    redirects?: Array<{ from: string; to: string; tofragment?: string }>;
    pages?: Array<{ title: string; missing?: boolean; invalid?: boolean; revisions?: Array<{ slots?: { main?: { content?: string } } }> }>;
  };
};

async function queryBatch(titles: string[]) {
  const normalized = new Map<string, string>();
  const redirects = new Map<string, { to: string; fragment?: string }>();
  const pages = new Map<string, { missing: boolean; wikitext?: string }>();
  let cont: Record<string, string> | undefined = {};
  for (let guard = 0; cont && guard < 20; guard += 1) {
    const params = new URLSearchParams({
      action: "query",
      prop: "revisions",
      rvprop: "content",
      rvslots: "main",
      redirects: "1",
      format: "json",
      formatversion: "2",
      titles: titles.join("|"),
      ...cont,
    });
    let response = await fetchApi(params);
    for (let attempt = 0; response.status === 429 && attempt < 4; attempt += 1) {
      const waitSeconds = Math.min(Number(response.headers.get("retry-after")) || 30, 120);
      await new Promise((resolve) => setTimeout(resolve, (waitSeconds + 1) * 1000));
      response = await fetchApi(params);
    }
    if (!response.ok) throw new Error(`MediaWiki batch request failed: ${response.status} ${response.statusText}`);
    const json = (await response.json()) as ApiResponse;
    for (const entry of json.query?.normalized ?? []) normalized.set(entry.from, entry.to);
    for (const entry of json.query?.redirects ?? []) redirects.set(entry.from, { to: entry.to, fragment: entry.tofragment });
    for (const page of json.query?.pages ?? []) {
      const content = page.revisions?.[0]?.slots?.main?.content;
      const previous = pages.get(page.title);
      pages.set(page.title, { missing: Boolean(page.missing || page.invalid), wikitext: content ?? previous?.wikitext });
    }
    cont = json.continue;
  }
  return { normalized, redirects, pages };
}

function fetchApi(params: URLSearchParams) {
  return fetch(`https://en.wikipedia.org/w/api.php?${params}`, {
    headers: { "User-Agent": "book-prize-index-importer/0.1 (research dataset builder)" },
  });
}

export async function fetchWikiArticles(
  targets: string[],
  options: { refresh?: boolean; cachePath?: string } = {},
): Promise<Map<string, WikiArticle>> {
  const cachePath = options.cachePath ?? CACHE_PATH;
  const cache = options.refresh ? {} : await readCache(cachePath);
  const wanted = [...new Set(targets.map((target) => target.trim()).filter(Boolean))];
  const todo = wanted.filter((target) => !cache[target]);
  const fresh: Record<string, WikiArticle> = {};
  for (let i = 0; i < todo.length; i += BATCH_SIZE) {
    const batch = todo.slice(i, i + BATCH_SIZE);
    const { normalized, redirects, pages } = await queryBatch(batch);
    for (const target of batch) {
      let title = normalized.get(target) ?? target;
      let redirectedAway = false;
      for (let hops = 0; hops < 5 && redirects.has(title); hops += 1) {
        const hop = redirects.get(title)!;
        if (hop.fragment || !sameWork(target, hop.to)) redirectedAway = true;
        title = hop.to;
      }
      const page = pages.get(title);
      fresh[target] = {
        target,
        title,
        url: wikipediaUrl(title),
        missing: !page || page.missing || !page.wikitext,
        redirectedAway,
        ...(page?.wikitext ? { wikitext: page.wikitext } : {}),
      };
    }
  }
  if (Object.keys(fresh).length) await writeCache(cachePath, fresh);
  const result = new Map<string, WikiArticle>();
  for (const target of wanted) result.set(target, fresh[target] ?? cache[target]);
  return result;
}

export async function fetchBookForms(
  requests: Array<{ target: string; author?: string }>,
  options: { refresh?: boolean; cachePath?: string } = {},
): Promise<Map<string, BookFormLookup>> {
  const articles = await fetchWikiArticles(requests.map((request) => request.target), options);
  return bookFormsFromArticles(requests, articles);
}

/** Pure half of `fetchBookForms`, for tests and for callers that already hold the articles. */
export function bookFormsFromArticles(
  requests: Array<{ target: string; author?: string }>,
  articles: Map<string, WikiArticle>,
): Map<string, BookFormLookup> {
  const result = new Map<string, BookFormLookup>();
  for (const request of requests) {
    const article = articles.get(request.target.trim());
    if (!article || article.missing || article.redirectedAway || !article.wikitext) {
      result.set(request.target, { usable: false, ...(article ? { url: article.url } : {}) });
      continue;
    }
    result.set(request.target, {
      usable: true,
      url: article.url,
      form: classifyBookArticle(article.wikitext, { author: request.author }),
    });
  }
  return result;
}
