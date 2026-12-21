import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";

export interface CharterObservation {
  charterId: string;
  status: "Pass" | "Fail" | "Partial" | "Blocked" | "N/A";
  actualObservations: string;
  deviceBrowser: string;
  sessionId: string;
  findingIds?: string[];
  metrics?: Record<string, unknown>;
}

export interface ScreenSweepObservation {
  sweepId: string;
  surface: string;
  route: string;
  roleState: string;
  browserViewport: string;
  topHeader: string;
  leftNav: string;
  centerContent: string;
  rightBottomFooter: string;
  status: "Pass" | "Fail" | "Partial" | "Blocked";
  controlsIssues: string;
  evidence: string;
}

export interface FindingObservation {
  findingId: string;
  type: "Defect" | "UX Friction" | "Security" | "Accessibility" | "Performance";
  severity: "Critical" | "High" | "Medium" | "Low";
  priority: "P0" | "P1" | "P2" | "P3";
  charterId: string;
  routeRoleViewport: string;
  title: string;
  reproductionSteps: string;
  expected: string;
  actual: string;
  impactFrequency: string;
  evidence: string;
}

export interface FieldCheckObservation {
  checkId: string;
  routeField: string;
  actualRuleSource: string;
  variant: string;
  testValueAlias: string;
  expected: string;
  actualResult: string;
  status: "Pass" | "Fail" | "Partial" | "Blocked";
  evidence: string;
  charterId: string;
}

export interface ControlObservation {
  controlId: string;
  route: string;
  controlLabel: string;
  role: string;
  stateCondition: string;
  inputMethod: string;
  expected: string;
  actual: string;
  status: "Pass" | "Fail" | "Partial" | "Blocked";
  evidence: string;
}

export interface SessionLogEntry {
  sessionId: string;
  charterIds: string;
  tester: string;
  commitRunId: string;
  environment: string;
  personaAlias: string;
  browserViewport: string;
  startEndUtc: string;
  seedCondition: string;
  sequenceVariant: string;
  observedResult: string;
  status: "Pass" | "Fail" | "Partial" | "Blocked";
  evidencePath: string;
  findingIds: string;
}

export class ExploratoryRecorder {
  readonly startedAt = new Date().toISOString();
  readonly charters: CharterObservation[] = [];
  readonly screens: ScreenSweepObservation[] = [];
  readonly findings: FindingObservation[] = [];
  readonly fieldChecks: FieldCheckObservation[] = [];
  readonly controls: ControlObservation[] = [];
  readonly sessions: SessionLogEntry[] = [];

  constructor(private readonly suiteName: string) {}

  addCharter(obs: CharterObservation) {
    this.charters.push(obs);
  }

  addScreen(obs: ScreenSweepObservation) {
    this.screens.push(obs);
  }

  addFinding(obs: FindingObservation) {
    this.findings.push(obs);
  }

  addFieldCheck(obs: FieldCheckObservation) {
    this.fieldChecks.push(obs);
  }

  addControl(obs: ControlObservation) {
    this.controls.push(obs);
  }

  addSession(obs: SessionLogEntry) {
    this.sessions.push(obs);
  }

  flush(repoRoot: string) {
    const outDir = resolve(repoRoot, "reports/exploratory/phase2/observations");
    mkdirSync(outDir, { recursive: true });
    writeFileSync(
      resolve(outDir, `${this.suiteName}.json`),
      JSON.stringify(
        {
          suiteName: this.suiteName,
          startedAt: this.startedAt,
          finishedAt: new Date().toISOString(),
          charters: this.charters,
          screens: this.screens,
          findings: this.findings,
          fieldChecks: this.fieldChecks,
          controls: this.controls,
          sessions: this.sessions,
        },
        null,
        2,
      ),
    );
  }
}

export async function inspectPageLayout(page: Page) {
  return page.evaluate(() => {
    const docEl = document.documentElement;
    const overflowX = docEl.scrollWidth - docEl.clientWidth;
    const clippedElements: string[] = [];
    const interactive = Array.from(
      document.querySelectorAll("a, button, input, select, textarea, [role='button']"),
    ) as HTMLElement[];
    let hiddenOrZeroSizeCount = 0;
    let missingAccessibleNameCount = 0;
    const missingNames: string[] = [];

    for (const el of interactive) {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        hiddenOrZeroSizeCount += 1;
        continue;
      }
      if (rect.right > window.innerWidth + 2 || rect.left < -2) {
        clippedElements.push(`${el.tagName.toLowerCase()}:${(el.textContent || "").trim().slice(0, 24)}`);
      }
      const ariaLabel = el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || "";
      const title = el.getAttribute("title") || "";
      const text = (el.textContent || "").trim();
      const placeholder = (el as HTMLInputElement).placeholder || "";
      const id = el.id;
      const hasLabel = id ? Boolean(document.querySelector(`label[for="${CSS.escape(id)}"]`)) : false;
      const wrappedInLabel = Boolean(el.closest("label"));
      if (!ariaLabel && !title && !text && !hasLabel && !wrappedInLabel && !placeholder) {
        missingAccessibleNameCount += 1;
        missingNames.push(`${el.tagName.toLowerCase()}#${id || "no-id"}`);
      }
    }

    const brokenImages = Array.from(document.querySelectorAll("img")).filter(
      (img) => !img.complete || img.naturalWidth === 0,
    ).length;

    return {
      url: window.location.pathname + window.location.search,
      title: document.title,
      innerWidth: window.innerWidth,
      scrollWidth: docEl.scrollWidth,
      overflowX,
      clippedElements: clippedElements.slice(0, 10),
      interactiveCount: interactive.length,
      hiddenOrZeroSizeCount,
      missingAccessibleNameCount,
      missingNames: missingNames.slice(0, 10),
      brokenImages,
      hasMain: Boolean(document.querySelector("main")),
      hasNav: Boolean(document.querySelector("nav")),
      h1Text: document.querySelector("h1")?.textContent?.trim() || "",
    };
  });
}

export async function attachErrorMonitors(page: Page) {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const failedRequests: { url: string; status: number; method: string }[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") {
      consoleErrors.push(msg.text().slice(0, 200));
    }
  });
  page.on("pageerror", (err) => {
    pageErrors.push(String(err).slice(0, 200));
  });
  page.on("response", (res) => {
    if (res.status() >= 400) {
      failedRequests.push({
        url: new URL(res.url()).pathname,
        status: res.status(),
        method: res.request().method(),
      });
    }
  });

  return { consoleErrors, pageErrors, failedRequests };
}
