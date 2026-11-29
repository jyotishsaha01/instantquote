import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { resolve } from "node:path";

const repoRoot = resolve(import.meta.dirname, "../../..");
const envFile = resolve(repoRoot, ".env.local");
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

const baseURL = process.env.PW_BASE_URL || process.env.INSTANTQUOTE_APP_ORIGIN || "http://127.0.0.1:3016";
const parsed = new URL(baseURL);
if (parsed.hostname !== "127.0.0.1") {
  throw new Error(`QA test server must bind to 127.0.0.1, got ${parsed.hostname}.`);
}
const port = parsed.port || "3016";
const hasBuild = existsSync(resolve(repoRoot, ".next/BUILD_ID"));
const mode = process.env.PW_APP_MODE === "dev" || !hasBuild ? "dev" : "start";
const nextBin = resolve(repoRoot, "node_modules/.bin/next");

const child = spawn(nextBin, [mode, "--hostname", parsed.hostname, "--port", port], {
  cwd: repoRoot,
  env: {
    ...process.env,
    INSTANTQUOTE_ENV: "local",
    INSTANTQUOTE_APP_ORIGIN: parsed.origin,
  },
  stdio: "inherit",
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}

child.on("exit", (code) => {
  process.exit(code ?? 0);
});
