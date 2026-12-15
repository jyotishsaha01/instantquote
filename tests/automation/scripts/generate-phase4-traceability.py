#!/usr/bin/env python3
"""
Generate machine-readable Phase 4 QA traceability manifest from the approved
Phase 4 Manual Test Cases workbook and STATUS.md disposition baseline.

Usage:
  python3 tests/automation/scripts/generate-phase4-traceability.py [--verify]
"""

from __future__ import annotations

import json
import re
import sys
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

S_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
NS = {"s": S_NS, "r": R_NS}

REPO_ROOT = Path(__file__).resolve().parents[3]
WORKBOOK_PATH = REPO_ROOT / "resources" / "qa" / "InstantQuote_Phase_4_Manual_Test_Cases.xlsx"
OUTPUT_PATH = REPO_ROOT / "tests" / "automation" / "traceability" / "phase4-traceability.json"

APP_BASELINE_SHA = "d53fc4d1977f6784b56220fba58ed1a24326f717"
APP_BASELINE_SHORT = "d53fc4d"

CODEX_UNVERIFIED = {"IE34", "IE47", "SQ24", "HC17"}
CODEX_DEFERRED = {"IE42"}
CODEX_BLOCKED = {"IE39", "EN16", "RT09", "RT18"}
CODEX_PARTIAL = {
    "HP11",
    "CE12",
    "IE03", "IE11", "IE12", "IE13", "IE18", "IE26", "IE27", "IE28", "IE36", "IE38", "IE41", "IE48",
    "PW07", "PW15", "PW16", "PW17",
    "SQ03", "SQ04", "SQ05", "SQ06", "SQ11", "SQ19", "SQ21", "SQ22",
    "HC08", "HC09", "HC11", "HC12", "HC13",
    "ES30",
    "LM12",
    "PDF11",
    "QA15",
    "EN09", "EN14", "EN17",
    "BA15",
    "SP14", "SP15", "SP16", "SP18", "SP19", "SP23",
    "RT01", "RT03", "RT04", "RT07", "RT08", "RT10", "RT11",
}

DEF_GATES = [
    {"id": "DEF-01", "classification": "Unresolved policy", "summary": "Subscription downgrade, grace periods, premium live forms and entitlement transitions. Obtain approval before commercial activation."},
    {"id": "DEF-02", "classification": "Outstanding verification", "summary": "Independent QA, physical iOS/Android, external website rendering and mobile installation, Safari/Firefox hosted interactions, manual accessibility and screen readers, real-user onboarding and production performance."},
    {"id": "DEF-03", "classification": "Outstanding production readiness and verification", "summary": "Amazon SES production access and credentials, verified sender, domain authentication, production configuration set, signed SNS and production deliverability."},
    {"id": "DEF-04", "classification": "Outstanding release and verification", "summary": "WordPress directory listing and end-to-end installation on a public HTTPS business site (plugin 0.2.0 required for popup switching)."},
    {"id": "DEF-05", "classification": "Outstanding verification", "summary": "Live Wix editor placement, rendering and responsive behavior on a public site."},
    {"id": "DEF-06", "classification": "Outstanding verification", "summary": "Physical Android/iOS and printed QR scans, installed sharing targets, actual email composers and native WhatsApp and telephone handoffs."},
    {"id": "DEF-07", "classification": "Deferred implementation", "summary": "Extend PDF character and font coverage. Unsupported characters return a clear export error and leave the stored quotation intact."},
    {"id": "DEF-08", "classification": "Unresolved policy and verification", "summary": "Review private quotation validity (up to 30 days) and continued booking access in Phase 4.16."},
    {"id": "DEF-09", "classification": "Unresolved workflow", "summary": "Review structured alternative-date flow in Phase 4.16; customers currently discuss alternatives directly with the business."},
    {"id": "DEF-10", "classification": "Scheduled future development", "summary": "Live payment provider integration and commercial billing in Phase 6."},
]

BATCH_CATALOG = [
    {"batch": "A", "name": "Framework Foundation & Traceability", "stages": ["Setup"], "scope": "Framework architecture, 381-req/122-case traceability, factories, oracle, CI & dashboard extensions (no app test execution)"},
    {"batch": "B", "name": "Public Presence, Website Integration, Popup Widget, Sharing/QR & Health Checker", "stages": ["4.1", "4.2", "4.3", "4.4", "4.5", "4.6"], "scope": "Hosted links, public customer experience, WordPress/Wix/embed wizard, popup widget, QR/share, and HC01–HC28 incl. HC17 automatic recovery"},
    {"batch": "C", "name": "Enquiries, Lead Management, Quotations, Revisions & PDF Generation", "stages": ["4.7", "4.8", "4.9", "4.10"], "scope": "3-step enquiry submission, lead inbox & CSV safety, quotation editor/revisions, Elegant/Modern A4 PDF & CJK boundaries"},
    {"batch": "D", "name": "Acceptance, Booking Requests, Transactional Email & Business Analytics", "stages": ["4.11", "4.12", "4.13", "4.14"], "scope": "Private quote acceptance, booking request lifecycle, Mailpit/SES worker & webhooks, 6-channel conversion analytics & 1,350/187/74 oracle"},
    {"batch": "E", "name": "Security, Authorization, SSRF, RLS, Privacy & Concurrency", "stages": ["4.15"], "scope": "Multi-tenant isolation, RBAC, token entropy/revocation, SSRF DNS pinning, HMAC widget/SNS replay, fixed-point server recalculation"},
    {"batch": "F", "name": "Mandatory End-to-End Business & Customer Journeys", "stages": ["4.16"], "scope": "All 25 mandatory end-to-end journeys (IQ-P4-E2E-TC001..025) and multi-actor state workflows"},
    {"batch": "G", "name": "Exploratory, Seeded Chaos, Network Fault Injection & Restart Recovery", "stages": ["4.16"], "scope": "Seed-412 randomized/monkey runs, double-submit/back-button races, fault injection, multi-tab conflicts, notification worker restart recovery"},
    {"batch": "H", "name": "Performance, Volume, Memory Stability & Accessibility", "stages": ["4.16"], "scope": "Local p95 load/budget checks, 50-line PDF stress, zero-overflow 320–1440px responsive sweeps, keyboard/WCAG automation checks"},
    {"batch": "I", "name": "Cross-Browser & Phase 1–3 Regression Suite", "stages": ["4.16", "Reg 1-3"], "scope": "Chromium/Firefox/WebKit coverage and IQ-P4-REG-TC001..012 backward compatibility checks"},
    {"batch": "J", "name": "Consolidated Full Execution, Traceability Reconciliation & Sign-Off Report", "stages": ["All"], "scope": "Complete Phase 1–4 execution gate, requirement disposition reconciliation, DEF-01..DEF-10 review"},
]

PLANNED_ADDITIONAL_SCENARIOS = [
    {
        "id": "P4-AUTO-HC17-01",
        "requirementIds": ["HC17", "HC05", "HC06", "HC08", "HC26"],
        "batch": "B",
        "stage": "4.6",
        "category": "Recovery",
        "tags": ["@phase4", "@integration", "@health", "@smoke"],
        "title": "HC17 automatic recovery transition after transient check failure and republish version revalidation",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-AUTO-SEC-01",
        "requirementIds": ["IE56", "IE57", "IE65", "SP01", "SP12", "SP16"],
        "batch": "E",
        "stage": "4.15",
        "category": "Security",
        "tags": ["@phase4", "@security", "@ssrf"],
        "title": "SSRF private IPv4/IPv6/cloud-metadata block, redirect hop validation, and per-workspace scanner rate limit",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-AUTO-SEC-02",
        "requirementIds": ["EN05", "EN15", "SP04", "SP08", "SP13", "SP17"],
        "batch": "E",
        "stage": "4.15",
        "category": "Security",
        "tags": ["@phase4", "@security", "@email"],
        "title": "Unsigned/tampered/wrong-topic SES SNS notification rejection, Free plan email API 403, and spoofed X-Forwarded-For bypass resistance",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-AUTO-SEC-03",
        "requirementIds": ["IE37", "PW14", "QA05", "BR12", "SP06", "SP09", "SP10"],
        "batch": "E",
        "stage": "4.15",
        "category": "Security",
        "tags": ["@phase4", "@security", "@tamper"],
        "title": "Client totalCents/revision/currency tampering on acceptance, forged postMessage height source, and cross-workspace token IDOR",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-AUTO-CHAOS-01",
        "requirementIds": ["CE10", "ES18", "ES28", "LM14", "QM15", "QA10", "BR07"],
        "batch": "G",
        "stage": "4.16",
        "category": "Exploratory / Seeded",
        "tags": ["@phase4", "@exploratory", "@concurrency"],
        "title": "Seed-412 deterministic random-walk monkey exploration across builder, public quote, leads CSV/notes, and double-click acceptance/booking",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-AUTO-RESIL-01",
        "requirementIds": ["ES14", "QM19", "QA11", "EN08", "EN14", "HC17"],
        "batch": "G",
        "stage": "4.16",
        "category": "Fault / Restart",
        "tags": ["@phase4", "@exploratory", "@email"],
        "title": "Network offline/503 fault injection during save/accept/booking and notification worker SIGTERM restart recovery without duplicate Mailpit sends",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-AUTO-MATH-01",
        "requirementIds": ["ES15", "QM08", "PDF06", "BA10", "BA15"],
        "batch": "C",
        "stage": "4.9",
        "category": "Financial & Analytics Oracle",
        "tags": ["@phase4", "@pricing", "@analytics"],
        "title": "Independent fixed-point integer cent oracle ($2,349 -> $2,114.10 / $499.75) and 1,350/187/74/13.9% analytics reconciliation",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-AUTO-PERF-01",
        "requirementIds": ["PDF09", "PDF11", "SP22", "SP24", "BA16"],
        "batch": "H",
        "stage": "4.16",
        "category": "Performance & Volume",
        "tags": ["@phase4", "@performance"],
        "title": "50-line PDF pagination stress, concurrent view deduplication under load, and p95 API latency budget validation",
        "executionStatus": "Not Run",
    },
]


def col_idx(ref: str) -> int:
    c = "".join(ch for ch in ref if ch.isalpha())
    v = 0
    for ch in c:
        v = v * 26 + ord(ch) - 64
    return v - 1


def read_sheet(z: zipfile.ZipFile, sst: list[str], target: str) -> list[dict[int, str]]:
    t = target.lstrip("/")
    if not t.startswith("xl/"):
        t = "xl/" + t
    root = ET.fromstring(z.read(t))
    rows: list[dict[int, str]] = []
    for row in root.findall(".//s:sheetData/s:row", NS):
        vals: dict[int, str] = {}
        for c in row.findall("s:c", NS):
            idx = col_idx(c.attrib["r"])
            tp = c.attrib.get("t", "")
            v_el = c.find("s:v", NS)
            if tp == "s" and v_el is not None:
                vals[idx] = sst[int(v_el.text)]
            elif tp == "inlineStr":
                vals[idx] = "".join(x.text or "" for x in c.iter(f"{{{S_NS}}}t"))
            elif v_el is not None:
                vals[idx] = v_el.text
        rows.append(vals)
    return rows


def normalize_stage(raw_stage: str, sheet_name: str, test_case_id: str) -> str:
    if test_case_id.startswith("IQ-P4-REG-"):
        return "Reg 1-3"
    m = re.search(r"(\d+\.\d+)", raw_stage or sheet_name)
    if m:
        return m.group(1)
    return raw_stage.strip() or sheet_name


def batch_for_case(stage: str, test_case_id: str) -> str:
    if stage in {"4.1", "4.2", "4.3", "4.4", "4.5", "4.6"}:
        return "B"
    if stage in {"4.7", "4.8", "4.9", "4.10"}:
        return "C"
    if stage in {"4.11", "4.12", "4.13", "4.14"}:
        return "D"
    if stage == "4.15":
        return "E"
    if test_case_id in {"IQ-P4-E2E-TC026", "IQ-P4-E2E-TC027", "IQ-P4-E2E-TC028"}:
        return "G"
    if test_case_id == "IQ-P4-E2E-TC029":
        return "H"
    if test_case_id.startswith("IQ-P4-REG-"):
        return "I"
    if stage == "4.16":
        return "F"
    return "J"


def batch_for_stage(stage: str) -> str:
    if stage in {"4.1", "4.2", "4.3", "4.4", "4.5", "4.6"}:
        return "B"
    if stage in {"4.7", "4.8", "4.9", "4.10"}:
        return "C"
    if stage in {"4.11", "4.12", "4.13", "4.14"}:
        return "D"
    if stage == "4.15":
        return "E"
    return "F"


def classify_coverage(elig: str) -> str:
    low = (elig or "").lower()
    if "external" in low:
        return "Partial (Automated + External/Manual Gate)"
    if "inspection" in low:
        return "Manual / Visual Inspection"
    if low == "manual ui":
        return "Automatable (UI + Manual Confirmation)"
    return "Automatable"


def codex_disposition(req_id: str) -> str:
    if req_id in CODEX_UNVERIFIED:
        return "Unverified"
    if req_id in CODEX_DEFERRED:
        return "Deferred"
    if req_id in CODEX_BLOCKED:
        return "Blocked"
    if req_id in CODEX_PARTIAL:
        return "Partial"
    return "Verified"


def split_ids(raw: str) -> list[str]:
    return [tok.strip() for tok in re.split(r"[,;\n]+", raw or "") if tok.strip()]


def parse_workbook() -> dict:
    if not WORKBOOK_PATH.exists():
        raise FileNotFoundError(f"Workbook not found: {WORKBOOK_PATH}")

    with zipfile.ZipFile(WORKBOOK_PATH) as z:
        sst = [
            "".join(t.text or "" for t in si.iter(f"{{{S_NS}}}t"))
            for si in ET.fromstring(z.read("xl/sharedStrings.xml"))
        ]
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        rels = {
            r.attrib["Id"]: r.attrib["Target"]
            for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        }

        sheets: dict[str, list[dict[int, str]]] = {}
        for sh in wb.findall(".//s:sheet", NS):
            name = sh.attrib["name"]
            rid = sh.attrib[f"{{{R_NS}}}id"]
            sheets[name] = read_sheet(z, sst, rels[rid])

    # Parse Requirements (381)
    rtm_rows = sheets.get("Requirement Traceability Matrix", [])
    requirements = []
    seen_req_ids = set()
    for r in rtm_rows[3:]:
        req_id = (r.get(0) or "").strip()
        if not req_id:
            continue
        if req_id in seen_req_ids:
            raise ValueError(f"Duplicate requirement ID: {req_id}")
        seen_req_ids.add(req_id)
        stage_raw = (r.get(1) or "").strip()
        stage_m = re.match(r"(\d+\.\d+)", stage_raw)
        stage_num = stage_m.group(1) if stage_m else stage_raw
        disp = codex_disposition(req_id)
        requirements.append({
            "requirementId": req_id,
            "stage": stage_num,
            "stageLabel": stage_raw,
            "text": (r.get(2) or "").strip(),
            "mappedCaseIds": split_ids(r.get(3, "")),
            "verificationMethods": (r.get(4) or "").strip(),
            "codexDisposition": disp,
            "isPriority61": disp != "Verified",
            "isHc17Priority": req_id == "HC17",
            "plannedBatch": batch_for_stage(stage_num),
            "qaExecutionStatus": "Not Run",
            "qaVerdict": "UNVERIFIED",
        })

    # Parse Cases (122)
    cases = []
    seen_case_ids = set()
    e2e_count = 0
    prior_reg_count = 0
    for sheet_name, rows in sheets.items():
        if not (sheet_name.startswith("Phase 4.") or sheet_name == "Previous Phase Regression"):
            continue
        for r in rows[3:]:
            tc_id = (r.get(0) or "").strip()
            if not tc_id:
                continue
            if tc_id in seen_case_ids:
                raise ValueError(f"Duplicate test case ID: {tc_id}")
            seen_case_ids.add(tc_id)
            if tc_id.startswith("IQ-P4-E2E-"):
                e2e_count += 1
            if tc_id.startswith("IQ-P4-REG-"):
                prior_reg_count += 1
            raw_phase_mod = (r.get(1) or "").strip()
            stage = normalize_stage(raw_phase_mod, sheet_name, tc_id)
            req_ids = split_ids(r.get(2, ""))
            elig = (r.get(23) or "").strip()
            cases.append({
                "testCaseId": tc_id,
                "sheet": sheet_name,
                "stage": stage,
                "phaseAndModule": raw_phase_mod,
                "requirementIds": req_ids,
                "scenario": (r.get(3) or "").strip(),
                "title": (r.get(4) or "").strip(),
                "testType": (r.get(5) or "").strip(),
                "priority": (r.get(6) or "").strip(),
                "applicablePlan": (r.get(7) or "").strip(),
                "userRole": (r.get(8) or "").strip(),
                "preconditions": (r.get(9) or "").strip(),
                "testDataReference": (r.get(10) or "").strip(),
                "steps": (r.get(11) or "").strip(),
                "stepExpected": (r.get(12) or "").strip(),
                "overallExpected": (r.get(13) or "").strip(),
                "postconditions": (r.get(14) or "").strip(),
                "environment": (r.get(15) or "").strip(),
                "browserDevice": (r.get(16) or "").strip(),
                "actualResult": (r.get(17) or "").strip(),
                "executionStatus": (r.get(18) or "Not Run").strip() or "Not Run",
                "defectId": (r.get(19) or "").strip() or None,
                "evidenceReference": (r.get(20) or "").strip() or None,
                "executedBy": (r.get(21) or "").strip() or None,
                "executionDate": (r.get(22) or "").strip() or None,
                "automationEligibility": elig,
                "coverageClass": classify_coverage(elig),
                "remarks": (r.get(24) or "").strip(),
                "plannedBatch": batch_for_case(stage, tc_id),
                "touchesPriority61": any(codex_disposition(rid) != "Verified" for rid in req_ids),
                "touchesHc17": "HC17" in req_ids,
            })

    # Parse Test Data (22) & Devices (16)
    test_data = [
        {
            "ref": (r.get(0) or "").strip(),
            "purpose": (r.get(1) or "").strip(),
            "setupAndInputs": (r.get(2) or "").strip(),
            "expectedOracle": (r.get(3) or "").strip(),
            "source": (r.get(4) or "").strip(),
        }
        for r in sheets.get("Test Data", [])[3:]
        if (r.get(0) or "").strip()
    ]
    devices = [
        {
            "id": (r.get(0) or "").strip(),
            "os": (r.get(1) or "").strip(),
            "browser": (r.get(2) or "").strip(),
            "environment": (r.get(3) or "").strip(),
            "viewport": (r.get(4) or "").strip(),
            "scope": (r.get(5) or "").strip(),
            "notes": (r.get(6) or "").strip(),
        }
        for r in sheets.get("Device and Browser Matrix", [])[3:]
        if (r.get(0) or "").strip()
    ]

    # Validation gates
    if len(requirements) != 381:
        raise ValueError(f"Expected 381 unique requirements, got {len(requirements)}")
    if len(cases) != 122:
        raise ValueError(f"Expected 122 unique test cases, got {len(cases)}")
    priority_61 = [r for r in requirements if r["isPriority61"]]
    if len(priority_61) != 61:
        raise ValueError(f"Expected 61 priority non-verified requirements, got {len(priority_61)}")

    # Verify every case mapped in RTM exists and vice versa
    for req in requirements:
        for cid in req["mappedCaseIds"]:
            if cid not in seen_case_ids:
                raise ValueError(f"RTM {req['requirementId']} maps missing case {cid}")
    for c in cases:
        if c["executionStatus"] != "Not Run":
            raise ValueError(f"Batch A invariant violated: {c['testCaseId']} has status {c['executionStatus']}")
        for rid in c["requirementIds"]:
            if rid not in seen_req_ids:
                raise ValueError(f"Case {c['testCaseId']} references unknown req {rid}")

    batch_summary = []
    for b in BATCH_CATALOG:
        bid = b["batch"]
        b_cases = [c for c in cases if c["plannedBatch"] == bid]
        b_reqs = [r for r in requirements if r["plannedBatch"] == bid]
        b_extra = [s for s in PLANNED_ADDITIONAL_SCENARIOS if s["batch"] == bid]
        batch_summary.append({
            **b,
            "manualCaseCount": len(b_cases),
            "requirementCount": len(b_reqs),
            "plannedAdditionalCount": len(b_extra),
            "executionStatus": "Not Run",
        })

    return {
        "schemaVersion": 1,
        "phase": "4",
        "sourceWorkbook": "resources/qa/InstantQuote_Phase_4_Manual_Test_Cases.xlsx",
        "applicationBaseline": {
            "branch": "milestone-2/foundation",
            "commit": APP_BASELINE_SHA,
            "shortCommit": APP_BASELINE_SHORT,
            "dispositionNote": "STATUS.md Phase 4.16 baseline: 320 Verified, 52 Partial, 4 Unverified, 1 Deferred, 4 Blocked (61 priority)",
        },
        "summary": {
            "totalRequirements": len(requirements),
            "totalManualCases": len(cases),
            "e2eJourneysCount": sum(1 for c in cases if c["stage"] == "4.16" and c["testCaseId"].startswith("IQ-P4-E2E-") and int(c["testCaseId"][-3:]) <= 25),
            "phase416AllCount": e2e_count,
            "priorPhaseRegressionCount": prior_reg_count,
            "plannedAdditionalScenariosCount": len(PLANNED_ADDITIONAL_SCENARIOS),
            "codexDispositionCounts": {
                "Verified": sum(1 for r in requirements if r["codexDisposition"] == "Verified"),
                "Partial": len(CODEX_PARTIAL),
                "Unverified": len(CODEX_UNVERIFIED),
                "Deferred": len(CODEX_DEFERRED),
                "Blocked": len(CODEX_BLOCKED),
                "PriorityTotal": len(priority_61),
            },
            "qaExecutionCounts": {
                "Not Run": len(cases),
                "Pass": 0,
                "Fail": 0,
                "Blocked": 0,
                "Deferred": 0,
            },
        },
        "releaseGates": DEF_GATES,
        "batches": batch_summary,
        "testData": test_data,
        "devices": devices,
        "requirements": requirements,
        "cases": cases,
        "plannedAdditionalScenarios": PLANNED_ADDITIONAL_SCENARIOS,
    }


def main() -> int:
    verify_only = "--verify" in sys.argv[1:]
    data = parse_workbook()
    if verify_only:
        if not OUTPUT_PATH.exists():
            raise FileNotFoundError(f"Missing traceability manifest: {OUTPUT_PATH}")
        existing = json.loads(OUTPUT_PATH.read_text("utf-8"))
        if existing.get("summary") != data["summary"]:
            raise AssertionError("phase4-traceability.json summary does not match workbook!")
        print(
            f"VERIFIED phase4-traceability.json: {data['summary']['totalRequirements']} reqs, "
            f"{data['summary']['totalManualCases']} cases ({data['summary']['qaExecutionCounts']['Not Run']} Not Run), "
            f"{data['summary']['codexDispositionCounts']['PriorityTotal']} Codex priority Reqs, "
            f"{len(data['releaseGates'])} release gates."
        )
        return 0

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", "utf-8")
    print(
        f"Generated {OUTPUT_PATH}: {data['summary']['totalRequirements']} requirements, "
        f"{data['summary']['totalManualCases']} manual cases, {len(data['plannedAdditionalScenarios'])} planned additional scenarios."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
