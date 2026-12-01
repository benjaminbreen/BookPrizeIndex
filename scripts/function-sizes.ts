import fs from "node:fs/promises";
import path from "node:path";

/**
 * Per-function size measurement from a production build.
 *
 * Vercel's 250 MB limit applies to each server function separately, and a
 * function contains whatever Next.js traced for it: its own chunks, the shared
 * chunks it imports (including bundled JSON imports), and any files it reads
 * from disk. `next build` writes that list to a `.nft.json` file beside each
 * route, so summing the files it names gives the function's uncompressed size.
 */

export type FunctionSize = {
  route: string;
  bytes: number;
  /** Bytes grouped by where they come from, largest first. */
  groups: Array<{ group: string; bytes: number }>;
};

type NftFile = { files?: string[] };

async function findNftFiles(dir: string, acc: string[] = []): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) await findNftFiles(fullPath, acc);
    else if (entry.isFile() && entry.name.endsWith(".nft.json")) acc.push(fullPath);
  }
  return acc;
}

/** Name the source of a traced file so a report says what to move, not just how big it is. */
export function groupForTracedFile(relativePath: string): string {
  const normalized = relativePath.split(path.sep).join("/");
  if (normalized.startsWith("data/public/book-details/")) return "data/public/book-details/";
  if (normalized.startsWith("public/book-details/")) return "public/book-details/";
  if (normalized.startsWith("node_modules/")) return "node_modules";
  if (normalized.startsWith(".next/")) return ".next chunks (includes bundled JSON imports)";
  return normalized;
}

/**
 * Measure every server function in `<projectRoot>/.next/server`. Returns null
 * when there is no production build to measure.
 */
export async function measureFunctionSizes(projectRoot: string): Promise<FunctionSize[] | null> {
  const serverDir = path.join(projectRoot, ".next", "server");
  const nftFiles = (await Promise.all(["app", "pages"].map((dir) => findNftFiles(path.join(serverDir, dir))))).flat();
  if (!nftFiles.length) return null;

  const sizeCache = new Map<string, Promise<number>>();
  const sizeOf = (filePath: string) => {
    let pending = sizeCache.get(filePath);
    if (!pending) {
      pending = fs.stat(filePath).then((stat) => (stat.isFile() ? stat.size : 0), () => 0);
      sizeCache.set(filePath, pending);
    }
    return pending;
  };

  const results: FunctionSize[] = [];
  for (const nftPath of nftFiles) {
    const parsed = JSON.parse(await fs.readFile(nftPath, "utf8")) as NftFile;
    const baseDir = path.dirname(nftPath);
    const ownFile = nftPath.replace(/\.nft\.json$/, "");
    const tracedFiles = [...new Set([ownFile, ...(parsed.files ?? []).map((file) => path.resolve(baseDir, file))])];
    const sizes = await Promise.all(tracedFiles.map(sizeOf));

    const groups = new Map<string, number>();
    let bytes = 0;
    tracedFiles.forEach((filePath, index) => {
      bytes += sizes[index];
      const group = groupForTracedFile(path.relative(projectRoot, filePath));
      groups.set(group, (groups.get(group) ?? 0) + sizes[index]);
    });

    results.push({
      route: path.relative(serverDir, ownFile).split(path.sep).join("/"),
      bytes,
      groups: [...groups.entries()]
        .map(([group, groupBytes]) => ({ group, bytes: groupBytes }))
        .sort((a, b) => b.bytes - a.bytes),
    });
  }

  return results.sort((a, b) => b.bytes - a.bytes || a.route.localeCompare(b.route));
}
