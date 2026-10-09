// Pure types of the check engine. The wire shapes (zod) live in
// packages/shared/src/contract/monitors.ts and must stay assignable to these.

// ============================================================================
// Flow domain types (canonical here; re-exported by api schema)
// ============================================================================

import type { JsonSchemaSubset } from "./schema-assertion";

export type AssertionType =
  | "status_code"
  | "response_time"
  | "condition"
  | "field_exists"
  | "field_equals"
  | "response_schema";

export type ComparisonOperator =
  | "equals"
  | "not_equals"
  | "is_null"
  | "is_not_null"
  | "is_undefined"
  | "is_defined"
  | "is_nullish"
  | "is_not_nullish"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "contains"
  | "not_contains"
  | "starts_with"
  | "ends_with"
  | "matches_regex"
  | "not_matches_regex"
  | "is_truthy"
  | "is_falsy"
  | "is_empty"
  | "is_not_empty"
  | "type_is";

export type Assertion =
  | { type: "status_code"; expected: number }
  | { type: "response_time"; maxMs: number }
  | { type: "condition"; left: string; operator: ComparisonOperator; right?: string }
  | { type: "field_exists"; path: string }
  | { type: "field_equals"; path: string; expected: unknown }
  | { type: "response_schema"; schema: JsonSchemaSubset };

export interface AssertionResult {
  type: string;
  target?: string;
  expected?: unknown;
  actual: unknown;
  passed: boolean;
}

export type StepStatus = "passed" | "failed" | "timeout" | "error" | "skipped";
/**
 * Who is to blame for a non-passing step: the monitored target, or the
 * runner's own host/network (DNS, egress, saturated box). Runner-sourced
 * faults are evidence about the runner, not about the target, and must not
 * count towards uptime or alert streaks.
 */
export type FailureSource = "target" | "runner";
export type RunStatus =
  | "running"
  | "passed"
  | "failed"
  | "timeout"
  | "error"
  /** The runner could not produce a verdict about the target. Not a failure. */
  | "inconclusive";
export type TerminalRunStatus = Exclude<RunStatus, "running">;
export type TriggerType = "schedule" | "manual" | "webhook" | "agent";

export interface StepCapture {
  /** Identifier used as `{{captures.<name>}}`. */
  name: string;
  /** `body.token`, `status`, `headers.etag`, or a full `{{…}}` template. */
  path: string;
}

// ============================================================================
// Step / context shapes used by the engine
// ============================================================================

export interface ExecStep {
  id?: string;
  order?: number;
  name?: string;
  method: string;
  url: string;
  headers: Record<string, string>;
  bodyType: string;
  body: string | null;
  bodyWrapped: boolean;
  sensitiveBody?: boolean;
  assertions: Assertion[];
  logs?: string[];
  timeoutMs: number;
  retries?: number;
  retryDelayMs?: number;
  /** Optional expression gating this step. Empty/absent = always evaluated. */
  runIf?: string | null;
  /** Teardown step: runs even after an earlier step failed. */
  alwaysRun?: boolean;
  captures?: StepCapture[];
}

import type { HtmlNode, XmlNode } from "./parsers";

export interface StepContext {
  status: number;
  headers: Record<string, string>;
  body: unknown;
  html?: HtmlNode | null;
  xml?: XmlNode | null;
  contentType?: string;
}

export interface ExecutionContext {
  steps: StepContext[];
  env: Record<string, string>;
  captures?: Record<string, unknown>;
}

export type StepSkipReason = "condition" | "previous_failure";

export interface StepResultData {
  status: StepStatus;
  statusCode: number | null;
  responseTimeMs: number | null;
  responseBody: string | null;
  responseHeaders: Record<string, string> | null;
  responseContentType: string | null;
  assertionResults: AssertionResult[];
  logOutput: string[];
  error: string | null;
  attempts?: number;
  skipReason?: StepSkipReason | null;
  isCleanup?: boolean;
  /**
   * Null when the step passed or was skipped. Absent on frames from runners
   * predating this field — consumers must treat that as `"target"`.
   */
  failureSource?: FailureSource | null;
}

