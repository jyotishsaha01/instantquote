import assert from "node:assert/strict";
import { test } from "node:test";
import { csvRow } from "../src/domain/csv.ts";

test("customer content stays in one field and spreadsheet formula prefixes are escaped", () => {
  assert.equal(csvRow(['A, "B"', "two\nlines", null, 4200]), '"A, ""B""","two\nlines",,4200\r\n');
  for (const text of ["=A1", "+1", "-1", "@SUM()", "\t1", "\r1", "\n1", "  =1", "\ufeff=1", "＝1"]) {
    assert.equal(csvRow([text]), `"'${text}"\r\n`);
  }
});
