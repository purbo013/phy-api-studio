import { describe, expect, it } from "vitest";
import { exportRunResultsToCsv, parseCsvData, parseJsonData } from "@/utils/dataFileParser";
import { compareJsonStrings } from "@/utils/jsonDiff";
import type { CollectionRunSummary } from "@/types/api";

describe("Data-driven CSV/JSON parser & exporter", () => {
  it("parses CSV with quoted commas and exports run results", () => {
    const csv = `name,role,note\n"Alice, A.",admin,"Line 1"\nBob,user,plain`;
    const parsed = parseCsvData(csv);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.columns).toEqual(["name", "role", "note"]);
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toEqual({ name: "Alice, A.", role: "admin", note: "Line 1" });

    const summary: CollectionRunSummary = {
      totalRequests: 1,
      passedRequests: 1,
      failedRequests: 0,
      totalTests: 1,
      passedTests: 1,
      failedTests: 0,
      skippedTests: 0,
      totalDurationMs: 25,
      results: [
        {
          index: 1,
          iteration: 1,
          requestId: "r1",
          requestName: "Get User",
          method: "GET",
          url: "https://api.example.com/users",
          status: 200,
          durationMs: 25,
          sizeBytes: 100,
          error: null,
          testResults: [
            { id: "t1", testName: "Status 200", status: "passed", errorMessage: "", executionTimeMs: 1 },
          ],
        },
      ],
    };

    const csvOut = exportRunResultsToCsv(summary);
    expect(csvOut).toContain("Iteration,Request,Method,URL,Status,DurationMs,TestName,TestStatus,ErrorMessage");
    expect(csvOut).toContain("1,Get User,GET,https://api.example.com/users,200,25,Status 200,passed,");
  });

  it("parses JSON data arrays and rejects invalid shapes", () => {
    const ok = parseJsonData('[{"id":1,"name":"Alice"},{"id":2,"name":"Bob"}]');
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.rows).toHaveLength(2);
      expect(ok.rows[0].id).toBe("1");
    }

    const bad = parseJsonData('{"not":"an array"}');
    expect(bad.ok).toBe(false);
  });
});

describe("JSON Diff & Response Comparison", () => {
  it("detects missing, added, type_mismatch, and value_changed differences", () => {
    const left = JSON.stringify({
      id: 1,
      name: "Alice",
      removedField: "bye",
      count: "10",
      tags: ["a", "b"],
    });
    const right = JSON.stringify({
      id: 2,
      name: "Alice",
      addedField: true,
      count: 10,
      tags: ["a"],
    });

    const res = compareJsonStrings(left, right);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.summary.identical).toBe(false);
    expect(res.summary.missingCount).toBe(2); // removedField + tags[1]
    expect(res.summary.addedCount).toBe(1); // addedField
    expect(res.summary.typeMismatchCount).toBe(1); // count: string vs number
    expect(res.summary.valueChangedCount).toBe(1); // id: 1 vs 2
  });

  it("reports identical when two JSON documents match", () => {
    const res = compareJsonStrings('{"a":1,"b":[2,3]}', '{\n  "b": [2, 3],\n  "a": 1\n}');
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.summary.identical).toBe(true);
      expect(res.summary.totalDifferences).toBe(0);
    }
  });
});
