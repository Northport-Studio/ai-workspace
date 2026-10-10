import type {
  Assertion,
  AssertionResult,
  ComparisonOperator,
  ExecutionContext,
} from "./types";
import { getValueAtPath, resolveOperand } from "./template";
import { validateJsonSchema } from "./schema-assertion";

const UNARY_OPERATORS: ReadonlySet<ComparisonOperator> = new Set([
  "is_null",
  "is_not_null",
  "is_undefined",
  "is_defined",
  "is_nullish",
  "is_not_nullish",
  "is_truthy",
  "is_falsy",
  "is_empty",
  "is_not_empty",
]);

export function isUnaryOperator(op: ComparisonOperator): boolean {
  return UNARY_OPERATORS.has(op);
}

export function compareValues(
  left: unknown,
  operator: ComparisonOperator,
  right: unknown,
): boolean {
  switch (operator) {
    case "equals":
      return JSON.stringify(left) === JSON.stringify(right);
    case "not_equals":
      return JSON.stringify(left) !== JSON.stringify(right);
    case "is_null":
      return left === null;
    case "is_not_null":
      return left !== null;
    case "is_undefined":
      return left === undefined;
    case "is_defined":
      return left !== undefined;
    case "is_nullish":
      return left === null || left === undefined;
    case "is_not_nullish":
      return left !== null && left !== undefined;
    case "gt":
    case "gte":
    case "lt":
    case "lte": {
      const ln = typeof left === "number" ? left : Number(left);
      const rn = typeof right === "number" ? right : Number(right);
      if (Number.isNaN(ln) || Number.isNaN(rn)) return false;
      if (operator === "gt") return ln > rn;
      if (operator === "gte") return ln >= rn;
      if (operator === "lt") return ln < rn;
      return ln <= rn;
    }
    case "contains": {
      if (typeof left === "string") return left.includes(String(right));
      if (Array.isArray(left)) {
        const rightJson = JSON.stringify(right);
        return left.some((v) => JSON.stringify(v) === rightJson);
      }
      return false;
    }
    case "not_contains":
      return !compareValues(left, "contains", right);
    case "starts_with":
      return typeof left === "string" && left.startsWith(String(right));
    case "ends_with":
      return typeof left === "string" && left.endsWith(String(right));
    case "matches_regex": {
      try {
        return new RegExp(String(right)).test(String(left ?? ""));
      } catch {
        return false;
      }
    }
    case "not_matches_regex": {
      try {
        return !new RegExp(String(right)).test(String(left ?? ""));
      } catch {
        return false;
      }
    }
    case "is_truthy":
      return Boolean(left);
    case "is_falsy":
      return !left;
    case "is_empty": {
      if (left === null || left === undefined) return true;
      if (typeof left === "string" || Array.isArray(left))
        return (left as { length: number }).length === 0;
      if (typeof left === "object") return Object.keys(left as object).length === 0;
      return false;
    }
    case "is_not_empty":
      return !compareValues(left, "is_empty", right);
    case "type_is": {
      const expected = String(right).toLowerCase();
      if (left === null) return expected === "null";
      if (left === undefined) return expected === "undefined";
      if (Array.isArray(left)) return expected === "array";
      return typeof left === expected;
    }
    default:
      return false;
  }
}

function evaluateAssertionCondition(
  condition: Extract<Assertion, { type: "condition" }>,
  context: ExecutionContext,
): { passed: boolean; target: string; actual: unknown; expected: unknown } {
  const left = resolveOperand(condition.left, context);
  const unary = isUnaryOperator(condition.operator);
  const right = unary ? undefined : resolveOperand(condition.right ?? "", context);
  return {
    passed: compareValues(left, condition.operator, right),
    target: unary
      ? `${condition.left} ${condition.operator}`
      : `${condition.left} ${condition.operator} ${condition.right ?? ""}`,
    actual: left,
    expected: right,
  };
}

export function evaluateAssertions(
  assertions: Assertion[],
  response: { statusCode: number; responseTimeMs: number; body: unknown },
  context: ExecutionContext,
): AssertionResult[] {
  return assertions.map((assertion) => {
    switch (assertion.type) {
      case "status_code": {
        const actual = response.statusCode;
        return {
          type: "status_code",
          expected: assertion.expected,
          actual,
          passed: actual === assertion.expected,
        };
      }
      case "response_time": {
        const actual = response.responseTimeMs;
        return {
          type: "response_time",
          target: `<= ${assertion.maxMs}ms`,
          expected: assertion.maxMs,
          actual,
          passed: actual <= assertion.maxMs,
        };
      }
      case "condition": {
        const { passed, target, actual, expected } = evaluateAssertionCondition(assertion, context);
        return { type: "condition", target, expected, actual, passed };
      }
      case "field_exists": {
        const value = getValueAtPath(response.body, assertion.path);
        const passed = value !== undefined && value !== null;
        return { type: "field_exists", target: assertion.path, actual: passed, passed };
      }
      case "field_equals": {
        const value = getValueAtPath(response.body, assertion.path);
        const passed = JSON.stringify(value) === JSON.stringify(assertion.expected);
        return {
          type: "field_equals",
          target: assertion.path,
          expected: assertion.expected,
          actual: value,
          passed,
        };
      }
      case "response_schema": {
        const violations = validateJsonSchema(response.body, assertion.schema);
        return { type: "response_schema", target: "$", expected: "response matches schema", actual: violations, passed: violations.length === 0 };
      }
      default:
        return { type: "unknown", actual: null, passed: false };
    }
  });
}
