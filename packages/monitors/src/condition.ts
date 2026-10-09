import type { ComparisonOperator, ExecutionContext } from "./types";
import { resolveOperand } from "./template";
import { compareValues, isUnaryOperator } from "./assertions";

// Deterministic, no-eval expression evaluator for a step's `runIf` gate.
//
// Grammar (no parentheses):
//   expression := orTerm ("||" orTerm)*
//   orTerm     := andFactor ("&&" andFactor)*
//   andFactor  := ["!"] unit
//   unit       := operand comparisonOp operand   |   operand comparisonOp   |   operand
//   operand    := "{{" ... "}}"  |  JSON literal  |  bare string
//
// `&&` binds tighter than `||` (standard precedence). Any parse failure or
// thrown comparison makes the whole expression evaluate to `false` — a
// broken condition skips its step rather than running it.

const OPERATOR_ALIASES: Record<string, ComparisonOperator> = {
  "==": "equals",
  "!=": "not_equals",
};

const KNOWN_OPERATORS: ReadonlySet<string> = new Set<ComparisonOperator>([
  "equals",
  "not_equals",
  "is_null",
  "is_not_null",
  "is_undefined",
  "is_defined",
  "is_nullish",
  "is_not_nullish",
  "gt",
  "gte",
  "lt",
  "lte",
  "contains",
  "not_contains",
  "starts_with",
  "ends_with",
  "matches_regex",
  "not_matches_regex",
  "is_truthy",
  "is_falsy",
  "is_empty",
  "is_not_empty",
  "type_is",
]);

export interface ConditionOutcome {
  value: boolean;
  error: string | null;
  explanation: string;
}

function tokenize(unit: string): string[] {
  return unit.match(/"[^"]*"|\S+/g) ?? [];
}

function resolveOperatorToken(token: string): ComparisonOperator | null {
  if (token in OPERATOR_ALIASES) return OPERATOR_ALIASES[token] ?? null;
  const lower = token.toLowerCase();
  return KNOWN_OPERATORS.has(lower) ? (lower as ComparisonOperator) : null;
}

interface UnitOutcome {
  value: boolean;
  error: string | null;
  explanation: string;
}

function evaluateUnit(rawUnit: string, ctx: ExecutionContext): UnitOutcome {
  let unit = rawUnit.trim();
  let negate = false;
  if (unit.startsWith("!")) {
    negate = true;
    unit = unit.slice(1).trim();
  }
  if (!unit) {
    return { value: false, error: "Empty operand", explanation: "(empty)" };
  }

  const tokens = tokenize(unit);
  if (tokens.length === 0) {
    return { value: false, error: "Empty operand", explanation: "(empty)" };
  }

  const operatorIndexes: number[] = [];
  tokens.forEach((t, i) => {
    if (resolveOperatorToken(t)) operatorIndexes.push(i);
  });

  let result: boolean;
  let explanation: string;
  let error: string | null = null;

  if (operatorIndexes.length === 0) {
    // Bare operand — truthy test.
    try {
      const value = resolveOperand(unit, ctx);
      result = Boolean(value);
      explanation = `${unit} (${JSON.stringify(value)}) is truthy → ${result}`;
    } catch (err) {
      result = false;
      error = err instanceof Error ? err.message : String(err);
      explanation = `${unit} → error: ${error}`;
    }
  } else if (operatorIndexes.length > 1) {
    result = false;
    error = `Ambiguous expression — multiple operators in "${unit}"`;
    explanation = `${unit} → error: ${error}`;
  } else {
    const opIndex = operatorIndexes[0]!;
    const operatorToken = tokens[opIndex]!;
    const operator = resolveOperatorToken(operatorToken)!;
    const unary = isUnaryOperator(operator);
    const leftRaw = tokens.slice(0, opIndex).join(" ");
    const rightTokens = tokens.slice(opIndex + 1);
    const rightRaw = rightTokens.join(" ");

    if (!leftRaw) {
      result = false;
      error = `Missing left operand in "${unit}"`;
      explanation = `${unit} → error: ${error}`;
    } else if (unary && rightTokens.length > 0) {
      result = false;
      error = `"${operator}" doesn't take a right operand ("${unit}")`;
      explanation = `${unit} → error: ${error}`;
    } else if (!unary && rightTokens.length === 0) {
      result = false;
      error = `Missing right operand in "${unit}"`;
      explanation = `${unit} → error: ${error}`;
    } else {
      try {
        const leftValue = resolveOperand(leftRaw, ctx);
        const rightValue = unary ? undefined : resolveOperand(rightRaw, ctx);
        result = compareValues(leftValue, operator, rightValue);
        explanation = unary
          ? `${leftRaw} (${JSON.stringify(leftValue)}) ${operator} → ${result}`
          : `${leftRaw} (${JSON.stringify(leftValue)}) ${operator} ${rightRaw} (${JSON.stringify(rightValue)}) → ${result}`;
      } catch (err) {
        result = false;
        error = err instanceof Error ? err.message : String(err);
        explanation = `${unit} → error: ${error}`;
      }
    }
  }

  if (negate) {
    result = !result;
    explanation = `!(${explanation})`;
  }

  return { value: result, error, explanation };
}

export function evaluateCondition(expr: string, ctx: ExecutionContext): ConditionOutcome {
  const trimmed = expr.trim();
  if (!trimmed) {
    return { value: true, error: null, explanation: "(no condition)" };
  }

  const orTerms = trimmed.split("||");
  let anyTrue = false;
  let firstError: string | null = null;
  const orExplanations: string[] = [];

  for (const orTerm of orTerms) {
    const andFactors = orTerm.split("&&");
    let allTrue = true;
    const andExplanations: string[] = [];

    for (const factor of andFactors) {
      const outcome = evaluateUnit(factor, ctx);
      andExplanations.push(outcome.explanation);
      if (outcome.error && !firstError) firstError = outcome.error;
      if (!outcome.value) allTrue = false;
    }

    orExplanations.push(andExplanations.join(" && "));
    if (allTrue) anyTrue = true;
  }

  return {
    value: firstError ? false : anyTrue,
    error: firstError,
    explanation: orExplanations.join(" || "),
  };
}
