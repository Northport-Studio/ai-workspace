import type { ExecutionContext, StepContext } from "./types";
import { getHtmlValueAtPath, getXmlValueAtPath } from "./parsers";

function applyHelper(value: unknown, helper: string): unknown {
  switch (helper) {
    case "length":
      if (Array.isArray(value)) return value.length;
      if (typeof value === "string") return value.length;
      if (value && typeof value === "object") return Object.keys(value).length;
      return undefined;
    case "keys":
      if (value && typeof value === "object" && !Array.isArray(value))
        return Object.keys(value);
      return undefined;
    case "values":
      if (value && typeof value === "object" && !Array.isArray(value))
        return Object.values(value);
      return undefined;
    case "first":
      if (Array.isArray(value)) return value[0];
      return undefined;
    case "last":
      if (Array.isArray(value)) return value[value.length - 1];
      return undefined;
    case "type":
      if (value === null) return "null";
      if (Array.isArray(value)) return "array";
      return typeof value;
    case "flat":
      if (Array.isArray(value)) return value.flat();
      return undefined;
    case "unique":
      if (Array.isArray(value)) return [...new Set(value)];
      return undefined;
    case "join":
      if (Array.isArray(value)) return value.join(", ");
      return undefined;
    case "upper":
      if (typeof value === "string") return value.toUpperCase();
      return undefined;
    case "lower":
      if (typeof value === "string") return value.toLowerCase();
      return undefined;
    case "trim":
      if (typeof value === "string") return value.trim();
      return undefined;
    default:
      return undefined;
  }
}

const HELPERS = new Set([
  "length", "keys", "values", "first", "last",
  "type", "flat", "unique", "join", "upper", "lower", "trim",
]);

type PathSegment =
  | { kind: "key"; key: string }
  | { kind: "index"; index: number }
  | { kind: "match"; field: string; value: unknown; negate: boolean };

function parseLiteral(raw: string): unknown {
  const t = raw.trim();
  try {
    return JSON.parse(t);
  } catch {
    // fall through — bare/unquoted strings (e.g. `basic`) are not valid JSON
  }
  if (t.length > 1 && t[0] === "'" && t.endsWith("'")) return t.slice(1, -1);
  return t;
}

// Tokenizes a template path into `.key`, `[N]`/`.N` index, and
// `[field=value]`/`[field!=value]` match segments. `[0]` and `.0` both
// produce an `index` segment; anything else inside brackets that isn't a
// comparison is treated as a plain key (back-compat with `a[b]`).
export function parsePathSegments(path: string): PathSegment[] {
  const out: PathSegment[] = [];
  let buf = "";
  const flush = () => {
    if (buf) {
      out.push({ kind: "key", key: buf });
      buf = "";
    }
  };
  for (let i = 0; i < path.length; i++) {
    const ch = path[i];
    if (ch === ".") {
      flush();
      continue;
    }
    if (ch !== "[") {
      buf += ch;
      continue;
    }
    flush();
    let inner = "";
    let depth = 1;
    let quote: string | null = null;
    while (++i < path.length && depth > 0) {
      const c = path[i];
      if (quote) {
        if (c === quote) quote = null;
        inner += c;
        continue;
      }
      if (c === '"' || c === "'") {
        quote = c;
        inner += c;
        continue;
      }
      if (c === "[") depth++;
      if (c === "]" && --depth === 0) break;
      inner += c;
    }
    if (/^\d+$/.test(inner)) {
      out.push({ kind: "index", index: Number(inner) });
      continue;
    }
    const m = inner.match(/^([^=!]+?)\s*(!=|=)\s*([\s\S]*)$/);
    if (m) {
      out.push({ kind: "match", field: m[1]!.trim(), value: parseLiteral(m[3]!), negate: m[2] === "!=" });
    } else if (inner) {
      out.push({ kind: "key", key: inner });
    }
  }
  flush();
  return out;
}

function matchesValue(actual: unknown, expected: unknown): boolean {
  if (JSON.stringify(actual) === JSON.stringify(expected)) return true;
  if (actual === null || actual === undefined) return false;
  // `[id=42]` also matches a numeric-looking string field, and vice versa.
  return String(actual) === String(expected);
}

export function getValueAtPath(obj: unknown, path: string): unknown {
  const segments = parsePathSegments(path);
  let current: unknown = obj;

  for (const seg of segments) {
    if (current === null || current === undefined) return undefined;

    if (seg.kind === "match") {
      if (!Array.isArray(current)) return undefined;
      current = current.find((el) => {
        const hit = matchesValue(getValueAtPath(el, seg.field), seg.value);
        return seg.negate ? !hit : hit;
      });
      continue;
    }

    const part = seg.kind === "index" ? String(seg.index) : seg.key;

    if (typeof current === "object") {
      const prop = (current as Record<string, unknown>)[part];
      if (prop !== undefined) {
        current = prop;
        continue;
      }
    }

    if (seg.kind === "key" && HELPERS.has(part)) {
      const result = applyHelper(current, part);
      if (result !== undefined) {
        current = result;
        continue;
      }
    }

    if (typeof current === "object") {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }

  return current;
}

export function resolveStepRef(stepCtx: StepContext, path: string): unknown {
  if (path === "status") return stepCtx.status;
  if (path === "headers") return stepCtx.headers;
  if (path.startsWith("headers.")) return stepCtx.headers[path.slice(8)];
  if (path === "body") return stepCtx.body;
  if (path.startsWith("body.")) return getValueAtPath(stepCtx.body, path.slice(5));
  if (path === "html") return stepCtx.html ?? undefined;
  if (path.startsWith("html.")) return stepCtx.html ? getHtmlValueAtPath(stepCtx.html, path.slice(5)) : undefined;
  if (path === "xml") return stepCtx.xml ?? undefined;
  if (path.startsWith("xml.")) return stepCtx.xml ? getXmlValueAtPath(stepCtx.xml, path.slice(4)) : undefined;
  return undefined;
}

export function resolveTemplateValue(trimmed: string, context: ExecutionContext): unknown {
  if (trimmed === "captures") return context.captures ?? {};
  if (trimmed.startsWith("captures.")) {
    return getValueAtPath(context.captures ?? {}, trimmed.slice("captures.".length));
  }

  if (trimmed.startsWith("env.")) {
    const varName = trimmed.slice(4);
    return context.env[varName];
  }

  if (trimmed === "response" || trimmed.startsWith("response.")) {
    const currentStep = context.steps[context.steps.length - 1];
    if (!currentStep) return undefined;
    if (trimmed === "response") return currentStep.body;
    return resolveStepRef(currentStep, trimmed.slice("response.".length));
  }

  const longMatch = trimmed.match(/^steps\.(\d+)\.response\.(.+)$/);
  if (longMatch) {
    const stepIdx = parseInt(longMatch[1]!, 10);
    const stepCtx = context.steps[stepIdx];
    if (!stepCtx) return undefined;
    return resolveStepRef(stepCtx, longMatch[2]!);
  }

  const shortMatch = trimmed.match(/^steps\.(\d+)\.(.+)$/);
  if (shortMatch) {
    const stepIdx = parseInt(shortMatch[1]!, 10);
    const stepCtx = context.steps[stepIdx];
    if (!stepCtx) return undefined;
    return resolveStepRef(stepCtx, shortMatch[2]!);
  }

  return undefined;
}

function stringifyTemplateValue(value: unknown): string | null {
  if (value === undefined) return null;
  if (value === null) return "null";
  if (typeof value === "string") return value;
  if (typeof value === "object") {
    const node = value as { tag?: unknown; text?: unknown; value?: unknown };
    if ("tag" in node && typeof node.text === "string" && node.text) return node.text;
    if ("tag" in node && typeof node.value === "string" && node.value) return node.value;
    return JSON.stringify(value);
  }
  return String(value);
}

export function resolveTemplates(text: string, context: ExecutionContext): string {
  // Templates come from stored JSON (log lines, URLs, headers) that may not be
  // a string at all if the flow was imported from a hand-written export.
  if (typeof text !== "string") return text == null ? "" : String(text);
  return text.replace(/\{\{([^}]+)\}\}/g, (match, expr: string) => {
    const trimmed = expr.trim();
    const value = resolveTemplateValue(trimmed, context);
    const str = stringifyTemplateValue(value);
    return str === null ? match : str;
  });
}

// Operands arrive from user/AI-authored JSON, where a raw literal (0, true,
// null) is a valid way to write a value. Anything that isn't a string is
// already the resolved value — return it as-is rather than string-parsing it.
export function resolveOperand(raw: unknown, context: ExecutionContext): unknown {
  if (typeof raw !== "string") return raw;
  const single = raw.match(/^\s*\{\{([^}]+)\}\}\s*$/);
  if (single) return resolveTemplateValue(single[1]!.trim(), context);
  if (raw.includes("{{")) return resolveTemplates(raw, context);
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

export function resolveCaptureValue(
  capture: { path: string },
  stepCtx: StepContext,
  context: ExecutionContext,
): unknown {
  if (capture.path.includes("{{")) return resolveOperand(capture.path, context);
  return resolveStepRef(stepCtx, capture.path);
}
