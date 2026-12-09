import { describe, expect, test } from "bun:test";
import { resolveOperand, resolveTemplates, getValueAtPath } from "./template";
import type { ExecutionContext } from "./types";

const ctx: ExecutionContext = { steps: [], env: {} };

describe("resolveOperand", () => {
  test("passes raw JSON literals through unchanged", () => {
    expect(resolveOperand(0, ctx)).toBe(0);
    expect(resolveOperand(true, ctx)).toBe(true);
    expect(resolveOperand(null, ctx)).toBeNull();
    expect(resolveOperand(undefined, ctx)).toBeUndefined();
  });

  test("raw literal and its JSON-encoded string agree", () => {
    expect(resolveOperand(0, ctx)).toBe(resolveOperand("0", ctx) as number);
    expect(resolveOperand(true, ctx)).toBe(resolveOperand("true", ctx) as boolean);
  });
});

describe("resolveTemplates", () => {
  test("non-string input does not throw", () => {
    expect(resolveTemplates(5 as unknown as string, ctx)).toBe("5");
  });
});

describe("getValueAtPath", () => {
  const searches = {
    searches: [
      { id: "s1", query: "internalize monitor probe", type: "basic", tags: ["a", "b"] },
      { id: "s2", query: "other", type: "advanced", tags: [] },
    ],
    items: [
      { id: 42, name: "widget", type: "basic", user: { id: 7 } },
      { id: "42", name: "shadow", type: "draft", user: { id: 8 } },
    ],
  };

  test.each<[string, string, unknown]>([
    ["back-compat: dotted numeric index still resolves", "searches.0.id", "s1"],
    ["back-compat: bracketed numeric index still resolves", "searches[0].id", "s1"],
    ["finds an array element by a quoted string field", 'searches[query="internalize monitor probe"].id', "s1"],
    ["matches an unquoted numeric field", "items[id=42].name", "widget"],
    ["!= picks the first non-matching element", "items[type!=basic].id", "42"],
    ["no match yields undefined", 'searches[query="nope"].id', undefined],
    ["predicate against a non-array yields undefined", "items[0].user[id=7].name", undefined],
    ["nested field path in the predicate", "items[user.id=7].name", "widget"],
    ["helpers still chain after a match segment", 'searches[type="basic"].tags.length', 2],
  ])("%s", (_name, path, expected) => {
    expect(getValueAtPath(searches, path)).toBe(expected);
  });

  test("numeric predicate also matches a string field value", () => {
    // items[1].id is the string "42" — [id=42] should still find it when it's the only match
    const onlyStringId = { items: [{ id: "42", name: "shadow" }] };
    expect(getValueAtPath(onlyStringId, "items[id=42].name")).toBe("shadow");
  });
});
