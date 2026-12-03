/**
 * Local page for labelling the subject gold set (sources/gold/subject-sample.json).
 *
 * The page shows each book's title, authors, year, prizes and summary, but not
 * the classifier's current subject, so the labeller is not anchored by it. Each
 * answer is saved straight to sources/gold/subject-labels.json, so the page can
 * be closed and reopened at any point.
 *
 *   npm run gold:label        then open http://127.0.0.1:4317
 */
import fs from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { labelsPath, samplePath, type GoldItem } from "./subject-gold-sample";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const pagePath = path.join(__dirname, "subject-gold-label.html");
const coversDir = path.join(root, "public", "book-covers");
const subjectsPath = path.join(root, "sources", "subjects.json");
const fictionDraftPath = path.join(root, "sources", "gold", "fiction-subjects.draft.json");
const focusPath = path.join(root, "sources", "gold", "subject-focus.json");
const PORT = Number(process.env.PORT ?? 4317);

type SubjectOption = { name: string; description: string };
type LabelsFile = { notes: string; labels: Record<string, Record<string, unknown>> };

const readJson = async <T>(file: string) => JSON.parse(await fs.readFile(file, "utf8")) as T;

async function readLabels(): Promise<LabelsFile> {
  return readJson<LabelsFile>(labelsPath).catch(() => ({
    notes: "Hand labels for the subject gold set, keyed by item key in subject-sample.json. Written by `npm run gold:label`.",
    labels: {},
  }));
}

/** Only what the labeller should see: no current subject, stratum, split or repeat marker. */
function publicItem(item: GoldItem) {
  return {
    key: item.key,
    title: item.title,
    authors: item.authors,
    year: item.year,
    bookType: item.bookType,
    summary: item.summary,
    thumbnailUrl: item.thumbnailUrl,
    awards: item.awards,
  };
}

/** With a focus list (sources/gold/subject-focus.json), only those items are shown, in that order, unless ?all is passed. */
async function state(showAll: boolean) {
  const sample = await readJson<{ items: GoldItem[] }>(samplePath);
  const focus = showAll ? undefined : await readJson<{ keys: string[] }>(focusPath).catch(() => undefined);
  const byKey = new Map(sample.items.map((item) => [item.key, item]));
  const items = focus ? focus.keys.flatMap((key) => byKey.get(key) ?? []) : sample.items;
  const allSubjects = await readJson<Array<SubjectOption & { bookType?: string; fallback?: boolean; id: string }>>(subjectsPath);
  const draft = await readJson<{ subjects: SubjectOption[]; tags?: SubjectOption[] }>(fictionDraftPath);
  const nonfiction = allSubjects
    .filter((subject) => !subject.bookType && subject.id !== "general-nonfiction")
    .map(({ name, description }) => ({ name, description }));
  return { items: items.map(publicItem), subjects: { fiction: draft.subjects, nonfiction, fictionTags: draft.tags ?? [] }, labels: (await readLabels()).labels };
}

let writeQueue = Promise.resolve();

function saveLabel(key: string, label: Record<string, unknown> | null) {
  writeQueue = writeQueue.then(async () => {
    const file = await readLabels();
    if (label) file.labels[key] = { ...label, labeledAt: new Date().toISOString() };
    else delete file.labels[key];
    const sorted = Object.fromEntries(Object.entries(file.labels).sort(([a], [b]) => a.localeCompare(b)));
    const tmp = `${labelsPath}.tmp`;
    await fs.writeFile(tmp, `${JSON.stringify({ ...file, labels: sorted }, null, 2)}\n`);
    await fs.rename(tmp, labelsPath);
  });
  return writeQueue;
}

function send(res: http.ServerResponse, status: number, body: string | Buffer, type = "application/json") {
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    if (req.method === "GET" && url.pathname === "/") return send(res, 200, await fs.readFile(pagePath), "text/html; charset=utf-8");
    if (req.method === "GET" && url.pathname === "/api/state") return send(res, 200, JSON.stringify(await state(url.searchParams.has("all"))));
    if (req.method === "POST" && url.pathname === "/api/labels") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const { key, label } = JSON.parse(body) as { key: string; label: Record<string, unknown> | null };
      const sample = await readJson<{ items: GoldItem[] }>(samplePath);
      if (!sample.items.some((item) => item.key === key)) return send(res, 400, JSON.stringify({ error: `Unknown item ${key}` }));
      await saveLabel(key, label);
      return send(res, 200, JSON.stringify({ ok: true }));
    }
    if (req.method === "GET" && url.pathname.startsWith("/book-covers/")) {
      const file = path.join(coversDir, path.basename(decodeURIComponent(url.pathname)));
      const image = await fs.readFile(file).catch(() => undefined);
      return image ? send(res, 200, image, file.endsWith(".png") ? "image/png" : "image/jpeg") : send(res, 404, "");
    }
    send(res, 404, JSON.stringify({ error: "Not found" }));
  } catch (error) {
    send(res, 500, JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
  }
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Gold-set labelling page: http://127.0.0.1:${PORT}`);
  console.log(`Answers are saved to ${path.relative(root, labelsPath)}`);
});
