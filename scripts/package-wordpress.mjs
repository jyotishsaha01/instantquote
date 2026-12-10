import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const [origin, destination] = process.argv.slice(2);
const url = new URL(origin);
if (url.protocol !== "https:" || url.origin !== origin || !destination?.endsWith(".zip")) {
  throw new Error("Provide the HTTPS app origin and an output .zip filename.");
}
const staging = mkdtempSync(join(tmpdir(), "instantquote-wordpress-"));
try {
  const directory = join(staging, "instantquote");
  cpSync(fileURLToPath(new URL("../integrations/wordpress/instantquote", import.meta.url)), directory, { recursive: true });
  writeFileSync(join(directory, "app-origin.php"), "<?php return " + JSON.stringify(origin) + ";\n");
  const output = resolve(destination);
  const archive = join(staging, "instantquote.zip");
  const result = spawnSync("zip", ["-qr", archive, "instantquote"], { cwd: staging, stdio: "inherit" });
  if (result.status !== 0) throw result.error ?? new Error("Couldn’t package the WordPress plugin.");
  cpSync(archive, output);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
