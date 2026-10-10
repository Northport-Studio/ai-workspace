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

  test("back-compat: dotted numeric index still resolves", () => {
    expect(getValueAtPath(searches, "searches.0.id")).toBe("s1");
  });

  test("back-compat: bracketed numeric index still resolves", () => {
    expect(getValueAtPath(searches, "searches[0].id")).toBe("s1");
  });

  test("finds an array element by a quoted string field", () => {
    expect(getValueAtPath(searches, 'searches[query="internalize monitor probe"].id')).toBe("s1");
  });

  test("matches an unquoted numeric field", () => {
    expect(getValueAtPath(searches, "items[id=42].name")).toBe("widget");
  });

  test("numeric predicate also matches a string field value", () => {
    // items[1].id is the string "42" — [id=42] should still find it when it's the only match
    const onlyStringId = { items: [{ id: "42", name: "shadow" }] };
    expect(getValueAtPath(onlyStringId, "items[id=42].name")).toBe("shadow");
  });

  test("!= picks the first non-matching element", () => {
    expect(getValueAtPath(searches, "items[type!=basic].id")).toBe("42");
  });

  test("no match yields undefined", () => {
    expect(getValueAtPath(searches, 'searches[query="nope"].id')).toBeUndefined();
  });

  test("predicate against a non-array yields undefined", () => {
    expect(getValueAtPath(searches, "items[0].user[id=7].name")).toBeUndefined();
  });

  test("nested field path in the predicate", () => {
    expect(getValueAtPath(searches, "items[user.id=7].name")).toBe("widget");
  });

  test("helpers still chain after a match segment", () => {
    expect(getValueAtPath(searches, 'searches[type="basic"].tags.length')).toBe(2);
  });
});
