import type {
  ExecStep,
  ExecutionContext,
  StepContext,
  StepResultData,
  FailureSource,
} from "./types";
import { resolveTemplates } from "./template";
import { evaluateAssertions } from "./assertions";
import { parseHtmlToTree, parseXmlToTree, type HtmlNode, type XmlNode } from "./parsers";
import { assertUrlAllowed, secureFetch, type NetworkPolicy } from "./ssrf";

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface ExecuteStepOptions {
  networkPolicy?: NetworkPolicy;
  /** Replaces the global fetch (tests); still subject to `networkPolicy` checks. */
  fetch?: FetchLike;
  /**
   * Invoked when a step fails before any HTTP response was produced.
   * Resolves true when the runner's own egress is verifiably healthy — in
   * which case the fault belongs to the target, not to us.
   */
  probeEgress?: () => Promise<boolean>;
}

// Bun reports connect/DNS faults as "Unable to connect. Is the computer able
// to access the url?" and an AbortSignal.timeout as "The operation timed out.",
// so both spellings of timeout and the connect phrasing have to be listed.
const NETWORK_FAULT_PATTERNS = [
  "timeout", "timed out", "abort", "fetch failed", "unable to connect",
  "socket connection was closed", "socket hang up", "connection closed",
  "connection refused", "econnrefused", "econnreset", "enotfound", "eai_again",
  "etimedout", "ehostunreach", "enetunreach", "epipe", "dns",
];

/**
 * True when the request never produced an HTTP response, so the failure
 * could plausibly be the runner's own network rather than the target's.
 * SSRF policy blocks are excluded — those are a verdict about the URL.
 */
export function isNetworkLevelFailure(error: string): boolean {
  if (error.startsWith("Blocked request")) return false;
  const lower = error.toLowerCase();
  return NETWORK_FAULT_PATTERNS.some((p) => lower.includes(p));
}

/** An injected fetch still answers to the address policy (it cannot pin DNS). */
async function guardedFetch(url: string, init: RequestInit, policy: NetworkPolicy | undefined, fetcher: FetchLike): Promise<Response> {
  if (policy) await assertUrlAllowed(url, policy);
  return fetcher(url, init);
}

export async function executeStepRequest(
  step: ExecStep,
  context: ExecutionContext,
  options: ExecuteStepOptions = {},
): Promise<StepResultData> {
  try {
    const resolvedUrl = resolveTemplates(step.url, context);

    const resolvedHeaders: Record<string, string> = {};
    for (const [key, value] of Object.entries(step.headers)) {
      resolvedHeaders[key] = resolveTemplates(value, context);
    }

    let resolvedBody: NonNullable<RequestInit["body"]> | undefined;
    if (step.body && step.method !== "GET" && step.method !== "DELETE") {
      if (step.bodyType === "file") {
        throw new Error("File bodies are not supported: paste the body as text");
      } else {
        let bodyContent = resolveTemplates(step.body, context);
        if (step.bodyWrapped) {
          bodyContent = JSON.stringify({ body: bodyContent });
        }
        resolvedBody = bodyContent;
      }
    }

    if (
      resolvedBody &&
      typeof resolvedBody === "string" &&
      !resolvedHeaders["Content-Type"] &&
      !resolvedHeaders["content-type"]
    ) {
      resolvedHeaders["Content-Type"] = "application/json";
    }

    const startTime = Date.now();
    const requestInit: RequestInit = {
      method: step.method,
      headers: resolvedHeaders,
      body: resolvedBody,
      signal: AbortSignal.timeout(step.timeoutMs),
    };
    const response = options.fetch
      ? await guardedFetch(resolvedUrl, requestInit, options.networkPolicy, options.fetch)
      : options.networkPolicy
        ? await secureFetch(resolvedUrl, requestInit, options.networkPolicy)
        : await fetch(resolvedUrl, requestInit);
    const responseTimeMs = Date.now() - startTime;

    const responseText = await response.text();
    const responseHeaders: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      responseHeaders[key] = value;
    });

    const contentType = response.headers.get("content-type") || "";

    let parsedBody: unknown = responseText;
    let htmlTree: HtmlNode | null = null;
    let xmlTree: XmlNode | null = null;

    if (contentType.includes("application/json") || contentType.includes("+json")) {
      try { parsedBody = JSON.parse(responseText); } catch { /* keep as text */ }
    } else if (contentType.includes("text/html") || contentType.includes("application/xhtml")) {
      htmlTree = parseHtmlToTree(responseText);
      try { parsedBody = JSON.parse(responseText); } catch { /* keep as text */ }
    } else if (
      contentType.includes("text/xml") ||
      contentType.includes("application/xml") ||
      contentType.includes("+xml")
    ) {
      xmlTree = parseXmlToTree(responseText);
      try { parsedBody = JSON.parse(responseText); } catch { /* keep as text */ }
    } else {
      try {
        parsedBody = JSON.parse(responseText);
      } catch {
        const trimmed = responseText.trim();
        if (
          trimmed.startsWith("<!DOCTYPE") ||
          trimmed.startsWith("<html") ||
          trimmed.startsWith("<HTML")
        ) {
          htmlTree = parseHtmlToTree(responseText);
        } else if (
          trimmed.startsWith("<?xml") ||
          (trimmed.startsWith("<") && !trimmed.startsWith("<!"))
        ) {
          xmlTree = parseXmlToTree(responseText);
        }
      }
    }

    const storedBody =
      responseText.length > 50000
        ? responseText.slice(0, 50000) + "\n... [truncated]"
        : responseText;

    const currentStepCtx: StepContext = {
      status: response.status,
      headers: responseHeaders,
      body: parsedBody,
      html: htmlTree,
      xml: xmlTree,
      contentType,
    };
    const evalContext: ExecutionContext = {
      ...context,
      steps: [...context.steps, currentStepCtx],
    };

    const assertionResults = evaluateAssertions(
      step.assertions,
      { statusCode: response.status, responseTimeMs, body: parsedBody },
      evalContext,
    );

    const allPassed = assertionResults.every((r) => r.passed);

    const logOutput: string[] = [];
    if (step.logs && step.logs.length > 0) {
      for (const logTemplate of step.logs) {
        logOutput.push(resolveTemplates(logTemplate, evalContext));
      }
    }

    return {
      status: allPassed ? "passed" : "failed",
      statusCode: response.status,
      responseTimeMs,
      responseBody: storedBody,
      responseHeaders,
      responseContentType: contentType || null,
      assertionResults,
      logOutput,
      error: null,
      failureSource: allPassed ? null : "target",
    };
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : String(err);
    const isTimeout =
      !error.startsWith("Blocked request") &&
      (error.includes("timeout") || error.includes("abort"));

    let failureSource: FailureSource = "target";
    if (options.probeEgress && isNetworkLevelFailure(error)) {
      // The runner asks its own control plane whether it still has egress.
      // Unreachable control plane => this box is the problem, not the target.
      const egressHealthy = await options.probeEgress();
      if (!egressHealthy) failureSource = "runner";
    }

    return {
      status: isTimeout ? "timeout" : "error",
      statusCode: null,
      responseTimeMs: null,
      responseBody: null,
      responseHeaders: null,
      responseContentType: null,
      assertionResults: [],
      logOutput: [],
      error,
      failureSource,
    };
  }
}
