import type { CollectionRunSummary } from "@/types/api";

export type DataParseResult =
  | { ok: true; rows: Record<string, string>[]; columns: string[] }
  | { ok: false; error: string };

/**
 * Parses RFC-4180-compatible CSV text into an array of string records for data-driven testing.
 */
export function parseCsvData(csvText: string): DataParseResult {
  const trimmed = csvText.trim();
  if (!trimmed) {
    return { ok: false, error: "CSV input is empty." };
  }

  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    const next = trimmed[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\r" && next === "\n") {
      row.push(cell.trim());
      records.push(row);
      row = [];
      cell = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(cell.trim());
      records.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((c) => c !== "")) {
    records.push(row);
  }

  if (records.length < 2) {
    return {
      ok: false,
      error: "CSV must contain a header row and at least one data row.",
    };
  }

  const columns = records[0].map((c) => c.trim()).filter(Boolean);
  if (columns.length === 0) {
    return { ok: false, error: "CSV header row has no column names." };
  }

  const rows: Record<string, string>[] = [];
  for (let r = 1; r < records.length; r++) {
    const line = records[r];
    if (line.length === 1 && line[0] === "") continue;
    const obj: Record<string, string> = {};
    for (let c = 0; c < columns.length; c++) {
      obj[columns[c]] = line[c] ?? "";
    }
    rows.push(obj);
  }

  return { ok: true, rows, columns };
}

/**
 * Parses a JSON array of objects into data-driven testing rows.
 */
export function parseJsonData(jsonText: string): DataParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON: ${err instanceof Error ? err.message : "Parse error"}`,
    };
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    return { ok: false, error: "JSON data file must be a non-empty array of objects." };
  }

  const colSet = new Set<string>();
  const rows: Record<string, string>[] = [];

  for (const item of parsed) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, error: "Every element in the JSON array must be an object." };
    }
    const obj: Record<string, string> = {};
    for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
      colSet.add(k);
      obj[k] = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    }
    rows.push(obj);
  }

  return { ok: true, rows, columns: Array.from(colSet) };
}

/**
 * Exports Collection Runner test results to CSV format.
 */
export function exportRunResultsToCsv(summary: CollectionRunSummary): string {
  const header = [
    "Iteration",
    "Request",
    "Method",
    "URL",
    "Status",
    "DurationMs",
    "TestName",
    "TestStatus",
    "ErrorMessage",
  ];
  const lines = [header.join(",")];

  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  for (const r of summary.results) {
    if (r.testResults.length === 0) {
      lines.push(
        [
          r.iteration,
          esc(r.requestName),
          r.method,
          esc(r.url),
          r.status,
          r.durationMs,
          "",
          r.error ? "failed" : "no-tests",
          esc(r.error ?? ""),
        ].join(",")
      );
    } else {
      for (const t of r.testResults) {
        lines.push(
          [
            r.iteration,
            esc(r.requestName),
            r.method,
            esc(r.url),
            r.status,
            r.durationMs,
            esc(t.testName),
            t.status,
            esc(t.errorMessage),
          ].join(",")
        );
      }
    }
  }

  return lines.join("\n");
}
