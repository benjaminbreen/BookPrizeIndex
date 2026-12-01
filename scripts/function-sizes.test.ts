import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { groupForTracedFile, measureFunctionSizes } from "./function-sizes";

async function writeFile(filePath: string, bytes: number | string) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, typeof bytes === "string" ? bytes : Buffer.alloc(bytes));
}

test("measureFunctionSizes sums each route's own file and traced files, counting shared files once per route", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "function-sizes-"));
  try {
    const appDir = path.join(root, ".next", "server", "app");
    await writeFile(path.join(root, "data", "public", "book-details", "book-a.json"), 300);
    await writeFile(path.join(root, "data", "public", "book-details", "book-b.json"), 200);
    await writeFile(path.join(root, ".next", "server", "chunks", "catalog.js"), 1000);

    await writeFile(path.join(appDir, "books", "[slug]", "page.js"), 50);
    await writeFile(
      path.join(appDir, "books", "[slug]", "page.js.nft.json"),
      JSON.stringify({
        version: 1,
        files: [
          "../../../chunks/catalog.js",
          "../../../chunks/catalog.js",
          "../../../../../data/public/book-details/book-a.json",
          "../../../../../data/public/book-details/book-b.json",
          "../../../../../missing.json",
        ],
      }),
    );
    await writeFile(path.join(appDir, "about", "page.js"), 10);
    await writeFile(path.join(appDir, "about", "page.js.nft.json"), JSON.stringify({ version: 1, files: [] }));

    const sizes = await measureFunctionSizes(root);
    assert.ok(sizes);
    assert.deepEqual(
      sizes.map((item) => [item.route, item.bytes]),
      [
        ["app/books/[slug]/page.js", 1550],
        ["app/about/page.js", 10],
      ],
    );
    assert.deepEqual(sizes[0].groups.slice(0, 2), [
      { group: ".next chunks (includes bundled JSON imports)", bytes: 1050 },
      { group: "data/public/book-details/", bytes: 500 },
    ]);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("measureFunctionSizes returns null without a production build", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "function-sizes-empty-"));
  try {
    assert.equal(await measureFunctionSizes(root), null);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("groupForTracedFile collapses per-book files into one group", () => {
  assert.equal(groupForTracedFile("data/public/book-details/book-x.json"), "data/public/book-details/");
  assert.equal(groupForTracedFile("public/book-details/book-x.json"), "public/book-details/");
  assert.equal(groupForTracedFile("data/public/browse.json"), "data/public/browse.json");
  assert.equal(groupForTracedFile("node_modules/next/dist/server.js"), "node_modules");
});
