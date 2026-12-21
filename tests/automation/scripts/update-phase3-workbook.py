import json
import os
import sys
from datetime import datetime, timezone
import openpyxl

REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), "../../.."))
WB_PATH = os.path.join(REPO, "reports/phase3/InstantQuote_Phase_3_Comprehensive_QA_Test_Cases.xlsx")
CHECKPOINT_PATH = os.path.join(REPO, "reports/phase3/checkpoint.json")


def update_workbook(results_json_path: str):
    with open(results_json_path, "r", encoding="utf-8") as f:
        payload = json.load(f)

    wb = openpyxl.load_workbook(WB_PATH, data_only=False)
    case_updates = {c["caseId"]: c for c in payload.get("cases", [])}
    exec_details = payload.get("executionDetails", [])
    defects = payload.get("defects", [])

    pack_sheets = [
        "Requirement checks", "Pricing cases", "Field cases", "Template cases",
        "Regional cases", "Entitlement cases", "Security cases", "E2E and manual",
        "Release and quality",
    ]

    updated_count = 0
    for sname in pack_sheets:
        ws = wb[sname]
        for r in range(2, ws.max_row + 1):
            cid = ws.cell(r, 1).value
            if cid and cid in case_updates:
                upd = case_updates[cid]
                ws.cell(r, 13).value = upd["status"]  # Status (col M)
                ws.cell(r, 14).value = upd.get("actualResult", "")[:32000]  # Actual result (col N)
                ws.cell(r, 15).value = upd.get("defectId", "")  # Defect ID (col O)
                ws.cell(r, 16).value = upd.get("evidence", "")[:32000]  # Evidence / commit (col P)
                updated_count += 1

    if exec_details:
        ws_det = wb["Execution detail"]
        next_row = 2
        while next_row <= ws_det.max_row and ws_det.cell(next_row, 1).value is not None:
            next_row += 1
        for d in exec_details:
            ws_det.cell(next_row, 1).value = d.get("runId", "")
            ws_det.cell(next_row, 2).value = d.get("caseId", "")
            ws_det.cell(next_row, 3).value = str(d.get("variant", ""))[:32000]
            ws_det.cell(next_row, 4).value = d.get("commit", "2b4d00f")
            ws_det.cell(next_row, 5).value = d.get("env", "")
            ws_det.cell(next_row, 6).value = d.get("actor", "")
            ws_det.cell(next_row, 7).value = d.get("status", "")
            ws_det.cell(next_row, 8).value = str(d.get("actual", ""))[:32000]
            ws_det.cell(next_row, 9).value = d.get("defectId", "")
            ws_det.cell(next_row, 10).value = d.get("evidence", "")
            ws_det.cell(next_row, 11).value = d.get("executedBy", "Gemini QA / 2026-12-05")
            next_row += 1

    if defects:
        ws_def = wb["Defect log"]
        existing = {}
        next_row = 2
        while next_row <= ws_def.max_row and ws_def.cell(next_row, 1).value is not None:
            existing[ws_def.cell(next_row, 1).value] = next_row
            next_row += 1
        for df in defects:
            did = df["defectId"]
            row_idx = existing.get(did, next_row)
            if did not in existing:
                next_row += 1
            ws_def.cell(row_idx, 1).value = did
            ws_def.cell(row_idx, 2).value = df.get("title", "")
            ws_def.cell(row_idx, 3).value = df.get("stage", "")
            ws_def.cell(row_idx, 4).value = df.get("status", "Open")
            ws_def.cell(row_idx, 5).value = df.get("severity", "")
            ws_def.cell(row_idx, 6).value = df.get("reproduction", "")
            ws_def.cell(row_idx, 7).value = df.get("expected", "")
            ws_def.cell(row_idx, 8).value = df.get("actual", "")
            ws_def.cell(row_idx, 9).value = df.get("caseIds", "")
            ws_def.cell(row_idx, 10).value = df.get("fixCommit", "")
            ws_def.cell(row_idx, 11).value = df.get("retestEvidence", "")

    wb.save(WB_PATH)

    # Update checkpoint
    checkpoint = {}
    if os.path.exists(CHECKPOINT_PATH):
        with open(CHECKPOINT_PATH, "r", encoding="utf-8") as f:
            checkpoint = json.load(f)
    batches = checkpoint.setdefault("completedBatches", [])
    batch_name = payload.get("batch", os.path.basename(results_json_path))
    if batch_name not in batches:
        batches.append(batch_name)
    checkpoint["lastUpdated"] = datetime.now(timezone.utc).isoformat()
    checkpoint["lastUpdatedCount"] = updated_count
    checkpoint["testedCommit"] = payload.get("commit", "2b4d00f")
    with open(CHECKPOINT_PATH, "w", encoding="utf-8") as f:
        json.dump(checkpoint, f, indent=2)

    print(f"Updated {updated_count} cases, {len(exec_details)} detail rows, {len(defects)} defect rows in {WB_PATH}")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage: update-phase3-workbook.py <results.json>")
        sys.exit(1)
    update_workbook(sys.argv[1])
