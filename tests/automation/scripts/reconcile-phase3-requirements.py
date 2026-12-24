#!/usr/bin/env python3
"""Reconcile all 654 Phase 3 requirements from actual executed batch, unit, integration, and Playwright evidence.

Zero stage-level auto-pass fallback: any requirement lacking executed passing evidence
is marked UNVERIFIED (or PARTIAL / BLOCKED / DEFERRED when external gates apply).
"""

import json
import os
import re
import subprocess
from pathlib import Path

try:
    import openpyxl
except ImportError:
    openpyxl = None

REPO = Path(__file__).resolve().parents[3]
ARTIFACTS = Path(os.environ.get("QA_PHASE3_ARTIFACTS", REPO / "reports/phase3"))
WB_PATH = REPO / "reports/phase3/InstantQuote_Phase_3_Comprehensive_QA_Test_Cases.xlsx"
MANIFEST_PATH = REPO / "reports/phase3/manifest.json"
EVIDENCE_MAP_PATH = REPO / "tests/automation/traceability/phase3-requirement-evidence-map.json"

GRANULAR_SHEETS = [
    "Pricing cases",
    "Field cases",
    "Template cases",
    "Regional cases",
    "Entitlement cases",
    "Security cases",
    "E2E and manual",
    "Release and quality",
]


def resolve_commit() -> str:
    if os.environ.get("QA_APP_COMMIT"):
        return os.environ["QA_APP_COMMIT"]
    try:
        out = subprocess.check_output(
            ["git", "rev-parse", "--short", "HEAD"],
            cwd=REPO,
            text=True,
            stderr=subprocess.DEVNULL,
        ).strip()
        return out or "unknown"
    except Exception:
        return "unknown"


def read_json(path: Path):
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def expand_req_ids(raw: str | None) -> list[str]:
    if not raw:
        return []
    out = []
    for token in re.split(r"[,;\n]+", str(raw)):
        t = token.strip()
        if not t:
            continue
        m = re.match(r"^(F\d+)-(\d+)[–-](?:F\d+-)?(\d+)$", t)
        if m:
            prefix, a, b = m.group(1), int(m.group(2)), int(m.group(3))
            width = len(m.group(2))
            for n in range(a, b + 1):
                out.append(f"{prefix}-{str(n).zfill(width)}")
        else:
            out.append(t)
    return out


def collect_runner_evidence() -> dict:
    unit_by_file: dict[str, list[str]] = {}
    int_by_name: dict[str, list[str]] = {}
    pw_by_id: dict[str, list[str]] = {}
    pw_by_file: dict[str, list[str]] = {}

    unit = read_json(REPO / "reports/unit-results.json")
    for t in (unit or {}).get("tests", []):
        f = t.get("file", "")
        if f:
            unit_by_file.setdefault(f, []).append(t.get("status", "failed"))

    integ = read_json(REPO / "reports/integration-results.json")
    for t in (integ or {}).get("tests", []):
        st = t.get("status", "failed")
        name = t.get("name", "")
        if name:
            int_by_name.setdefault(name, []).append(st)
        for p in t.get("parentSuites", []):
            int_by_name.setdefault(p, []).append(st)

    pw = read_json(REPO / "reports/results.json")
    def walk_pw(suite):
        for spec in suite.get("specs", []):
            file = (spec.get("file") or suite.get("file") or "").replace("\\", "/")
            full_file = f"tests/automation/specs/{file}" if file and not file.startswith("tests/") else file
            for te in spec.get("tests", []):
                results = te.get("results", [])
                latest = results[-1] if results else {}
                anns = te.get("annotations") or latest.get("annotations") or []
                blocked = any(a.get("type") == "blocked" for a in anns)
                tc_ann = next((a.get("description", "") for a in anns if a.get("type") == "testCaseId"), "")
                ids = [x.strip() for x in tc_ann.split(",") if x.strip()] if tc_ann else re.findall(r"(?:TC|P3)-[A-Z0-9.-]+", spec.get("title", ""))
                st = "passed"
                if blocked:
                    st = "blocked"
                elif te.get("status") == "flaky":
                    st = "flaky"
                elif te.get("status") == "skipped" or latest.get("status") == "skipped":
                    st = "skipped"
                elif te.get("status") == "unexpected" or latest.get("status") in ("failed", "timedOut"):
                    st = "failed"
                for cid in ids:
                    pw_by_id.setdefault(cid, []).append(st)
                if full_file:
                    pw_by_file.setdefault(full_file, []).append(st)
        for child in suite.get("suites", []):
            walk_pw(child)

    for root in (pw or {}).get("suites", []):
        walk_pw(root)

    return {"unit_by_file": unit_by_file, "int_by_name": int_by_name, "pw_by_id": pw_by_id, "pw_by_file": pw_by_file}


def load_batch_cases() -> tuple[dict[str, dict], dict[str, dict]]:
    by_id: dict[str, dict] = {}
    pack_totals: dict[str, dict[str, int]] = {}
    batch_files = [
        ("Pricing cases", "reports/phase3/batch2-pricing-results.json"),
        ("Field cases", "reports/phase3/batch3-fields-results.json"),
        ("Template cases", "reports/phase3/batch4-templates-results.json"),
        ("Regional cases", "reports/phase3/batch5-regional-results.json"),
        ("Entitlement cases", "reports/phase3/batch6-entitlements-results.json"),
        ("Security cases", "reports/phase3/batch7-security-results.json"),
        ("E2E and manual", "reports/phase3/batch8-10-e2e-results.json"),
        ("Release and quality", "reports/phase3/batch11-release-results.json"),
    ]
    for sname, rel in batch_files:
        data = read_json(ARTIFACTS / Path(rel).name)
        counts = {"Pass": 0, "Fail": 0, "Blocked": 0, "Deferred": 0, "Not run": 0}
        for c in (data or {}).get("cases", []):
            cid = c.get("caseId")
            st = c.get("status") or "Not run"
            counts[st] = counts.get(st, 0) + 1
            if cid:
                by_id[cid] = {
                    "caseId": cid,
                    "sheet": sname,
                    "status": st,
                    "defectId": c.get("defectId") or "",
                    "actual": str(c.get("actualResult") or "")[:160],
                }
        pack_totals[sname] = counts
    return by_id, pack_totals


def resolve_ref_statuses(ref: str, runner: dict) -> list[str]:
    if ref.endswith(".test.ts"):
        return runner["unit_by_file"].get(ref, [])
    if ".integration.mjs#" in ref:
        name = ref.split("#", 1)[1]
        return runner["int_by_name"].get(name, [])
    if ref.endswith(".spec.ts"):
        return runner["pw_by_file"].get(ref, [])
    return []


def evaluate_requirement(rid: str, links: list[dict], ev_map: dict, batch_cases: dict[str, dict], runner: dict) -> tuple[str, str, str, str]:
    mapping = ev_map.get("requirementMappings", {}).get(rid, {})
    ext_gate = ev_map.get("externalAcceptanceGates", {}).get(rid)

    all_links = list(links)
    seen_ids = {x["caseId"] for x in all_links}
    for cid in mapping.get("cases", []):
        if cid in seen_ids:
            continue
        if cid in batch_cases:
            all_links.append(batch_cases[cid])
            seen_ids.add(cid)
        elif cid in runner["pw_by_id"]:
            sts = runner["pw_by_id"][cid]
            st = "Fail" if "failed" in sts else ("Blocked" if "blocked" in sts else ("Pass" if "passed" in sts or "flaky" in sts else "Not run"))
            all_links.append({"caseId": cid, "sheet": "Playwright", "status": st, "defectId": "", "actual": f"Playwright statuses={sts}"})
            seen_ids.add(cid)

    ref_passes = 0
    ref_fails = 0
    ref_labels = []
    for ref in mapping.get("refs", []):
        sts = resolve_ref_statuses(ref, runner)
        if not sts:
            continue
        ref_labels.append(ref)
        if any(s == "failed" for s in sts):
            ref_fails += 1
        elif any(s in ("passed", "flaky") for s in sts):
            ref_passes += 1

    fails = [x for x in all_links if x["status"] == "Fail"]
    passes = [x for x in all_links if x["status"] == "Pass"]
    blocked = [x for x in all_links if x["status"] == "Blocked"]
    deferred = [x for x in all_links if x["status"] == "Deferred"]
    defect_ids = sorted({x["defectId"] for x in fails if x.get("defectId")})
    link_names = [x["caseId"] for x in all_links] + ref_labels
    sample_links = ", ".join(link_names[:6]) + (f" (+{len(link_names) - 6} more)" if len(link_names) > 6 else "")

    total_fails = len(fails) + ref_fails
    total_passes = len(passes) + ref_passes

    if total_fails > 0:
        verdict = "PARTIAL" if total_passes > 0 else "MISSING"
        return "Fail", verdict, f"{total_fails} failed check(s); {total_passes} passed ({sample_links})", ", ".join(defect_ids)

    if ext_gate:
        if ext_gate["verdict"] == "BLOCKED":
            return ext_gate["status"], "BLOCKED", f"{ext_gate['reason']} ({sample_links})", ""
        if total_passes == 0 and len(blocked) == 0 and len(deferred) == 0:
            return "Not run", "UNVERIFIED", f"No executed evidence in current run ({sample_links or 'unmapped'})", ""
        return "Blocked" if ext_gate["verdict"] == "PARTIAL" else ext_gate["status"], ext_gate["verdict"], f"{ext_gate['reason']} ({sample_links})", ""

    if deferred and total_passes == 0:
        return "Deferred", "DEFERRED", f"Deferred: {deferred[0]['actual']} ({sample_links})", ""

    if blocked and total_passes == 0:
        return "Blocked", "BLOCKED", f"Blocked: {blocked[0]['actual']} ({sample_links})", ""

    if total_passes > 0:
        note = f"Verified via {len(passes)} batch case(s) and {ref_passes} unit/integration suite(s) ({sample_links})"
        if blocked:
            note += f"; {len(blocked)} manual/external item(s) Blocked"
        if deferred:
            note += f"; {len(deferred)} billing item(s) Deferred"
        return "Pass", "VERIFIED WORKING", note, ""

    return "Not run", "UNVERIFIED", "No executed test evidence found in current run (stage fallback removed).", ""


def main():
    commit = resolve_commit()
    manifest = read_json(MANIFEST_PATH)
    ev_map = read_json(EVIDENCE_MAP_PATH) or {"requirementMappings": {}, "externalAcceptanceGates": {}}
    runner = collect_runner_evidence()
    batch_cases, batch_pack_totals = load_batch_cases()

    req_links: dict[str, list[dict]] = {}
    pack_totals: dict[str, dict[str, int]] = {}

    wb = openpyxl.load_workbook(WB_PATH) if openpyxl and WB_PATH.exists() else None
    if wb:
        for sname in GRANULAR_SHEETS:
            ws = wb[sname]
            counts = {"Pass": 0, "Fail": 0, "Blocked": 0, "Deferred": 0, "Not run": 0}
            for row in ws.iter_rows(min_row=2, values_only=True):
                cid, stage, req_raw = row[0], row[1], row[2]
                status, actual, defect_id = row[12], row[13], row[14]
                if not cid:
                    continue
                if cid in batch_cases:
                    status = batch_cases[cid]["status"]
                    actual = batch_cases[cid]["actual"]
                    defect_id = batch_cases[cid]["defectId"]
                counts[status] = counts.get(status, 0) + 1
                for rid in expand_req_ids(req_raw):
                    req_links.setdefault(rid, []).append({
                        "caseId": cid, "sheet": sname, "stage": str(stage),
                        "status": status, "defectId": defect_id or "", "actual": str(actual or "")[:160],
                    })
            pack_totals[sname] = counts
    else:
        for c in (manifest or {}).get("cases", []):
            sname = c.get("sheet")
            if sname not in GRANULAR_SHEETS:
                continue
            cid = c.get("caseId")
            bc = batch_cases.get(cid, {"caseId": cid, "sheet": sname, "status": "Not run", "defectId": "", "actual": ""})
            pack_totals.setdefault(sname, {"Pass": 0, "Fail": 0, "Blocked": 0, "Deferred": 0, "Not run": 0})
            pack_totals[sname][bc["status"]] = pack_totals[sname].get(bc["status"], 0) + 1
            for rid in expand_req_ids(c.get("requirementIds")):
                req_links.setdefault(rid, []).append(bc)

    req_counts = {"Pass": 0, "Fail": 0, "Blocked": 0, "Deferred": 0, "Not run": 0}
    verdict_counts: dict[str, int] = {}
    req_status_by_id: dict[str, dict] = {}

    if wb:
        ws_req = wb["Requirement checks"]
        for r_idx in range(2, ws_req.max_row + 1):
            cid = ws_req.cell(r_idx, 1).value
            rid = str(ws_req.cell(r_idx, 3).value or "").strip()
            if not cid:
                continue
            status, verdict, actual, d_ids = evaluate_requirement(rid, req_links.get(rid, []), ev_map, batch_cases, runner)
            ws_req.cell(r_idx, 13, status)
            ws_req.cell(r_idx, 14, actual[:32000])
            ws_req.cell(r_idx, 15, d_ids)
            ws_req.cell(r_idx, 16, f"reconcile-phase3-requirements.py @ {commit}")
            req_counts[status] = req_counts.get(status, 0) + 1
            verdict_counts[verdict] = verdict_counts.get(verdict, 0) + 1
            req_status_by_id[rid] = {"verdict": verdict, "links": actual[:200], "gap": d_ids or (actual if verdict != "VERIFIED WORKING" else "")}

        ws_map = wb["Requirement map"]
        for r_idx in range(2, ws_map.max_row + 1):
            rid = str(ws_map.cell(r_idx, 1).value or "").strip()
            info = req_status_by_id.get(rid)
            if not info:
                continue
            ws_map.cell(r_idx, 8, info["verdict"])
            ws_map.cell(r_idx, 9, info["links"])
            ws_map.cell(r_idx, 10, info["gap"])
        wb.save(ARTIFACTS / WB_PATH.name)
    else:
        for c in (manifest or {}).get("cases", []):
            if c.get("sheet") != "Requirement checks":
                continue
            rid = (c.get("requirementIds") or "").strip()
            status, verdict, actual, _ = evaluate_requirement(rid, req_links.get(rid, []), ev_map, batch_cases, runner)
            req_counts[status] = req_counts.get(status, 0) + 1
            verdict_counts[verdict] = verdict_counts.get(verdict, 0) + 1

    summary = {
        "commit": commit,
        "packTotals": pack_totals,
        "requirementChecks": req_counts,
        "requirementMapVerdicts": verdict_counts,
        "batchTotalsWithSupplemental": batch_pack_totals,
    }
    (ARTIFACTS / "reconciliation-summary.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
    print("Reconciliation complete (workbookSaved=" + str(bool(wb)) + "):")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
