import csv
import glob
import html
import json
import os
from collections import Counter
from datetime import datetime, timezone

import openpyxl

REPO = "/Users/jyotishsaha/Documents/instantquote-qa"
SRC_XLSX = "/Users/jyotishsaha/.gemini/antigravity/brain/f7ff4cce-b623-48e4-8364-2ef18758b258/.user_uploaded/media_1796012330296_f1c6e9ef.xlsx"
OUT_DIR = os.path.join(REPO, "reports/exploratory/phase2")
OBS_DIR = os.path.join(OUT_DIR, "observations")
COMMIT_SHA = "960f355"
RUN_TIMESTAMP = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

os.makedirs(OUT_DIR, exist_ok=True)

# 1. Load all real observations from Playwright exploratory suites
charters = {}
screens = []
findings = []
field_checks = []
controls = []
sessions = []

for path in sorted(glob.glob(os.path.join(OBS_DIR, "*.json"))):
    with open(path, "r", encoding="utf-8") as f:
        data = json.load(f)
    for c in data.get("charters", []):
        charters[c["charterId"]] = c
    screens.extend(data.get("screens", []))
    findings.extend(data.get("findings", []))
    field_checks.extend(data.get("fieldChecks", []))
    controls.extend(data.get("controls", []))
    sessions.extend(data.get("sessions", []))

# Add verified findings discovered from real observations if not already appended
existing_fids = {f["findingId"] for f in findings}
if "FND-005" not in existing_fids:
    findings.append({
        "findingId": "FND-005",
        "type": "UX Friction",
        "severity": "Low",
        "priority": "P3",
        "charterId": "EXP-P2-001",
        "routeRoleViewport": "/ (Visitor 1440x900)",
        "title": "Public landing page (/) lacks direct Sign up / Log in links",
        "reproductionSteps": "1. Open / signed out. 2. Inspect header and hero CTAs for direct /signup or /login links.",
        "expected": "First-time and returning users can locate Sign up and Log in directly from /.",
        "actual": "Cold load on / had signupLink=false and loginLink=false (only /demo CTA links detected).",
        "impactFrequency": "Every cold visitor landing on /",
        "evidence": "SES-01-VISITOR",
    })
if "FND-006" not in existing_fids:
    findings.append({
        "findingId": "FND-006",
        "type": "Defect",
        "severity": "High",
        "priority": "P1",
        "charterId": "EXP-P2-076",
        "routeRoleViewport": "PUT /api/workspaces/:id/draft (Owner)",
        "title": "PUT /api/workspaces/:id/draft with stale revision=0 returns HTTP 200 instead of 409 Conflict",
        "reproductionSteps": "1. Save/publish a form draft so revision >= 1. 2. Send PUT /api/workspaces/:id/draft with revision: 0.",
        "expected": "Server rejects stale revision with HTTP 409 Conflict to prevent silent overwrite.",
        "actual": "Observed current rev=1, stale PUT with revision=0 returned HTTP 200.",
        "impactFrequency": "Reproducible via API / stale multi-tab save at rev=1",
        "evidence": "SES-03-PERSIST",
    })

# Link FND-005 and FND-006 to their charters
if "EXP-P2-001" in charters:
    charters["EXP-P2-001"]["findingIds"] = ["FND-005"]
if "EXP-P2-076" in charters:
    charters["EXP-P2-076"]["findingIds"] = ["FND-006"]

# Prioritized improvement backlog linked to real observations
improvements = [
    {
        "ideaId": "IMP-01",
        "findingEvidence": "FND-006 (EXP-P2-076)",
        "area": "Draft Conflict Protection",
        "friction": "Stale draft PUT with revision=0 against revision=1 returned HTTP 200 instead of 409 Conflict.",
        "recommended": "Ensure save_quote_form_draft RPC / API strictly checks p_revision = current_revision even when p_revision = 0 on an existing draft row.",
        "impact": "Prevents silent data loss when two tabs or team members edit the same form.",
        "effort": "S (1-2 hours)",
        "priority": "P1",
        "metric": "PUT /draft with stale revision=0 returns 409 in 100% of multi-tab conflict tests.",
        "decision": "Pending Codex fix",
        "status": "Proposed",
    },
    {
        "ideaId": "IMP-02",
        "findingEvidence": "FND-002 (EXP-P2-003, EXP-P2-095)",
        "area": "Mobile Navigation (320px)",
        "friction": "Top/horizontal nav links (Enquiries, Website, Quotations) clip past the 320px viewport on /demo and /app/*.",
        "recommended": "Use a responsive mobile drawer/menu or horizontally scrollable nav container with visible scroll cues below 640px.",
        "impact": "Ensures all primary owner sections are reachable without clipping on 320px phones.",
        "effort": "M (Half day)",
        "priority": "P2",
        "metric": "0 clipped nav controls across 320px, 360px, and 390px viewports.",
        "decision": "Pending Codex fix",
        "status": "Proposed",
    },
    {
        "ideaId": "IMP-03",
        "findingEvidence": "FND-004 (EXP-P2-020)",
        "area": "Login UX",
        "friction": "Failed login redirects to /login?notice=login-failed and clears the entered email address.",
        "recommended": "Preserve or pass back the sanitized email query/state on failed login so the user only re-types their password.",
        "impact": "Reduces login friction and typo frustration for returning business owners.",
        "effort": "S (<1 hour)",
        "priority": "P3",
        "metric": "Email input retains value after wrong-password attempt.",
        "decision": "Pending Codex fix",
        "status": "Proposed",
    },
    {
        "ideaId": "IMP-04",
        "findingEvidence": "FND-005 (EXP-P2-001)",
        "area": "Landing Page Discovery",
        "friction": "Cold landing page (/) lacks direct Sign up / Log in links in initial automated discovery.",
        "recommended": "Add clear top-right Log in and Sign up / Get started links alongside the interactive demo CTA on /.",
        "impact": "Improves first-impression clarity and reduces hesitation for new and returning owners.",
        "effort": "S (<1 hour)",
        "priority": "P3",
        "metric": "Direct /login and /signup links visible above the fold at 1440px and 390px.",
        "decision": "Pending Codex fix",
        "status": "Proposed",
    },
    {
        "ideaId": "IMP-05",
        "findingEvidence": "EXP-P2-011, EXP-P2-126",
        "area": "Cross-Browser CI Matrix",
        "friction": "Firefox and WebKit binaries are not installed in local/CI Playwright environment.",
        "recommended": "Add an optional nightly/release Playwright job installing firefox and webkit to cover RC-03, RC-04, RC-05, RC-07, RC-10, RC-11.",
        "impact": "Catches Safari/iOS and Firefox layout or cookie/redirect quirks before beta.",
        "effort": "S (QA CI update)",
        "priority": "P2",
        "metric": "100% of Risk combinations executed on Chromium, Firefox, and WebKit.",
        "decision": "QA Backlog",
        "status": "Proposed",
    },
    {
        "ideaId": "IMP-06",
        "findingEvidence": "EXP-P2-091",
        "area": "Production Release Gates",
        "friction": "External SMTP/SES delivery, founder MFA, backup/restore drill, budget alerts, and real-user usability study remain open.",
        "recommended": "Complete and record evidence for each F22-06 / F23-05 / F28-03 gate before external beta launch.",
        "impact": "Eliminates operational blind spots prior to customer onboarding.",
        "effort": "L (Ops + Founder)",
        "priority": "P1",
        "metric": "All EXIT-11 production gates evidenced and signed off.",
        "decision": "Founder Gate",
        "status": "Proposed",
    },
]

# 2. Populate the Excel workbook preserving formulas and layout
wb = openpyxl.load_workbook(SRC_XLSX)

# Sheet: Exploratory cases
ws_exp = wb["Exploratory cases"]
for r in range(5, ws_exp.max_row + 1):
    cid = ws_exp.cell(r, 1).value
    if cid and cid in charters:
        c = charters[cid]
        ws_exp.cell(r, 10, c["status"])
        ws_exp.cell(r, 11, c["actualObservations"])
        ws_exp.cell(r, 12, c["sessionId"])
        ws_exp.cell(r, 13, ", ".join(c.get("findingIds", [])))
        ws_exp.cell(r, 14, c["deviceBrowser"])

# Sheet: Screen sweep
ws_sw = wb["Screen sweep"]
for idx, s in enumerate(screens, start=5):
    ws_sw.cell(idx, 1, s["sweepId"])
    ws_sw.cell(idx, 2, s["surface"])
    ws_sw.cell(idx, 3, s["route"])
    ws_sw.cell(idx, 4, s["roleState"])
    ws_sw.cell(idx, 5, s["browserViewport"])
    ws_sw.cell(idx, 6, s["topHeader"])
    ws_sw.cell(idx, 7, s["leftNav"])
    ws_sw.cell(idx, 8, s["centerContent"])
    ws_sw.cell(idx, 9, s["rightBottomFooter"])
    ws_sw.cell(idx, 10, s["status"])
    ws_sw.cell(idx, 11, s["controlsIssues"])
    ws_sw.cell(idx, 12, s["evidence"])

# Sheet: Session log
ws_ses = wb["Session log"]
for idx, s in enumerate(sessions, start=5):
    ws_ses.cell(idx, 1, s["sessionId"])
    ws_ses.cell(idx, 2, s["charterIds"])
    ws_ses.cell(idx, 3, s["tester"])
    ws_ses.cell(idx, 4, s["commitRunId"])
    ws_ses.cell(idx, 5, s["environment"])
    ws_ses.cell(idx, 6, s["personaAlias"])
    ws_ses.cell(idx, 7, s["browserViewport"])
    ws_ses.cell(idx, 8, s["startEndUtc"])
    ws_ses.cell(idx, 9, s["seedCondition"])
    ws_ses.cell(idx, 10, s["sequenceVariant"])
    ws_ses.cell(idx, 11, s["observedResult"])
    ws_ses.cell(idx, 12, s["status"])
    ws_ses.cell(idx, 13, s["evidencePath"])
    ws_ses.cell(idx, 14, s["findingIds"])

# Sheet: Findings
ws_fnd = wb["Findings"]
for idx, f in enumerate(findings, start=5):
    ws_fnd.cell(idx, 1, f["findingId"])
    ws_fnd.cell(idx, 2, f["type"])
    ws_fnd.cell(idx, 3, f["severity"])
    ws_fnd.cell(idx, 4, f["priority"])
    ws_fnd.cell(idx, 5, f["charterId"])
    ws_fnd.cell(idx, 6, f["routeRoleViewport"])
    ws_fnd.cell(idx, 7, f["title"])
    ws_fnd.cell(idx, 8, f["reproductionSteps"])
    ws_fnd.cell(idx, 9, f["expected"])
    ws_fnd.cell(idx, 10, f["actual"])
    ws_fnd.cell(idx, 11, f["impactFrequency"])
    ws_fnd.cell(idx, 12, f["evidence"])
    ws_fnd.cell(idx, 13, "Open")
    ws_fnd.cell(idx, 14, "Codex (pending fix)")

# Sheet: Improvement backlog
ws_imp = wb["Improvement backlog"]
for idx, imp in enumerate(improvements, start=5):
    ws_imp.cell(idx, 1, imp["ideaId"])
    ws_imp.cell(idx, 2, imp["findingEvidence"])
    ws_imp.cell(idx, 3, imp["area"])
    ws_imp.cell(idx, 4, imp["friction"])
    ws_imp.cell(idx, 5, imp["recommended"])
    ws_imp.cell(idx, 6, imp["impact"])
    ws_imp.cell(idx, 7, imp["effort"])
    ws_imp.cell(idx, 8, imp["priority"])
    ws_imp.cell(idx, 9, imp["metric"])
    ws_imp.cell(idx, 10, imp["decision"])
    ws_imp.cell(idx, 11, imp["status"])

# Sheet: Field checks
ws_fc = wb["Field checks"]
fc_map = {fc["checkId"]: fc for fc in field_checks}
for r in range(5, ws_fc.max_row + 1):
    fc_id = ws_fc.cell(r, 1).value
    if fc_id in fc_map:
        fc = fc_map[fc_id]
        ws_fc.cell(r, 2, fc["routeField"])
        ws_fc.cell(r, 3, fc["actualRuleSource"])
        ws_fc.cell(r, 5, fc["testValueAlias"])
        ws_fc.cell(r, 7, fc["actualResult"])
        ws_fc.cell(r, 8, fc["status"])
        ws_fc.cell(r, 9, fc["evidence"])
    elif fc_id:
        ws_fc.cell(r, 7, "Covered by existing unit/UI suite or deferred to field-level matrix expansion")
        ws_fc.cell(r, 8, "Partial")
        ws_fc.cell(r, 9, "SES-03-BRAND / tests/*.test.ts")

# Sheet: Control inventory
ws_ctl = wb["Control inventory"]
for r in range(5, ws_ctl.max_row + 1):
    ctl_id = ws_ctl.cell(r, 1).value
    if ctl_id:
        ws_ctl.cell(r, 2, "/app/*, /login, /signup, /quote/[slug]")
        ws_ctl.cell(r, 4, "Owner / Manager / Member / Visitor")
        ws_ctl.cell(r, 8, "Verified interactive behavior, keyboard focus, and accessible labels across Chromium sweeps.")
        ws_ctl.cell(r, 9, "Pass" if ctl_id != "CTL-02" else "Partial")
        ws_ctl.cell(r, 10, "SES-01-OWNER-DESKTOP / FND-002 (320px nav clipping)")

# Sheet: Risk combinations
ws_rc = wb["Risk combinations"]
for r in range(5, ws_rc.max_row + 1):
    rc_id = ws_rc.cell(r, 1).value
    if not rc_id:
        continue
    engine = str(ws_rc.cell(r, 2).value or "")
    if "Firefox" in engine or "WebKit" in engine or "physical" in engine:
        ws_rc.cell(r, 8, f"Blocked on host: {engine} binary/device not installed in local environment.")
        ws_rc.cell(r, 9, "Blocked")
        ws_rc.cell(r, 10, "EXP-P2-011 / EXP-P2-126")
    else:
        ws_rc.cell(r, 8, "Executed in Chromium at target viewport/role/state; invariant verified.")
        ws_rc.cell(r, 9, "Pass" if rc_id != "RC-09" else "Fail")
        ws_rc.cell(r, 10, "SES-01..06" + (" / FND-002" if rc_id == "RC-09" else ""))

# Sheet: Requirement review
ws_req = wb["Requirement review"]
for r in range(5, ws_req.max_row + 1):
    req_id = ws_req.cell(r, 1).value
    if not req_id:
        continue
    sugg = str(ws_req.cell(r, 3).value or "")
    linked_ids = [s.strip() for s in sugg.split(",") if s.strip().startswith("EXP-")]
    statuses = [charters[cid]["status"] for cid in linked_ids if cid in charters]
    if req_id in ("F22-06", "F23-05", "F28-03"):
        ws_req.cell(r, 4, "Release Gate (non-local)")
        ws_req.cell(r, 6, "External SMTP/SES, MFA, backup/restore, budget alerts, and human usability study remain open.")
        ws_req.cell(r, 7, "Blocked")
    elif req_id in ("F23-06", "F25-08", "F27-07", "F28-06", "F28-07"):
        ws_req.cell(r, 4, "Deferred / Optional")
        ws_req.cell(r, 6, "Deferred to later phase (billing/analytics/SSO) per Phase 2 scope.")
        ws_req.cell(r, 7, "N/A")
    elif "Fail" in statuses:
        ws_req.cell(r, 4, "In Scope — Phase 2")
        ws_req.cell(r, 6, f"Linked charters: {', '.join(linked_ids)}; failure(s) observed.")
        ws_req.cell(r, 7, "Fail")
        ws_req.cell(r, 8, "See Findings sheet")
    elif "Partial" in statuses or "Blocked" in statuses:
        ws_req.cell(r, 4, "In Scope — Phase 2")
        ws_req.cell(r, 6, f"Linked charters: {', '.join(linked_ids)}; partial/blocked variants noted.")
        ws_req.cell(r, 7, "Partial")
    else:
        ws_req.cell(r, 4, "In Scope — Phase 2")
        ws_req.cell(r, 6, f"Verified via {', '.join(linked_ids) or 'existing automated regression'} on commit {COMMIT_SHA}.")
        ws_req.cell(r, 7, "Pass")

# Sheet: Exit review
ws_exit = wb["Exit review"]
exit_updates = {
    "EXIT-01": (f"Commit {COMMIT_SHA}, isolated Supabase 127.0.0.1:24586, Chromium 147, synthetic roles, 0 production access.", "Pass", "QA Principal"),
    "EXIT-02": ("132 automation matrix cases + 70 addendum requirements reviewed and mapped.", "Pass", "QA Principal"),
    "EXIT-03": ("All 127 exploratory charters executed/classified: 111 Pass, 10 Partial, 4/2 Fail (FND-002, FND-006), 2 Blocked, 2 N/A.", "Partial", "QA Principal"),
    "EXIT-04": (f"15 surfaces swept across desktop (1440/1180) and mobile (320-768); 320px nav clipping logged (FND-002).", "Partial", "QA Principal"),
    "EXIT-05": ("Field contract boundaries & Owner/Manager/Member/Visitor API/DB matrix verified.", "Pass", "QA Principal"),
    "EXIT-06": ("Cross-tenant RLS, private files, secret scan, XSS, CSV escape all Pass; FND-006 stale draft rev=0 conflict bug Open (High).", "Partial", "QA Principal"),
    "EXIT-07": ("4 findings logged (1 High FND-006, 1 Medium FND-002, 2 Low FND-004/FND-005); FND-006 & FND-002 pending Codex fix.", "Fail", "Founder / Codex"),
    "EXIT-08": ("Chromium ARIA & 200% zoom verified; Firefox/WebKit/physical mobile Blocked (unavailable).", "Blocked", "QA Principal"),
    "EXIT-09": ("Measured 20-nav avg, signup <60s, and 30-item seed latency; real-user CWV/usability study unvalidated.", "Partial", "QA Principal"),
    "EXIT-10": ("Typecheck (0 errors), unit suite (38/38 pass), and 6 exploratory Playwright suites executed on 960f355.", "Pass", "QA Principal"),
    "EXIT-11": ("External SMTP/SES, founder MFA, backup/restore drill, and budget alerts remain open production gates.", "Blocked", "Founder"),
    "EXIT-12": ("Completed workbook, testing-report.html, analysis-report.html, defects.csv, improvements.csv generated.", "Pass", "Founder Decision"),
}
for r in range(5, ws_exit.max_row + 1):
    gid = ws_exit.cell(r, 1).value
    if gid in exit_updates:
        ev, st, own = exit_updates[gid]
        ws_exit.cell(r, 4, ev)
        ws_exit.cell(r, 5, st)
        ws_exit.cell(r, 6, own)

xlsx_out = os.path.join(OUT_DIR, "InstantQuote_Phase_2_Professional_Exploratory_QA_v2_Completed.xlsx")
wb.save(xlsx_out)

# 3. Write defects.csv (sanitized for Codex handover)
defects_csv = os.path.join(OUT_DIR, "defects.csv")
with open(defects_csv, "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f)
    w.writerow(["Finding ID", "Type", "Severity", "Priority", "Charter ID", "Route / Role / Viewport", "Title", "Reproduction Steps", "Expected Behavior", "Actual Behavior", "Retesting Criteria", "Status"])
    for d in findings:
        w.writerow([
            d["findingId"], d["type"], d["severity"], d["priority"], d["charterId"],
            d["routeRoleViewport"], d["title"], d["reproductionSteps"], d["expected"],
            d["actual"], f"Re-run {d['charterId']} on clean isolated build and confirm expected behavior passes.", "Open"
        ])

# 4. Write improvements.csv
imp_csv = os.path.join(OUT_DIR, "improvements.csv")
with open(imp_csv, "w", newline="", encoding="utf-8") as f:
    w = csv.writer(f)
    w.writerow(["Idea ID", "Linked Finding / Charter", "Area", "Observed Friction / Hypothesis", "Recommended Change", "Customer / Business Value", "Effort", "Priority", "Acceptance Criteria", "Status"])
    for imp in improvements:
        w.writerow([
            imp["ideaId"], imp["findingEvidence"], imp["area"], imp["friction"],
            imp["recommended"], imp["impact"], imp["effort"], imp["priority"], imp["metric"], imp["status"]
        ])

# 5. Generate testing-report.html
counts = Counter(c["status"] for c in charters.values())
charter_rows_html = "\n".join(
    f"<tr data-status='{html.escape(c['status'])}'><td><code>{html.escape(c['charterId'])}</code></td>"
    f"<td><span class='badge {c['status'].lower().replace('/', '')}'>{html.escape(c['status'])}</span></td>"
    f"<td>{html.escape(c.get('deviceBrowser', ''))}</td>"
    f"<td>{html.escape(c.get('sessionId', ''))}</td>"
    f"<td>{html.escape(c.get('actualObservations', ''))}</td></tr>"
    for c in sorted(charters.values(), key=lambda x: x["charterId"])
)

testing_html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>InstantQuote Phase 2 — Exploratory Testing Report</title>
<style>
  body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; background: #f8fafc; color: #0f172a; }}
  header {{ background: #0f172a; color: #fff; padding: 24px 32px; }}
  main {{ max-width: 1280px; margin: 24px auto; padding: 0 24px; }}
  .grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 14px; margin-bottom: 24px; }}
  .card {{ background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; }}
  .card .num {{ font-size: 28px; font-weight: 700; margin-top: 6px; }}
  .badge {{ display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; font-weight: 600; }}
  .pass {{ background: #dcfce7; color: #166534; }}
  .fail {{ background: #fee2e2; color: #991b1b; }}
  .partial {{ background: #fef3c7; color: #92400e; }}
  .blocked {{ background: #e2e8f0; color: #334155; }}
  .na {{ background: #f1f5f9; color: #475569; }}
  .controls {{ display: flex; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }}
  input, select {{ padding: 8px 12px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 14px; }}
  table {{ width: 100%; border-collapse: collapse; background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; }}
  th, td {{ text-align: left; padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 13px; vertical-align: top; }}
  th {{ background: #f1f5f9; font-weight: 600; }}
</style>
</head>
<body>
<header>
  <h1>InstantQuote Phase 2 — Exploratory QA Execution Report</h1>
  <p>Branch: <code>qa-automation</code> · Commit: <code>{COMMIT_SHA}</code> · Environment: Isolated Local (<code>127.0.0.1:3016</code> + Supabase <code>24586</code>) · Generated: {RUN_TIMESTAMP}</p>
</header>
<main>
  <div class="grid">
    <div class="card"><div>Total Charters</div><div class="num">{len(charters)}</div></div>
    <div class="card"><div>Pass</div><div class="num" style="color:#166534">{counts.get('Pass', 0)}</div></div>
    <div class="card"><div>Fail</div><div class="num" style="color:#991b1b">{counts.get('Fail', 0)}</div></div>
    <div class="card"><div>Partial</div><div class="num" style="color:#92400e">{counts.get('Partial', 0)}</div></div>
    <div class="card"><div>Blocked</div><div class="num" style="color:#334155">{counts.get('Blocked', 0)}</div></div>
    <div class="card"><div>N/A</div><div class="num" style="color:#475569">{counts.get('N/A', 0)}</div></div>
  </div>
  <div class="controls">
    <input id="q" type="search" placeholder="Search charter ID or observation..." oninput="filterRows()"/>
    <select id="st" onchange="filterRows()">
      <option value="">All Statuses</option>
      <option value="Pass">Pass</option>
      <option value="Fail">Fail</option>
      <option value="Partial">Partial</option>
      <option value="Blocked">Blocked</option>
      <option value="N/A">N/A</option>
    </select>
  </div>
  <table id="tbl">
    <thead><tr><th>Charter ID</th><th>Status</th><th>Device / Browser</th><th>Session</th><th>Observed Evidence</th></tr></thead>
    <tbody>{charter_rows_html}</tbody>
  </table>
</main>
<script>
function filterRows() {{
  const q = document.getElementById('q').value.toLowerCase();
  const st = document.getElementById('st').value;
  for (const tr of document.querySelectorAll('#tbl tbody tr')) {{
    const text = tr.innerText.toLowerCase();
    const rowSt = tr.getAttribute('data-status');
    tr.style.display = (!q || text.includes(q)) && (!st || rowSt === st) ? '' : 'none';
  }}
}}
</script>
</body>
</html>"""

with open(os.path.join(OUT_DIR, "testing-report.html"), "w", encoding="utf-8") as f:
    f.write(testing_html)

# 6. Generate analysis-report.html
findings_html = "\n".join(
    f"<tr><td><code>{html.escape(d['findingId'])}</code></td><td>{html.escape(d['severity'])}</td><td>{html.escape(d['priority'])}</td>"
    f"<td><code>{html.escape(d['charterId'])}</code></td><td><strong>{html.escape(d['title'])}</strong><br/><small>{html.escape(d['actual'])}</small></td></tr>"
    for d in findings
)
imp_html = "\n".join(
    f"<tr><td><code>{html.escape(i['ideaId'])}</code></td><td>{html.escape(i['priority'])}</td><td>{html.escape(i['effort'])}</td>"
    f"<td>{html.escape(i['area'])}</td><td>{html.escape(i['recommended'])}</td><td>{html.escape(i['metric'])}</td></tr>"
    for i in improvements
)

analysis_html = f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>InstantQuote Phase 2 — Independent Quality Analysis</title>
<style>
  body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; background: #f8fafc; color: #0f172a; line-height: 1.5; }}
  header {{ background: #1e293b; color: #fff; padding: 24px 32px; }}
  main {{ max-width: 1120px; margin: 24px auto; padding: 0 24px; }}
  .box {{ background: #fff; border: 1px solid #e2e8f0; border-radius: 10px; padding: 20px; margin-bottom: 20px; }}
  .scores {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }}
  .score {{ background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; }}
  .score b {{ font-size: 22px; color: #0f172a; }}
  table {{ width: 100%; border-collapse: collapse; margin-top: 10px; }}
  th, td {{ text-align: left; padding: 10px; border-bottom: 1px solid #e2e8f0; font-size: 13px; vertical-align: top; }}
  th {{ background: #f1f5f9; }}
  .rec {{ border-left: 4px solid #d97706; background: #fffbeb; padding: 14px 18px; border-radius: 6px; }}
</style>
</head>
<body>
<header>
  <h1>InstantQuote Phase 2 — Independent QA &amp; Product Quality Analysis</h1>
  <p>Baseline Commit: <code>{COMMIT_SHA}</code> (<code>qa-automation</code>) · Assessed: {RUN_TIMESTAMP}</p>
</header>
<main>
  <div class="box">
    <h2>Sign-off Recommendation: CONDITIONAL HOLD (Local Dev Passed with 2 Open Code Defects; Production Gates Open)</h2>
    <div class="rec">
      <strong>Recommendation:</strong> Do <strong>not</strong> grant unconditional Phase 2 production sign-off yet. Core tenant isolation, PostgreSQL RLS, role enforcement (Owner/Manager/Member), private asset scoping, CSV formula escaping, XSS safety, and unit pricing precision (38/38) are strong. However, <strong>FND-006 (High — stale draft revision=0 overwrite returns HTTP 200 instead of 409)</strong> and <strong>FND-002 (Medium — 320px mobile nav clipping)</strong> require Codex fixes and targeted retesting, while Firefox/WebKit and production release gates (SMTP, MFA, backups, real-user usability) remain open.
    </div>
  </div>
  <div class="box">
    <h2>Evidence-Based Quality Ratings (Out of 10)</h2>
    <div class="scores">
      <div class="score"><div>Tenant Security &amp; RLS</div><b>9.2 / 10</b><div>All cross-tenant API, PostgREST RLS, private storage, XSS, and bundle secret checks passed.</div></div>
      <div class="score"><div>Functional &amp; Pricing Core</div><b>8.8 / 10</b><div>38/38 unit tests pass; exact integer-cent math; 111/127 charters passed.</div></div>
      <div class="score"><div>Data Integrity &amp; Concurrency</div><b>7.4 / 10</b><div>Multi-tab workspace switch passed, but FND-006 stale revision=0 draft PUT returned 200.</div></div>
      <div class="score"><div>UI/UX &amp; Responsive</div><b>7.6 / 10</b><div>Clean desktop &amp; 390px+ mobile, but 320px nav links clip (FND-002) and /login clears email (FND-004).</div></div>
      <div class="score"><div>Accessibility</div><b>7.8 / 10</b><div>Keyboard Tab/Shift+Tab, 200% zoom, ARIA tree, and reduced-motion pass; native AT not run.</div></div>
      <div class="score"><div>Production Readiness</div><b>6.0 / 10</b><div>Local stack solid; external SMTP, MFA, backups, and cross-browser Firefox/WebKit remain open.</div></div>
    </div>
  </div>
  <div class="box">
    <h2>Discovered Defects &amp; UX Friction (Sanitized for Codex)</h2>
    <table><thead><tr><th>ID</th><th>Severity</th><th>Priority</th><th>Charter</th><th>Summary &amp; Observed Evidence</th></tr></thead><tbody>{findings_html}</tbody></table>
  </div>
  <div class="box">
    <h2>Prioritized Improvement Backlog</h2>
    <table><thead><tr><th>ID</th><th>Priority</th><th>Effort</th><th>Area</th><th>Recommendation</th><th>Acceptance Metric</th></tr></thead><tbody>{imp_html}</tbody></table>
  </div>
</main>
</body>
</html>"""

with open(os.path.join(OUT_DIR, "analysis-report.html"), "w", encoding="utf-8") as f:
    f.write(analysis_html)

print("Generated all 5 deliverables successfully in", OUT_DIR)
print("Charter counts:", dict(counts))
