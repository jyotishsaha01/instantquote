import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const repoRoot = resolve(import.meta.dirname, "../../..");
const dashboardPath = resolve(repoRoot, "reports/dashboard.html");

if (!existsSync(dashboardPath)) {
  console.error("Dashboard not found at reports/dashboard.html. Run `npm run qa:dashboard` or `npm run qa:pipeline` first.");
  process.exit(1);
}

const fileUrl = pathToFileURL(dashboardPath).href;
console.log(`Opening ${fileUrl}`);

if (process.platform === "darwin") {
  spawnSync("open", [dashboardPath], { stdio: "inherit" });
} else if (process.platform === "win32") {
  spawnSync("cmd", ["/c", "start", "", dashboardPath], { stdio: "inherit" });
} else {
  spawnSync("xdg-open", [dashboardPath], { stdio: "inherit" });
}
