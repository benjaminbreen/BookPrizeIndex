import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { readBookDetailArtifact } from "./book-detail-artifacts";
import { bookDetailUrl } from "./book-detail-url";

const ENV_KEYS = ["VERCEL_ENV", "VERCEL_PROJECT_PRODUCTION_URL", "VERCEL_URL", "NEXT_PUBLIC_SITE_URL", "VERCEL_DEPLOYMENT_ID", "NEXT_BUILD_ID", "VERCEL_AUTOMATION_BYPASS_SECRET"];

async function withScenario(
  env: Record<string, string>,
  diskFiles: Record<string, unknown>,
  run: (requests: Array<{ url: string; headers: Record<string, string> }>) => Promise<void>,
  respond: (url: string) => Response,
) {
  const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
  const savedFetch = globalThis.fetch;
  const savedCwd = process.cwd();
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "book-details-"));
  const requests: Array<{ url: string; headers: Record<string, string> }> = [];
  try {
    for (const key of ENV_KEYS) delete process.env[key];
    Object.assign(process.env, env);
    for (const [bookId, payload] of Object.entries(diskFiles)) {
      await fs.mkdir(path.join(dir, "public", "book-details"), { recursive: true });
      await fs.writeFile(path.join(dir, "public", "book-details", `${bookId}.json`), JSON.stringify(payload));
    }
    process.chdir(dir);
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      requests.push({ url, headers: { ...(init?.headers as Record<string, string> | undefined) } });
      return respond(url);
    }) as typeof fetch;
    await run(requests);
  } finally {
    process.chdir(savedCwd);
    globalThis.fetch = savedFetch;
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
    await fs.rm(dir, { recursive: true, force: true });
  }
}

const payload = (title: string) => ({ book: { id: "x", title }, appearances: [], stats: {} });

test("reads detail files from disk when they are present", async () => {
  await withScenario({}, { "book-on-disk": payload("On disk") }, async (requests) => {
    const detail = await readBookDetailArtifact("book-on-disk");
    assert.equal(detail?.book.title, "On disk");
    assert.equal(requests.length, 0);
  }, () => new Response("unexpected", { status: 500 }));
});

test("production functions fetch the static file from the production domain, keyed to the deployment", async () => {
  await withScenario(
    {
      VERCEL_ENV: "production",
      VERCEL_PROJECT_PRODUCTION_URL: "bookprizeindex.com",
      VERCEL_URL: "deploy-abc.vercel.app",
      VERCEL_DEPLOYMENT_ID: "dpl_123",
    },
    {},
    async (requests) => {
      const detail = await readBookDetailArtifact("book-from-cdn");
      assert.equal(detail?.book.title, "From CDN");
      assert.equal(requests[0].url, `https://bookprizeindex.com${bookDetailUrl("book-from-cdn")}?v=dpl_123`);
      assert.equal(await readBookDetailArtifact("book-missing"), null);
    },
    (url) => url.includes("book-from-cdn") ? Response.json(payload("From CDN")) : new Response("Not found", { status: 404 }),
  );
});

test("preview deployments try their own URL with the bypass header, then the public site", async () => {
  await withScenario(
    {
      VERCEL_ENV: "preview",
      VERCEL_URL: "preview-xyz.vercel.app",
      NEXT_PUBLIC_SITE_URL: "https://bookprizeindex.com/",
      VERCEL_AUTOMATION_BYPASS_SECRET: "secret",
    },
    {},
    async (requests) => {
      const detail = await readBookDetailArtifact("book-preview");
      assert.equal(detail?.book.title, "Public site");
      assert.deepEqual(requests.map((request) => new URL(request.url).origin), ["https://preview-xyz.vercel.app", "https://bookprizeindex.com"]);
      assert.equal(requests[0].headers["x-vercel-protection-bypass"], "secret");
    },
    (url) => url.startsWith("https://preview-xyz") ? new Response("Unauthorized", { status: 401 }) : Response.json(payload("Public site")),
  );
});

test("rejects ids that could escape the detail folder", async () => {
  assert.equal(await readBookDetailArtifact("../secrets"), null);
});
