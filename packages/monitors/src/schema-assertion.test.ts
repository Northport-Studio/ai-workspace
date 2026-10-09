import { describe, expect, test } from "bun:test";
import { validateJsonSchema } from "./schema-assertion";

describe("response schema assertions", () => {
  test("validates nested required arrays and enums", () => {
    const schema = { type: "object" as const, required: ["items"], properties: { items: { type: "array" as const, items: { type: "object" as const, required: ["state"], properties: { state: { type: "string" as const, enum: ["ok"] } } } } } };
    expect(validateJsonSchema({ items: [{ state: "ok" }] }, schema)).toEqual([]);
    expect(validateJsonSchema({ items: [{ state: "bad" }, {}] }, schema).map((item) => item.path)).toEqual(["$.items[0].state", "$.items[1].state"]);
  });
  test("reports types and nullable values", () => {
    expect(validateJsonSchema(null, { type: "string", nullable: true })).toEqual([]);
    expect(validateJsonSchema("1", { type: "integer" })[0]?.message).toContain("integer");
  });
  test("resolves local references", () => {
    const schema = { $ref: "#/$defs/value", $defs: { value: { type: "boolean" as const } } };
    expect(validateJsonSchema(true, schema)).toEqual([]);
  });
});
