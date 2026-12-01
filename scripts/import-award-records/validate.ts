import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import { isBookType } from "../../lib/book-type";
import { rawAwardRecordsDir, readPrizeRegistry, slugify } from "./helpers";
import { findRawRecordQualityIssues, type RawRecordQualityIssue } from "./quality";

type RawRecordFile = {
  generatedAt?: string;
  metadata?: Record<string, unknown>;
  records?: RawAwardRecord[];
};

export type RegistryValidationIssue = {
  code:
    | "duplicate_prize_id"
    | "duplicate_category_id"
    | "missing_prize_field"
    | "missing_category_field"
    | "empty_prize_categories"
    | "invalid_book_type";
  prizeId: string;
  categoryId?: string;
  message: string;
};

export type UnknownAwardReference = {
  awardId: string;
  count: number;
};

export type UnregisteredCategoryReference = {
  awardId: string;
  categoryId: string;
  categoryName: string;
  count: number;
};

export type RawCorpusValidationResult = {
  totals: {
    records: number;
    awards: number;
    categories: number;
    registeredPrizes: number;
    recordsMissingSourceUrl: number;
    recordsMissingTitle: number;
    recordsMissingAuthors: number;
    duplicateCanonicalKeys: number;
    semanticQualityIssues: number;
    registryIssues: number;
    unknownAwardIds: number;
    unregisteredCategories: number;
    unusedRegisteredPrizes: number;
  };
  byCategory: Array<{
    awardId: string;
    categoryId: string;
    categoryName: string;
    records: number;
    winners: number;
    finalists: number;
    earliestYear: number;
    latestYear: number;
  }>;
  duplicateKeys: Array<{ key: string; count: number }>;
  qualityIssues: RawRecordQualityIssue[];
  registryIssues: RegistryValidationIssue[];
  unknownAwardIds: UnknownAwardReference[];
  unregisteredCategories: UnregisteredCategoryReference[];
  unusedRegisteredPrizes: string[];
  ok: boolean;
};

export function validatePrizeRegistry(prizes: PrizeRegistryEntry[]): RegistryValidationIssue[] {
  const issues: RegistryValidationIssue[] = [];
  const seenPrizeIds = new Set<string>();
  const seenCategoryIds = new Map<string, string>();

  for (const prize of prizes) {
    const prizeId = prize.id?.trim() ?? "";
    if (!prizeId) {
      issues.push({ code: "missing_prize_field", prizeId: "(missing)", message: "Prize entry is missing required `id`." });
      continue;
    }
    if (seenPrizeIds.has(prizeId)) {
      issues.push({ code: "duplicate_prize_id", prizeId, message: `Duplicate prize id "${prizeId}" in sources/prizes.json.` });
    }
    seenPrizeIds.add(prizeId);

    for (const field of ["name", "organization", "geography"] as const) {
      if (!prize[field]?.trim()) {
        issues.push({
          code: "missing_prize_field",
          prizeId,
          message: `Prize "${prizeId}" is missing required field \`${field}\`.`,
        });
      }
    }

    if (prize.bookType !== undefined && !isBookType(prize.bookType)) {
      issues.push({
        code: "invalid_book_type",
        prizeId,
        message: `Prize "${prizeId}" has invalid bookType ${JSON.stringify(prize.bookType)}.`,
      });
    }

    const categories = prize.categories ?? [];
    if (!categories.length && !prize.allowDynamicCategories) {
      issues.push({
        code: "empty_prize_categories",
        prizeId,
        message: `Prize "${prizeId}" has no categories (set allowDynamicCategories: true only when subcategories are emitted dynamically).`,
      });
    }

    for (const category of categories) {
      const categoryId = category.id?.trim() ?? "";
      if (!categoryId) {
        issues.push({
          code: "missing_category_field",
          prizeId,
          message: `Prize "${prizeId}" contains a category without an \`id\`.`,
        });
        continue;
      }
      const existingOwner = seenCategoryIds.get(categoryId);
      if (existingOwner) {
        issues.push({
          code: "duplicate_category_id",
          prizeId,
          categoryId,
          message: `Duplicate category id "${categoryId}" (already defined under "${existingOwner}").`,
        });
      } else {
        seenCategoryIds.set(categoryId, prizeId);
      }
      if (!category.name?.trim()) {
        issues.push({
          code: "missing_category_field",
          prizeId,
          categoryId,
          message: `Category "${categoryId}" under "${prizeId}" is missing required \`name\`.`,
        });
      }
      if (category.bookType !== undefined && !isBookType(category.bookType)) {
        issues.push({
          code: "invalid_book_type",
          prizeId,
          categoryId,
          message: `Category "${categoryId}" under "${prizeId}" has invalid bookType ${JSON.stringify(category.bookType)}.`,
        });
      }
    }
  }

  return issues;
}

export function validateRawCorpus(records: RawAwardRecord[], prizeRegistry: PrizeRegistryEntry[]): RawCorpusValidationResult {
  const duplicateKeys = findDuplicateKeys(records);
  const qualityIssues = findRawRecordQualityIssues(records);
  const registryIssues = validatePrizeRegistry(prizeRegistry);

  const prizeById = new Map(prizeRegistry.map((prize) => [prize.id, prize]));
  const categoriesByPrizeId = new Map(
    prizeRegistry.map((prize) => [prize.id, new Set((prize.categories ?? []).map((category) => category.id))]),
  );

  const unknownAwards = new Map<string, number>();
  const unregisteredCategories = new Map<string, UnregisteredCategoryReference>();
  const seenAwardIds = new Set<string>();

  for (const record of records) {
    seenAwardIds.add(record.awardId);
    const prize = prizeById.get(record.awardId);
    if (!prize) {
      unknownAwards.set(record.awardId, (unknownAwards.get(record.awardId) ?? 0) + 1);
      continue;
    }
    if (!prize.allowDynamicCategories) {
      const registeredCategories = categoriesByPrizeId.get(record.awardId);
      if (!registeredCategories?.has(record.categoryId)) {
        const key = `${record.awardId}::${record.categoryId}`;
        const existing = unregisteredCategories.get(key) ?? {
          awardId: record.awardId,
          categoryId: record.categoryId,
          categoryName: record.categoryName,
          count: 0,
        };
        existing.count += 1;
        unregisteredCategories.set(key, existing);
      }
    }
  }

  const unknownAwardList = [...unknownAwards.entries()]
    .map(([awardId, count]) => ({ awardId, count }))
    .sort((a, b) => b.count - a.count || a.awardId.localeCompare(b.awardId));
  const unregisteredCategoryList = [...unregisteredCategories.values()]
    .sort((a, b) => b.count - a.count || a.awardId.localeCompare(b.awardId) || a.categoryId.localeCompare(b.categoryId));
  const unusedRegisteredPrizes = prizeRegistry
    .filter((prize) => !seenAwardIds.has(prize.id))
    .map((prize) => prize.id)
    .sort((a, b) => a.localeCompare(b));

  const recordsMissingSourceUrl = records.filter((record) => !record.sourceUrl).length;
  const recordsMissingTitle = records.filter((record) => !record.title).length;
  const recordsMissingAuthors = records.filter((record) => !record.authors.length).length;

  const byCategory = Object.values(
    records.reduce<Record<string, {
      awardId: string;
      categoryId: string;
      categoryName: string;
      records: number;
      winners: number;
      finalists: number;
      earliestYear: number;
      latestYear: number;
    }>>((acc, record) => {
      const current = acc[record.categoryId] ?? {
        awardId: record.awardId,
        categoryId: record.categoryId,
        categoryName: record.categoryName,
        records: 0,
        winners: 0,
        finalists: 0,
        earliestYear: record.year,
        latestYear: record.year,
      };
      current.records += 1;
      if (record.status === "winner" || record.status === "co_winner") current.winners += 1;
      if (record.status === "finalist") current.finalists += 1;
      current.earliestYear = Math.min(current.earliestYear, record.year);
      current.latestYear = Math.max(current.latestYear, record.year);
      acc[record.categoryId] = current;
      return acc;
    }, {}),
  ).sort((a, b) => a.categoryName.localeCompare(b.categoryName));

  const ok = !(
    recordsMissingSourceUrl ||
    recordsMissingTitle ||
    recordsMissingAuthors ||
    duplicateKeys.length ||
    qualityIssues.length ||
    registryIssues.length ||
    unknownAwardList.length ||
    unregisteredCategoryList.length
  );

  return {
    totals: {
      records: records.length,
      awards: seenAwardIds.size,
      categories: new Set(records.map((record) => record.categoryId)).size,
      registeredPrizes: prizeRegistry.length,
      recordsMissingSourceUrl,
      recordsMissingTitle,
      recordsMissingAuthors,
      duplicateCanonicalKeys: duplicateKeys.length,
      semanticQualityIssues: qualityIssues.length,
      registryIssues: registryIssues.length,
      unknownAwardIds: unknownAwardList.length,
      unregisteredCategories: unregisteredCategoryList.length,
      unusedRegisteredPrizes: unusedRegisteredPrizes.length,
    },
    byCategory,
    duplicateKeys,
    qualityIssues,
    registryIssues,
    unknownAwardIds: unknownAwardList,
    unregisteredCategories: unregisteredCategoryList,
    unusedRegisteredPrizes,
    ok,
  };
}

export function findDuplicateKeys(records: RawAwardRecord[]) {
  const counts = new Map<string, number>();
  for (const record of records) {
    const key = [
      record.awardId,
      record.categoryId,
      record.year,
      record.status,
      slugify(record.title),
      record.authors.map(slugify).join("+"),
    ].join(":");
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

async function main() {
  const checkOnly = process.argv.includes("--check") || process.argv.includes("--no-write");
  const files = (await fs.readdir(rawAwardRecordsDir))
    .filter((file) => file.endsWith(".json") && file !== "import-report.json")
    .sort();
  const records: RawAwardRecord[] = [];
  const filesReport = [];

  for (const file of files) {
    const parsed = JSON.parse(await fs.readFile(path.join(rawAwardRecordsDir, file), "utf8")) as RawRecordFile;
    const fileRecords = parsed.records ?? [];
    records.push(...fileRecords);
    filesReport.push({
      file,
      generatedAt: parsed.generatedAt,
      records: fileRecords.length,
    });
  }

  const prizeRegistry = await readPrizeRegistry();
  const validation = validateRawCorpus(records, prizeRegistry);
  const report = {
    generatedAt: new Date().toISOString(),
    files: filesReport,
    totals: validation.totals,
    byCategory: validation.byCategory,
    duplicateKeys: validation.duplicateKeys.slice(0, 100),
    qualityIssues: validation.qualityIssues.slice(0, 250),
    registryIssues: validation.registryIssues.slice(0, 100),
    unknownAwardIds: validation.unknownAwardIds.slice(0, 100),
    unregisteredCategories: validation.unregisteredCategories.slice(0, 100),
    unusedRegisteredPrizes: validation.unusedRegisteredPrizes,
  };

  if (!checkOnly) {
    await fs.writeFile(path.join(rawAwardRecordsDir, "import-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  }

  console.log(`Validated ${records.length} raw award records across ${files.length} files (${prizeRegistry.length} registered prizes).`);
  console.log(
    `Missing source URLs: ${report.totals.recordsMissingSourceUrl}; ` +
      `duplicate canonical keys: ${report.totals.duplicateCanonicalKeys}; ` +
      `semantic quality issues: ${report.totals.semanticQualityIssues}; ` +
      `registry issues: ${report.totals.registryIssues}; ` +
      `unknown awards: ${report.totals.unknownAwardIds}; ` +
      `unregistered categories: ${report.totals.unregisteredCategories}.`,
  );
  if (validation.unusedRegisteredPrizes.length) {
    console.warn(`Warning: ${validation.unusedRegisteredPrizes.length} registered prize(s) have no raw records yet: ${validation.unusedRegisteredPrizes.join(", ")}`);
  }

  if (!validation.ok) {
    throw new Error(
      checkOnly
        ? "Raw award record validation failed (rerun `npm run data:validate:raw` to write data/raw/award-records/import-report.json)."
        : "Raw award record validation failed. Inspect data/raw/award-records/import-report.json.",
    );
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
