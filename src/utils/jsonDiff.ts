export type DiffKind = "missing" | "added" | "type_mismatch" | "value_changed";

export interface JsonDiffEntry {
  path: string;
  kind: DiffKind;
  leftType: string;
  rightType: string;
  leftValue: unknown;
  rightValue: unknown;
}

export interface JsonDiffSummary {
  identical: boolean;
  totalDifferences: number;
  missingCount: number;
  addedCount: number;
  typeMismatchCount: number;
  valueChangedCount: number;
  entries: JsonDiffEntry[];
}

export type JsonCompareResult =
  | { ok: true; summary: JsonDiffSummary }
  | { ok: false; error: string };

function getJsonType(val: unknown): string {
  if (val === null) return "null";
  if (Array.isArray(val)) return "array";
  return typeof val;
}

/**
 * Compares two JSON strings structurally and by value, reporting missing fields,
 * additional fields, type mismatches, and changed values.
 */
export function compareJsonStrings(leftJson: string, rightJson: string): JsonCompareResult {
  let left: unknown;
  let right: unknown;

  try {
    left = JSON.parse(leftJson);
  } catch (err) {
    return {
      ok: false,
      error: `Left JSON is invalid: ${err instanceof Error ? err.message : "Parse error"}`,
    };
  }

  try {
    right = JSON.parse(rightJson);
  } catch (err) {
    return {
      ok: false,
      error: `Right JSON is invalid: ${err instanceof Error ? err.message : "Parse error"}`,
    };
  }

  const entries: JsonDiffEntry[] = [];

  function walk(path: string, a: unknown, b: unknown) {
    const typeA = getJsonType(a);
    const typeB = getJsonType(b);

    if (typeA !== typeB) {
      entries.push({
        path: path || "$",
        kind: "type_mismatch",
        leftType: typeA,
        rightType: typeB,
        leftValue: a,
        rightValue: b,
      });
      return;
    }

    if (typeA === "array") {
      const arrA = a as unknown[];
      const arrB = b as unknown[];
      const maxLen = Math.max(arrA.length, arrB.length);
      for (let i = 0; i < maxLen; i++) {
        const itemPath = `${path}[${i}]`;
        if (i >= arrA.length) {
          entries.push({
            path: itemPath,
            kind: "added",
            leftType: "absent",
            rightType: getJsonType(arrB[i]),
            leftValue: undefined,
            rightValue: arrB[i],
          });
        } else if (i >= arrB.length) {
          entries.push({
            path: itemPath,
            kind: "missing",
            leftType: getJsonType(arrA[i]),
            rightType: "absent",
            leftValue: arrA[i],
            rightValue: undefined,
          });
        } else {
          walk(itemPath, arrA[i], arrB[i]);
        }
      }
      return;
    }

    if (typeA === "object") {
      const objA = a as Record<string, unknown>;
      const objB = b as Record<string, unknown>;
      const keys = new Set([...Object.keys(objA), ...Object.keys(objB)]);
      for (const k of keys) {
        const childPath = path ? `${path}.${k}` : k;
        const inA = Object.prototype.hasOwnProperty.call(objA, k);
        const inB = Object.prototype.hasOwnProperty.call(objB, k);
        if (inA && !inB) {
          entries.push({
            path: childPath,
            kind: "missing",
            leftType: getJsonType(objA[k]),
            rightType: "absent",
            leftValue: objA[k],
            rightValue: undefined,
          });
        } else if (!inA && inB) {
          entries.push({
            path: childPath,
            kind: "added",
            leftType: "absent",
            rightType: getJsonType(objB[k]),
            leftValue: undefined,
            rightValue: objB[k],
          });
        } else {
          walk(childPath, objA[k], objB[k]);
        }
      }
      return;
    }

    if (!Object.is(a, b)) {
      entries.push({
        path: path || "$",
        kind: "value_changed",
        leftType: typeA,
        rightType: typeB,
        leftValue: a,
        rightValue: b,
      });
    }
  }

  walk("", left, right);

  const missingCount = entries.filter((e) => e.kind === "missing").length;
  const addedCount = entries.filter((e) => e.kind === "added").length;
  const typeMismatchCount = entries.filter((e) => e.kind === "type_mismatch").length;
  const valueChangedCount = entries.filter((e) => e.kind === "value_changed").length;

  return {
    ok: true,
    summary: {
      identical: entries.length === 0,
      totalDifferences: entries.length,
      missingCount,
      addedCount,
      typeMismatchCount,
      valueChangedCount,
      entries,
    },
  };
}
