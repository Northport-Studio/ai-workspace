import { describe, expect, test } from "bun:test";
import { evaluateCondition } from "./condition";
import type { ExecutionContext } from "./types";

const ctxWithStep0Status200: ExecutionContext = {
  steps: [{ status: 200, headers: {}, body: { ready: true, name: "acme" } }],
  env: { NAME: "prod" },
};

describe("evaluateCondition", () => {
  test.each<[string, boolean]>([
    // An empty expression (also after trimming) is always true.
    ["", true],
    ["   ", true],
    ["{{steps.0.status}} equals 404", false],
    ["{{steps.0.status}} equals 200", true],
    ["{{steps.0.status}} == 200", true],
    ["{{steps.0.status}} != 200", false],
    // Bare operands, and a leading ! negating one or a comparison.
    ["{{steps.0.body.ready}}", true],
    ["{{env.MISSING}}", false],
    ["!{{steps.0.body.ready}}", false],
    ["!{{env.MISSING}}", true],
    ["!{{steps.0.status}} equals 200", false],
    ["{{steps.0.status}} equals 200 && {{steps.0.body.ready}}", true],
    ["{{steps.0.status}} equals 404 && {{steps.0.body.ready}}", false],
    ["{{steps.0.status}} equals 404 || {{steps.0.body.ready}}", true],
    ["{{steps.0.status}} equals 404 || {{steps.0.status}} equals 500", false],
    // && binds tighter than ||: false || (true && false) -> false
    ["{{steps.0.status}} equals 404 || {{steps.0.body.ready}} && {{steps.0.status}} equals 404", false],
    // An unresolvable reference is falsy, not a throw.
    ["{{steps.9.body.x}}", false],
    ['{{env.NAME}} equals "prod"', true],
  ])("%p evaluates to %p with no error", (expr, value) => {
    expect(evaluateCondition(expr, ctxWithStep0Status200)).toMatchObject({ value, error: null });
  });

  test.each([
    "{{steps.0.status}} equals",
    "{{steps.0.status}} equals 200 equals 200",
    "{{steps.0.status}} equals 200 && ",
  ])("malformed %p returns false with a non-null error", (expr) => {
    const outcome = evaluateCondition(expr, ctxWithStep0Status200);
    expect(outcome.value).toBe(false);
    expect(outcome.error).not.toBeNull();
  });
});
