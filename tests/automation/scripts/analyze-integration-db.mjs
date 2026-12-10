import { existsSync, readdirSync, readFileSync } from "node:fs";
import { relative, resolve } from "node:path";

const AFTER_HOOK_PATTERN = /(?:t|scenario)\.after\([\s\S]*?\n\s*\}\);/gu;

function countMatches(text, pattern) {
  return [...text.matchAll(pattern)].length;
}

function splitLeafBlocks(content) {
  const lines = content.split(/\r?\n/u);
  const candidates = [];

  for (let i = 0; i < lines.length; i += 1) {
    const topMatch = /^test\("([^"]+)"/u.exec(lines[i]);
    if (topMatch) {
      candidates.push({ kind: "top", line: i + 1, name: topMatch[1], index: i });
      continue;
    }
    const subMatch = /^\s+await (?:t|scenario)\.test\("([^"]+)"/u.exec(lines[i]);
    if (subMatch) {
      candidates.push({ kind: "sub", line: i + 1, name: subMatch[1], index: i });
    }
  }

  const blocks = [];
  for (let i = 0; i < candidates.length; i += 1) {
    const current = candidates[i];
    const next = candidates[i + 1];
    if (current.kind === "top" && next?.kind === "sub") {
      // Container test() that delegates to subtests; skip so leaf tests are never double-counted.
      continue;
    }
    let endIndex = next ? next.index : lines.length;
    for (let j = current.index + 1; j < endIndex; j += 1) {
      if (/^test\(/u.test(lines[j])) {
        endIndex = j;
        break;
      }
    }
    blocks.push({
      name: current.name,
      line: current.line,
      rawBody: lines.slice(current.index, endIndex).join("\n"),
    });
  }
  return blocks;
}

export function analyzeIntegrationDatabaseCoverage(repoRoot) {
  const testsDir = resolve(repoRoot, "tests");
  if (!existsSync(testsDir)) {
    return {
      files: [],
      testsByName: {},
      summary: {
        totalIntegrationLeafTests: 0,
        databaseTests: 0,
        appIntegrationTests: 0,
        dbAssertions: { sql: 0, rls: 0, rpc: 0, persistenceIntegrity: 0 },
        excludedFixtureCalls: { afterHooks: 0, fixtureAdminAndSeedSql: 0 },
      },
    };
  }

  const integrationFiles = readdirSync(testsDir)
    .filter((file) => file.endsWith(".integration.mjs"))
    .sort()
    .map((file) => resolve(testsDir, file));

  const testsByName = {};
  let databaseTests = 0;
  let appIntegrationTests = 0;
  const dbAssertions = { sql: 0, rls: 0, rpc: 0, persistenceIntegrity: 0 };
  const excludedFixtureCalls = { afterHooks: 0, fixtureAdminAndSeedSql: 0 };

  for (const filePath of integrationFiles) {
    const relPath = relative(repoRoot, filePath).replaceAll("\\", "/");
    const content = readFileSync(filePath, "utf8");

    // Count fixture setup/cleanup outside or inside hooks so setup/teardown is explicitly separated.
    excludedFixtureCalls.afterHooks += countMatches(content, AFTER_HOOK_PATTERN);
    excludedFixtureCalls.fixtureAdminAndSeedSql += countMatches(
      content,
      /(?:fixtures\.auth\.admin\.|localSql\([^)]*(?:insert\s+into|delete\s+from|update\s+auth\.|update\s+public\.workspace_memberships))/giu,
    );

    const blocks = splitLeafBlocks(content);
    for (const block of blocks) {
      const bodyWithoutHooks = block.rawBody.replace(AFTER_HOOK_PATTERN, "");

      const sqlCount = countMatches(
        bodyWithoutHooks,
        /\btransaction\(|assert\.[^\n]*\blocalSql\(|assert\.[^\n]*\bsqlWorkspaceCount\(/gu,
      );
      const rlsCount = countMatches(
        bodyWithoutHooks,
        /\.from\([^)]+\)\.(?:select|insert|update|delete)\(|\bstorage\.from\(/gu,
      );
      const rpcCount = countMatches(bodyWithoutHooks, /\.rpc\(/gu);
      const persistenceCount = countMatches(
        bodyWithoutHooks,
        /(?:assert\.[^\n]*(?:409|revision|snapshot|totalCents|persisted|restored|usage\.used|quotations)|assert\.deepEqual\([^\n]*draft)/gu,
      );

      const isDatabasePrimary = sqlCount > 0 || rlsCount > 0 || rpcCount > 0;
      if (isDatabasePrimary) {
        databaseTests += 1;
      } else {
        appIntegrationTests += 1;
      }

      dbAssertions.sql += sqlCount;
      dbAssertions.rls += rlsCount;
      dbAssertions.rpc += rpcCount;
      dbAssertions.persistenceIntegrity += persistenceCount;

      testsByName[block.name] = {
        file: relPath,
        line: block.line,
        primaryLayer: isDatabasePrimary ? "database" : "integration",
        assertions: {
          sql: sqlCount,
          rls: rlsCount,
          rpc: rpcCount,
          persistenceIntegrity: persistenceCount,
        },
      };
    }
  }

  return {
    files: integrationFiles.map((f) => relative(repoRoot, f).replaceAll("\\", "/")),
    testsByName,
    summary: {
      totalIntegrationLeafTests: databaseTests + appIntegrationTests,
      databaseTests,
      appIntegrationTests,
      dbAssertions,
      excludedFixtureCalls,
    },
  };
}
