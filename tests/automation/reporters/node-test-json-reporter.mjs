import { relative } from "node:path";
import { collectSensitiveSecrets, redactSensitive } from "./redact.ts";

export default async function* nodeTestJsonReporter(source) {
  const repoRoot = process.cwd();
  const secrets = collectSensitiveSecrets();
  const activeStack = [];
  const leafTests = [];
  const startedAt = new Date().toISOString();
  const startMs = Date.now();

  for await (const event of source) {
    const data = event.data ?? {};
    const nesting = typeof data.nesting === "number" ? data.nesting : 0;

    if (event.type === "test:start") {
      if (activeStack.length > 0) {
        const parent = activeStack[activeStack.length - 1];
        if (parent && parent.nesting < nesting) {
          parent.hasChildren = true;
        }
      }
      activeStack.push({
        name: data.name ?? "",
        nesting,
        hasChildren: false,
      });
      continue;
    }

    if (event.type === "test:pass" || event.type === "test:fail") {
      const current = activeStack.pop();
      const hasChildren = Boolean(current?.hasChildren);
      if (hasChildren) continue;

      const file = data.file ? relative(repoRoot, data.file).replaceAll("\\", "/") : "";
      const line = typeof data.line === "number" ? data.line : null;
      const durationMs = Math.round(data.details?.duration_ms ?? 0);
      const rawError = data.details?.error;
      const errorMessage =
        rawError instanceof Error
          ? rawError.message
          : typeof rawError?.message === "string"
            ? rawError.message
            : rawError
              ? String(rawError)
              : null;
      const errorStack = rawError instanceof Error ? rawError.stack ?? null : typeof rawError?.stack === "string" ? rawError.stack : null;

      let status = event.type === "test:pass" ? "passed" : "failed";
      if (data.skip !== undefined && data.skip !== false) status = "skipped";
      if (data.todo !== undefined && data.todo !== false) status = "skipped";

      leafTests.push({
        name: data.name ?? "",
        parentSuites: activeStack.map((s) => s.name).filter(Boolean),
        file,
        line,
        status,
        durationMs,
        error: redactSensitive(errorMessage, secrets),
        stack: redactSensitive(errorStack, secrets),
      });
    }
  }

  const summary = {
    startedAt,
    finishedAt: new Date().toISOString(),
    durationMs: Date.now() - startMs,
    total: leafTests.length,
    passed: leafTests.filter((t) => t.status === "passed").length,
    failed: leafTests.filter((t) => t.status === "failed").length,
    skipped: leafTests.filter((t) => t.status === "skipped").length,
  };

  yield JSON.stringify({ summary, tests: leafTests }, null, 2) + "\n";
}
