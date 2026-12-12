export function encodeBase64(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function decodeBase64(input: string): string {
  const binary = atob(input.trim());
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function formatXml(xml: string): string {
  const cleaned = xml.replace(/>\s*</g, "><").trim();
  if (!cleaned) return "";
  const tokens = cleaned.replace(/(>)(<)(\/*)/g, "$1\n$2$3").split("\n");
  let indent = 0;
  const lines: string[] = [];
  for (const token of tokens) {
    if (/^<\/\w/.test(token)) {
      indent = Math.max(0, indent - 1);
    }
    lines.push(`${"  ".repeat(indent)}${token}`);
    if (/^<\w[^>]*[^/]>.*$/.test(token) && !/<\/[^>]+>$/.test(token)) {
      indent++;
    }
  }
  return lines.join("\n");
}

function toPascalCase(str: string): string {
  return (
    str
      .replace(/[^a-zA-Z0-9]+/g, " ")
      .trim()
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join("") || "Root"
  );
}

export function jsonToTypeScript(jsonText: string, rootName = "Root"): string {
  const parsed = JSON.parse(jsonText);
  const interfaces: string[] = [];
  const seen = new Set<string>();

  function infer(val: unknown, name: string): string {
    if (val === null) return "null";
    if (Array.isArray(val)) {
      if (val.length === 0) return "unknown[]";
      const elemType = infer(val[0], `${name}Item`);
      return `${elemType}[]`;
    }
    if (typeof val === "object") {
      const ifaceName = toPascalCase(name);
      if (!seen.has(ifaceName)) {
        seen.add(ifaceName);
        const entries = Object.entries(val as Record<string, unknown>);
        const fields = entries.map(([k, v]) => {
          const safeKey = /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(k) ? k : JSON.stringify(k);
          return `  ${safeKey}: ${infer(v, k)};`;
        });
        interfaces.push(`export interface ${ifaceName} {\n${fields.join("\n")}\n}`);
      }
      return ifaceName;
    }
    return typeof val;
  }

  const rootType = infer(parsed, rootName);
  if (interfaces.length === 0) {
    return `export type ${toPascalCase(rootName)} = ${rootType};`;
  }
  return interfaces.reverse().join("\n\n");
}

export function jsonToPhpArray(jsonText: string): string {
  const parsed = JSON.parse(jsonText);

  function render(val: unknown, depth = 0): string {
    const pad = "    ".repeat(depth);
    const innerPad = "    ".repeat(depth + 1);
    if (val === null) return "null";
    if (typeof val === "boolean") return val ? "true" : "false";
    if (typeof val === "number") return String(val);
    if (typeof val === "string") return `'${val.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}'`;
    if (Array.isArray(val)) {
      if (val.length === 0) return "[]";
      const items = val.map((v) => `${innerPad}${render(v, depth + 1)}`);
      return `[\n${items.join(",\n")}\n${pad}]`;
    }
    const entries = Object.entries(val as Record<string, unknown>);
    if (entries.length === 0) return "[]";
    const lines = entries.map(
      ([k, v]) => `${innerPad}'${k.replace(/'/g, "\\'")}' => ${render(v, depth + 1)}`
    );
    return `[\n${lines.join(",\n")}\n${pad}]`;
  }

  return `<?php\n\nreturn ${render(parsed)};`;
}

export function jsonToPhpClass(jsonText: string, className = "ApiPayload"): string {
  const parsed = JSON.parse(jsonText);
  const target = Array.isArray(parsed) ? parsed[0] ?? {} : parsed;
  if (!target || typeof target !== "object") {
    throw new Error("JSON root must be an object or array of objects.");
  }

  const props = Object.entries(target as Record<string, unknown>).map(([k, v]) => {
    const phpType =
      v === null
        ? "mixed"
        : Array.isArray(v)
          ? "array"
          : typeof v === "number"
            ? Number.isInteger(v)
              ? "int"
              : "float"
            : typeof v === "boolean"
              ? "bool"
              : typeof v === "object"
                ? "array"
                : "string";
    return `    public ${phpType} $${k.replace(/[^a-zA-Z0-9_]/g, "_")};`;
  });

  return `<?php\n\nclass ${toPascalCase(className)}\n{\n${props.join("\n")}\n}`;
}

export function jsonToSqlSchema(jsonText: string, tableName = "api_records"): string {
  const parsed = JSON.parse(jsonText);
  const target = Array.isArray(parsed) ? parsed[0] ?? {} : parsed;
  if (!target || typeof target !== "object") {
    throw new Error("JSON root must be an object or array of objects.");
  }

  const cols = Object.entries(target as Record<string, unknown>).map(([k, v]) => {
    const colName = k.replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase();
    let sqlType = "TEXT";
    if (typeof v === "number") sqlType = Number.isInteger(v) ? "INTEGER" : "DECIMAL(12, 4)";
    else if (typeof v === "boolean") sqlType = "BOOLEAN";
    else if (typeof v === "object" && v !== null) sqlType = "JSON";
    return `  ${colName} ${sqlType}`;
  });

  const safeTable = tableName.replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase() || "api_records";
  return `CREATE TABLE ${safeTable} (\n${cols.join(",\n")}\n);`;
}
