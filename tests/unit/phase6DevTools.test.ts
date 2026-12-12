import { describe, expect, it } from "vitest";
import {
  decodeBase64,
  encodeBase64,
  formatXml,
  jsonToPhpArray,
  jsonToPhpClass,
  jsonToSqlSchema,
  jsonToTypeScript,
} from "@/utils/devConverters";

describe("Phase 6 Developer Utilities Converters", () => {
  it("encodes and decodes Base64 with UTF-8 support", () => {
    const original = "API Studio — Halo Dunia!";
    const encoded = encodeBase64(original);
    expect(decodeBase64(encoded)).toBe(original);
  });

  it("formats XML with indentation", () => {
    const raw = "<root><user><name>Alice</name></user></root>";
    const formatted = formatXml(raw);
    expect(formatted).toContain("  <user>\n    <name>Alice</name>\n  </user>");
  });

  it("converts JSON to TypeScript interfaces, PHP Array, PHP Class, and SQL Schema", () => {
    const sample = JSON.stringify({
      id: 10,
      name: "Widget",
      price: 19.95,
      active: true,
      tags: ["new"],
    });

    const ts = jsonToTypeScript(sample, "Product");
    expect(ts).toContain("export interface Product");
    expect(ts).toContain("id: number;");
    expect(ts).toContain("tags: string[];");

    const phpArr = jsonToPhpArray(sample);
    expect(phpArr).toContain("'name' => 'Widget'");
    expect(phpArr).toContain("'active' => true");

    const phpCls = jsonToPhpClass(sample, "Product");
    expect(phpCls).toContain("class Product");
    expect(phpCls).toContain("public int $id;");
    expect(phpCls).toContain("public float $price;");
    expect(phpCls).toContain("public bool $active;");

    const sql = jsonToSqlSchema(sample, "products");
    expect(sql).toContain("CREATE TABLE products");
    expect(sql).toContain("id INTEGER");
    expect(sql).toContain("price DECIMAL(12, 4)");
    expect(sql).toContain("active BOOLEAN");
  });
});
