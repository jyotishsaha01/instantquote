import { expectedPhase3Cases } from "./ci-policy.mjs";
import { discoverPlaywrightInventory, isSecurityTaggedVariation, playwrightVariations } from "./playwright-evidence.mjs";

// Reviewed whole scenarios only. Do not select the security tag for execution.
const approvedChecks = [
  ["phase4/batch-a-foundation.spec.ts", "P4-FND-ENV-01:"],
  ["phase4/batch-b-hosted-pages.spec.ts", "IQ-P4-01-TC005 P4-B-EXP-02:"],
  ["phase4/batch-i-compatibility-a11y.spec.ts", "IQ-P4-15-TC006:"],
];
const browsers = ["chromium", "firefox", "webkit"];
export const defensiveGrep = approvedChecks.map(([, prefix]) => prefix).join("|");
const key = ({ id, projectName }) => JSON.stringify([id, projectName]);

export function accountForSecuritySelection(full, scoped, manifest) {
  const phase3 = expectedPhase3Cases("security", manifest);
  if (phase3.length !== 87 || new Set(phase3).size !== phase3.length) {
    throw new Error("The Phase 3 security inventory differs from the reviewed 87 cases.");
  }

  discoverPlaywrightInventory(full);
  const security = playwrightVariations(full).filter(isSecurityTaggedVariation);
  const totals = Object.fromEntries(browsers.map((browser) => [
    browser, security.filter(({selection}) => selection.projectName === browser).length,
  ]));
  if (security.length !== 131 || totals.chromium !== 47 || totals.firefox !== 42 || totals.webkit !== 42) {
    throw new Error("The browser security inventory differs from the reviewed 131 variations.");
  }
  const supported = security.filter(({selection}) =>
    approvedChecks.some(([file, prefix]) => selection.file === file && selection.title.startsWith(prefix)));
  for (const [file, prefix] of approvedChecks) {
    for (const browser of browsers) {
      if (supported.filter(({selection}) => selection.file === file && selection.title.startsWith(prefix)
        && selection.projectName === browser).length !== 1) {
        throw new Error("An approved defensive check does not match exactly one variation per browser.");
      }
    }
  }
  const expected = new Map(supported.map(({selection}) => [key(selection), selection]));
  const selected = discoverPlaywrightInventory(scoped);
  if (selected.length !== expected.size || selected.some((row) => {
    const entry = expected.get(key(row));
    return !entry || entry.file !== row.file || entry.title !== row.title || entry.projectId !== row.projectId;
  }) || playwrightVariations(scoped).some(({test}) => test.expectedStatus !== "passed")) {
    throw new Error("The execution selection does not match the reviewed defensive security scope.");
  }
  return {
    totals,
    playwrightSelection: selected,
    unverifiedBrowser: security.filter(({selection}) => !expected.has(key(selection)))
      .map(({selection}) => ({ ...selection, outcome: "Unverified", reason: "Outside the reviewed whole-scenario defensive allowlist" })),
    unverifiedPhase3: phase3.map((caseId) => ({
      caseId, outcome: "Unverified", reason: "Mixed security batch outside the reviewed defensive execution scope",
    })),
  };
}
