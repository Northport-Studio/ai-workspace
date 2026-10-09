import { describe, expect, test } from "bun:test";
import { evaluateCondition } from "./condition";
import type { ExecutionContext } from "./types";

const ctxWithStep0Status200: ExecutionContext = {
  steps: [{ status: 200, headers: {}, body: { ready: true, name: "acme" } }],
  env: { NAME: "prod" },
};

describe("evaluateCondition", () => {
  test("empty expression is always true", () => {
    const outcome = evaluateCondition("", ctxWithStep0Status200);
    expect(outcome.value).toBe(true);
    expect(outcome.error).toBeNull();
  });

  test("a false comparison evaluates to false with no error", () => {
    const outcome = evaluateCondition("{{steps.0.status}} equals 404", ctxWithStep0Status200);
    expect(outcome.value).toBe(false);
    expect(outcome.error).toBeNull();
  });

  test("a true comparison evaluates to true", () => {
    const outcome = evaluateCondition("{{steps.0.status}} equals 200", ctxWithStep0Status200);
    expect(outcome.value).toBe(true);
    expect(outcome.error).toBeNull();
  });

  test("== and != aliases work", () => {
    expect(evaluateCondition("{{steps.0.status}} == 200", ctxWithStep0Status200).value).toBe(true);
    expect(evaluateCondition("{{steps.0.status}} != 200", ctxWithStep0Status200).value).toBe(false);
  });

  test("a bare truthy operand", () => {
    expect(evaluateCondition("{{steps.0.body.ready}}", ctxWithStep0Status200).value).toBe(true);
  });

  test("a bare falsy operand", () => {
    expect(evaluateCondition("{{env.MISSING}}", ctxWithStep0Status200).value).toBe(false);
  });

  test("leading ! negates a bare operand", () => {
    expect(evaluateCondition("!{{steps.0.body.ready}}", ctxWithStep0Status200).value).toBe(false);
    expect(evaluateCondition("!{{env.MISSING}}", ctxWithStep0Status200).value).toBe(true);
  });

  test("leading ! negates a comparison", () => {
    expect(evaluateCondition("!{{steps.0.status}} equals 200", ctxWithStep0Status200).value).toBe(false);
  });

  test("&& requires both sides true", () => {
    expect(
      evaluateCondition("{{steps.0.status}} equals 200 && {{steps.0.body.ready}}", ctxWithStep0Status200).value
    ).toBe(true);
    expect(
      evaluateCondition("{{steps.0.status}} equals 404 && {{steps.0.body.ready}}", ctxWithStep0Status200).value
    ).toBe(false);
  });

  test("|| requires either side true", () => {
    expect(
      evaluateCondition("{{steps.0.status}} equals 404 || {{steps.0.body.ready}}", ctxWithStep0Status200).value
    ).toBe(true);
    expect(
      evaluateCondition("{{steps.0.status}} equals 404 || {{steps.0.status}} equals 500", ctxWithStep0Status200).value
    ).toBe(false);
  });

  test("&& binds tighter than || (A || B && C means A || (B && C))", () => {
    // A: false, B: true, C: false -> false || (true && false) -> false
    const expr = "{{steps.0.status}} equals 404 || {{steps.0.body.ready}} && {{steps.0.status}} equals 404";
    expect(evaluateCondition(expr, ctxWithStep0Status200).value).toBe(false);
  });

  test("an unresolvable reference is falsy, not a throw", () => {
    const outcome = evaluateCondition("{{steps.9.body.x}}", ctxWithStep0Status200);
    expect(outcome.value).toBe(false);
    expect(outcome.error).toBeNull();
  });

  test("a malformed expression (missing right operand) returns false with a non-null error", () => {
    const outcome = evaluateCondition("{{steps.0.status}} equals", ctxWithStep0Status200);
    expect(outcome.value).toBe(false);
    expect(outcome.error).not.toBeNull();
  });

  test("a malformed expression (ambiguous, multiple operators) returns false with a non-null error", () => {
    const outcome = evaluateCondition("{{steps.0.status}} equals 200 equals 200", ctxWithStep0Status200);
    expect(outcome.value).toBe(false);
    expect(outcome.error).not.toBeNull();
  });

  test("an empty operand returns false with a non-null error", () => {
    const outcome = evaluateCondition("   ", { steps: [], env: {} });
    // whole-expression trim makes this the empty-expression case (always true) —
    // verify the *unit*-level empty case via && with a real left side instead.
    expect(outcome.value).toBe(true);
    const unitOutcome = evaluateCondition("{{steps.0.status}} equals 200 && ", ctxWithStep0Status200);
    expect(unitOutcome.value).toBe(false);
    expect(unitOutcome.error).not.toBeNull();
  });

  test("templating inside both operands", () => {
    expect(evaluateCondition("{{env.NAME}} equals \"prod\"", ctxWithStep0Status200).value).toBe(true);
  });

  test("is deterministic across repeated calls with the same input", () => {
    const expr = "{{steps.0.status}} equals 200 && {{steps.0.body.ready}}";
    const a = evaluateCondition(expr, ctxWithStep0Status200);
    const b = evaluateCondition(expr, ctxWithStep0Status200);
    expect(a).toEqual(b);
  });
});
