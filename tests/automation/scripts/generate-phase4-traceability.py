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
    {"batch": "A", "name": "Foundation and Mapping", "stages": ["Setup"], "scope": "Framework architecture, 381-req/122-case traceability, factories, oracle, CI & dashboard extensions (no app test execution)"},
    {"batch": "B", "name": "Public and Pricing (4.1–4.2)", "stages": ["4.1", "4.2"], "scope": "Hosted quotation pages (HP01–12), public customer experience (CE01–18), IQ-P4-01-TC001–005, IQ-P4-02-TC001–006, and aggressive exploratory/pricing/security automation"},
    {"batch": "C", "name": "Integration and Distribution (4.3–4.6)", "stages": ["4.3", "4.4", "4.5", "4.6"], "scope": "Two-choice wizard, WordPress/Wix/embed, popup widget, QR/sharing, and health checker incl. HC17 automatic recovery (IQ-P4-03..06)"},
    {"batch": "D", "name": "Enquiry and Lead (4.7–4.8)", "stages": ["4.7", "4.8"], "scope": "Anonymous 3-step enquiry submission, stale price reconfirmation, lead inbox/filters/CSV safety (IQ-P4-07..08)"},
    {"batch": "E", "name": "Quote and PDF (4.9–4.10)", "stages": ["4.9", "4.10"], "scope": "Formal quotation editor, revisions, issuance, and branded A4 PDF generation/pagination/CJK boundaries (IQ-P4-09..10)"},
    {"batch": "F", "name": "Acceptance and Booking (4.11–4.12)", "stages": ["4.11", "4.12"], "scope": "Private token quotation acceptance and customer booking request lifecycle (IQ-P4-11..12)"},
    {"batch": "G", "name": "Paid Email (4.13)", "stages": ["4.13"], "scope": "Transactional email queue, preferences, Mailpit/SES delivery and signed SNS callbacks (IQ-P4-13)"},
    {"batch": "H", "name": "Analytics (4.14)", "stages": ["4.14"], "scope": "Six-channel business conversion analytics and 1,350/187/74 rate reconciliation (IQ-P4-14)"},
    {"batch": "I", "name": "Cross-Cutting Security & Performance (4.15)", "stages": ["4.15"], "scope": "SSRF, RBAC, tenant isolation, RLS, tamper resistance, lab performance and a11y smoke (IQ-P4-15)"},
    {"batch": "J", "name": "Full Regression & Release Gate (4.16 + Prior Reg)", "stages": ["4.16", "Reg 1-3"], "scope": "All 25 E2E journeys (IQ-P4-E2E-TC001–025), 4 exploratory/release cases (TC026–029), and IQ-P4-REG-TC001–012"},
]

UNRESOLVED_VALIDATION_ITEMS = [
    {
        "id": "UNRESOLVED-TSC-NEXT-TYPES",
        "severity": "Low",
        "status": "Root-cause verified cleanly (stale untracked .next/types cache)",
        "summary": "Verified root cause of the 59 `.next/types/` errors: on qa-automation after removing stale `.next/` and running `next typegen`, `tsc --noEmit` exits 0 with 0 errors. On isolated `d53fc4d`, `next typegen` also generates `.next/types/` with 0 typegen errors (d53fc4d additionally depends on `uqr` and `@aws-sdk/client-sesv2`, which install via `npm ci` against d53fc4d's package-lock).",
        "resolutionCriteria": "CI already executes clean checkout + `npm ci` + `npm run typecheck` against target app_ref; locally run `npm ci` + `npx next typegen && npm run typecheck` when switching branches.",
    }
]

PLANNED_ADDITIONAL_SCENARIOS = [
    {
        "id": "P4-B-EXP-01",
        "requirementIds": ["HP01", "HP02", "HP03", "HP08", "HP10"],
        "batch": "B",
        "stage": "4.1",
        "category": "Concurrency & Lifecycle",
        "tags": ["@phase4", "@pricing"],
        "script": "tests/automation/specs/phase4/batch-b-hosted-pages.spec.ts",
        "title": "Concurrent publish/pause/restore/archive transitions vs active anonymous tabs and stale version isolation",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-B-EXP-02",
        "requirementIds": ["HP09", "HP10", "HP11"],
        "batch": "B",
        "stage": "4.1",
        "category": "Security & Cache Privacy",
        "tags": ["@phase4", "@pricing", "@security"],
        "script": "tests/automation/specs/phase4/batch-b-hosted-pages.spec.ts",
        "title": "Public slug projection safety, hidden logo/cover 404 enforcement, private field omission, ETag/304 revalidation, and XSS payload encoding",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-B-EXP-03",
        "requirementIds": ["CE03", "CE04", "CE05", "CE06", "CE10", "CE11"],
        "batch": "B",
        "stage": "4.2",
        "category": "Financial Oracle & Seeded Exploratory",
        "tags": ["@phase4", "@pricing", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-b-customer-experience.spec.ts",
        "title": "Seed-412 randomized conditional pricing sequences, exact/range/manual outcomes, inclusive/exclusive/fixed taxes, discounts, minimums, and zero-decimal currency rounding",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-B-EXP-04",
        "requirementIds": ["CE07", "CE08", "CE09", "CE12", "CE14", "CE16", "CE18"],
        "batch": "B",
        "stage": "4.2",
        "category": "Chaos, Navigation & Fault Recovery",
        "tags": ["@phase4", "@pricing", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-b-customer-experience.spec.ts",
        "title": "Rapid toggles, negative/decimal/Unicode/emoji/oversized inputs, browser Back/Forward/Reload persistence, offline/503 recovery, hosted vs embed parity, and 320px/keyboard accessibility",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-B-EXP-05",
        "requirementIds": ["HP04", "HP05", "CE02", "CE05", "CE13", "CE17"],
        "batch": "B",
        "stage": "4.2",
        "category": "Catalogue Template Parity",
        "tags": ["@phase4", "@pricing"],
        "script": "tests/automation/specs/phase4/batch-b-customer-experience.spec.ts",
        "title": "Risk-based representative industry & template rendering, no-network local recalculation, terms/disclaimers, and zero third-party ads",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-AUTO-HC17-01",
        "requirementIds": ["HC17", "HC05", "HC06", "HC08", "HC26", "HC28"],
        "batch": "C",
        "stage": "4.6",
        "category": "Recovery",
        "tags": ["@phase4", "@integration"],
        "script": "tests/automation/specs/phase4/batch-c-sharing-qr-health.spec.ts",
        "title": "HC17 automatic recovery transition after transient check failure and republish version revalidation",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-C-EXP-01",
        "requirementIds": ["IE25", "IE35", "IE40", "IE56", "IE57", "IE68"],
        "batch": "C",
        "stage": "4.3",
        "category": "Security & SSRF",
        "tags": ["@phase4", "@integration", "@security"],
        "script": "tests/automation/specs/phase4/batch-c-security-exploratory.spec.ts",
        "title": "Website scanner SSRF private IP/localhost/cloud-metadata block, redirect hop validation, scanner rate limit (429), and connector challenge replay denial",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-C-EXP-02",
        "requirementIds": ["IE09", "IE11", "IE12", "PW13", "PW14", "PW15"],
        "batch": "C",
        "stage": "4.4",
        "category": "Exploratory & Isolation",
        "tags": ["@phase4", "@integration", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-c-security-exploratory.spec.ts",
        "title": "Seed-412 rapid mode switching, multiple coexisting widgets, forged Origin widget rejection (404), malformed postMessage resize bounds, and offline recovery",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-D-EXP-01",
        "requirementIds": ["ES09", "ES10", "ES13", "ES14", "ES15", "ES22", "ES23", "ES27"],
        "batch": "D",
        "stage": "4.7",
        "category": "Concurrency, Idempotency & Abuse",
        "tags": ["@phase4", "@enquiry", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-d-concurrency-exploratory.spec.ts",
        "title": "Simultaneous duplicate submissionKey race, mismatched payload 409 conflict, honeypot/rate-limit recovery, lost-response retry, and controlled volume submissions",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-D-EXP-02",
        "requirementIds": ["LM07", "LM11", "LM14", "LM17", "LM18", "ES25"],
        "batch": "D",
        "stage": "4.8",
        "category": "Multi-Tab Race & Security",
        "tags": ["@phase4", "@enquiry", "@security", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-d-concurrency-exploratory.spec.ts",
        "title": "Seed-412 lead status/note exploration, multi-tab optimistic followUp.version 409 conflict, CSV formula injection across tabs/bom/fullwidth triggers, and Member export 403 block",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-E-EXP-01",
        "requirementIds": ["QM08", "QM10", "QM12", "QM13", "QM18", "QM20"],
        "batch": "E",
        "stage": "4.9",
        "category": "Financial Oracle, Concurrency & Revisions",
        "tags": ["@phase4", "@quotation", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-e-concurrency-exploratory.spec.ts",
        "title": "Independent $2,349 -> $2,114.10 revision oracle, concurrent issuance race, daily revision limit/idempotency, stale review digest rejection (409), and Member/Owner permission gates",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-E-EXP-02",
        "requirementIds": ["PDF04", "PDF05", "PDF09", "PDF12", "PDF14", "PDF16"],
        "batch": "E",
        "stage": "4.10",
        "category": "PDF Stress, Fault Recovery & Security",
        "tags": ["@phase4", "@quotation", "@security", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-e-pdf-generation.spec.ts",
        "title": "50-line multi-page PDF header repetition & pagination verification, concurrent PDF rate-limit (429), cross-tenant PDF 404, malformed image recovery, and CJK vs unsupported script preservation",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-F-EXP-01",
        "requirementIds": ["QA01", "QA05", "QA08", "QA10", "QA11", "QA15", "QA17"],
        "batch": "F",
        "stage": "4.11",
        "category": "Private Link Expiry, Acceptance Race & Tamper",
        "tags": ["@phase4", "@conversion", "@security", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-f-concurrency-exploratory.spec.ts",
        "title": "Concurrent double-accept race, tampered totalCents/currency/revision rejection (409/400), expired/revoked/superseded private links, DEF-08 30-day vs quotation expiry checks, and QA15 manual contact action audit",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-F-EXP-02",
        "requirementIds": ["BR07", "BR08", "BR12", "BR13", "BR14", "BR16", "BR18", "BR20"],
        "batch": "F",
        "stage": "4.12",
        "category": "Timezone Boundaries, Booking Races & Policy Review",
        "tags": ["@phase4", "@conversion", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-f-concurrency-exploratory.spec.ts",
        "title": "Workspace timezone yesterday/today boundary (Pacific/Honolulu vs Asia/Tokyo), concurrent customer booking race, concurrent manager decision version conflict, Seed-412 booking fault recovery, and DEF-09 unavailability status check",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-G-EXP-01",
        "requirementIds": ["EN03", "EN08", "EN10", "EN12", "EN13", "EN14", "EN19"],
        "batch": "G",
        "stage": "4.13",
        "category": "Email Outbox Concurrency, Worker Recovery & Commit Isolation",
        "tags": ["@phase4", "@email", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-g-queue-ses-exploratory.spec.ts",
        "title": "Concurrent worker claim SKIP LOCKED duplicate prevention, SIGTERM worker restart recovery, mid-flight plan downgrade and preference toggle recheck (skipped), stale/revoked alias rejection, queue backlog throughput, and proof email failure never corrupts committed enquiry/acceptance/booking",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-G-EXP-02",
        "requirementIds": ["EN15", "EN16", "EN17", "EN18", "EN20"],
        "batch": "G",
        "stage": "4.13",
        "category": "Provider Feedback State Machine, Suppression & Security",
        "tags": ["@phase4", "@email", "@security", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-g-queue-ses-exploratory.spec.ts",
        "title": "Signed/unsigned SES SNS webhook gating, monotone record_transactional_email_event transitions (duplicate/out-of-order/complaint precedence), bounce/complaint recipient suppression, CRLF header injection rejection, tenant isolation, and Seed-412 preference API retry recovery",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-H-EXP-01",
        "requirementIds": ["BA01", "BA02", "BA04", "BA06", "BA07", "BA08", "BA10", "BA11", "BA13"],
        "batch": "H",
        "stage": "4.14",
        "category": "Analytics Concurrency, Filter Races, Timezone & Exclusions",
        "tags": ["@phase4", "@analytics", "@security", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-h-analytics-exploratory.spec.ts",
        "title": "Concurrent visit deduplication race, rapid 7d/30d/90d + generator filter AbortController race, malformed query parameters (400/404), Pacific/Honolulu vs Asia/Tokyo midnight boundary, internal preview/bot/member exclusions, and 503 recovery",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-H-EXP-02",
        "requirementIds": ["BA03", "BA05", "BA06", "BA09", "BA12", "BA14", "BA15", "BA16"],
        "batch": "H",
        "stage": "4.14",
        "category": "Large-Volume Seeded Reconciliation, >100% Rates & Privacy",
        "tags": ["@phase4", "@analytics", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-h-analytics-exploratory.spec.ts",
        "title": "Seed-412 multi-channel 2,000-row bounded aggregation reconciliation (7d/30d/90d & per-generator), mathematically valid >100% rates, zero tracking cookies, DB index check (BA15 Partial), and 320px mobile overflow audit",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-AUTO-SEC-01",
        "requirementIds": ["IE56", "IE57", "IE65", "SP01", "SP12", "SP16"],
        "batch": "I",
        "stage": "4.15",
        "category": "Security",
        "tags": ["@phase4", "@security", "@ssrf"],
        "script": "tests/automation/specs/phase4/batch-i-security-authz.spec.ts",
        "title": "SSRF private IPv4/IPv6/cloud-metadata block, redirect hop validation, and per-workspace scanner rate limit",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-AUTO-SEC-02",
        "requirementIds": ["EN05", "EN15", "SP04", "SP08", "SP13", "SP17"],
        "batch": "I",
        "stage": "4.15",
        "category": "Security",
        "tags": ["@phase4", "@security", "@email"],
        "script": "tests/automation/specs/phase4/batch-i-security-authz.spec.ts",
        "title": "Unsigned/tampered/wrong-topic SES SNS notification rejection, Free plan email API 403, and spoofed X-Forwarded-For bypass resistance",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-AUTO-SEC-03",
        "requirementIds": ["IE37", "PW14", "QA05", "BR12", "SP06", "SP09", "SP10"],
        "batch": "I",
        "stage": "4.15",
        "category": "Security",
        "tags": ["@phase4", "@security", "@tamper"],
        "script": "tests/automation/specs/phase4/batch-i-security-authz.spec.ts",
        "title": "Client totalCents/revision/currency tampering on acceptance, forged postMessage height source, and cross-workspace token IDOR",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-AUTO-CHAOS-01",
        "requirementIds": ["CE10", "ES18", "ES28", "LM14", "QM15", "QA10", "BR07"],
        "batch": "J",
        "stage": "4.16",
        "category": "Exploratory / Seeded",
        "tags": ["@phase4", "@regression", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-j-prior-regression-release.spec.ts",
        "title": "Seed-412 deterministic random-walk monkey exploration across builder, public quote, leads CSV/notes, and double-click acceptance/booking",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-AUTO-RESIL-01",
        "requirementIds": ["ES14", "QM19", "QA11", "EN08", "EN14", "HC17"],
        "batch": "J",
        "stage": "4.16",
        "category": "Fault / Restart",
        "tags": ["@phase4", "@regression", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-j-e2e-journeys.spec.ts",
        "title": "Network offline/503 fault injection during save/accept/booking and notification worker SIGTERM restart recovery without duplicate Mailpit sends",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-J-REG-01",
        "requirementIds": ["RT01", "RT04", "RT07", "RT08", "RT09", "RT13", "RT14", "RT18"],
        "batch": "J",
        "stage": "4.16",
        "category": "Integrated Prior-Phase Regression & Release Readiness Gate",
        "tags": ["@phase4", "@regression", "@release"],
        "script": "tests/automation/specs/phase4/batch-j-prior-regression-release.spec.ts",
        "title": "All 12 prior-phase regression checkpoints (IQ-P4-REG-TC001..012), 70-template/35-industry catalogue completeness, STATUS.md deferral preservation, and DEF-01..DEF-10 release gates",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-AUTO-PERF-01",
        "requirementIds": ["PDF09", "PDF11", "SP22", "SP24", "BA16"],
        "batch": "I",
        "stage": "4.15",
        "category": "Performance & Volume",
        "tags": ["@phase4", "@performance"],
        "script": "tests/automation/specs/phase4/batch-i-performance.spec.ts",
        "title": "50-line PDF pagination stress, concurrent view deduplication under load, and p95 API latency budget validation",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-I-EXP-01",
        "requirementIds": ["SP01", "SP03", "SP10", "SP11", "SP22"],
        "batch": "I",
        "stage": "4.15",
        "category": "Seed-412 Multi-Module Chaos & Session Recovery",
        "tags": ["@phase4", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-i-exploratory-monkey.spec.ts",
        "title": "Seed-412 randomized monkey walk across builder, public quote, Unicode/emoji extremes, Back/Forward refresh, multi-tab conflicts, and mid-flight logout",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-I-EXP-02",
        "requirementIds": ["SP03", "SP11", "SP13", "SP22", "SP23"],
        "batch": "I",
        "stage": "4.15",
        "category": "Interrupted Persistence & Multi-Tab Fault Recovery",
        "tags": ["@phase4", "@exploratory"],
        "script": "tests/automation/specs/phase4/batch-i-exploratory-monkey.spec.ts",
        "title": "Pre/post-persistence aborted network and 503 injection during quotation issue, PDF export, private accept, and booking submission with atomic DB reconciliation",
        "executionStatus": "Not Run",
    },
    {
        "id": "P4-I-EXP-03",
        "requirementIds": ["SP09", "SP15", "SP16", "SP18", "SP24"],
        "batch": "I",
        "stage": "4.15",
        "category": "Separately Selectable Bounded Stress & Endurance Profile",
        "tags": ["@stress", "@endurance", "@performance"],
        "script": "tests/automation/specs/phase4/batch-i-stress-endurance.spec.ts",
        "title": "Configurable light/moderate/heavy workload profile covering large enquiry/quotation datasets, repeated pricing/PDF/scanner loops, worker backlog, heap delta & error-rate bounds",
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
    if stage in {"4.1", "4.2"}:
        return "B"
    if stage in {"4.3", "4.4", "4.5", "4.6"}:
        return "C"
    if stage in {"4.7", "4.8"}:
        return "D"
    if stage in {"4.9", "4.10"}:
        return "E"
    if stage in {"4.11", "4.12"}:
        return "F"
    if stage == "4.13":
        return "G"
    if stage == "4.14":
        return "H"
    if stage == "4.15":
        return "I"
    if stage == "4.16" or test_case_id.startswith("IQ-P4-REG-") or test_case_id.startswith("IQ-P4-E2E-"):
        return "J"
    return "J"


def batch_for_stage(stage: str) -> str:
    if stage in {"4.1", "4.2"}:
        return "B"
    if stage in {"4.3", "4.4", "4.5", "4.6"}:
        return "C"
    if stage in {"4.7", "4.8"}:
        return "D"
    if stage in {"4.9", "4.10"}:
        return "E"
    if stage in {"4.11", "4.12"}:
        return "F"
    if stage == "4.13":
        return "G"
    if stage == "4.14":
        return "H"
    if stage == "4.15":
        return "I"
    return "J"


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
        "unresolvedValidationItems": UNRESOLVED_VALIDATION_ITEMS,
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
