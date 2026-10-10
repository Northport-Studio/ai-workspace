import { RequestError } from "@yard/shared";
import { FlowStep, HttpMethod, type Assertion } from "@yard/shared/contract";

/** A step as a parser builds it, before it gets an id and the contract's defaults. */
export interface ImportedStep {
	name: string;
	method: string;
	url: string;
	headers: Record<string, string>;
	bodyType: "json" | "text" | "form";
	body: string | null;
	assertions: Assertion[];
}

/** What every parser hands back: steps in order (folder path already in the name), plus what the user should know. */
export interface ParseResult {
	title: string | null;
	steps: ImportedStep[];
	variables: string[];
	warnings: string[];
}

export const MAX_IMPORT_BYTES = 2_000_000;
export const MAX_CURL_CHARS = 20_000;
/** The most steps a flow holds (`CreateFlowBody.steps`). */
export const MAX_STEPS = 50;

export function importFailed(message: string): never {
	throw new RequestError(400, "import_failed", message);
}

const TEMPLATE_VAR_RE = /\{\{\s*([^}]+?)\s*\}\}/g;
const NAMESPACED_RE = /^(env|steps|captures)\.|^response(\.|$)/;

/**
 * Postman and OpenAPI use bare `{{name}}` placeholders; flows resolve `{{env.X}}`. Rewrites the
 * bare ones into the env namespace and returns their names so the user can create them.
 */
export function normalizeTemplateVars(input: string): { value: string; vars: string[] } {
	const vars: string[] = [];
	const value = input.replace(TEMPLATE_VAR_RE, (_match, name: string) => {
		if (NAMESPACED_RE.test(name)) return `{{${name}}}`;
		if (!vars.includes(name)) vars.push(name);
		return `{{env.${name}}}`;
	});
	return { value, vars };
}

const SENSITIVE_BODY_RE = /password|secret|token|client_secret|api[_-]?key/i;

/** Request bodies that carry credentials usually get credentials back, so the response is censored. */
export function looksSensitive(body: string | null): boolean {
	return !!body && SENSITIVE_BODY_RE.test(body);
}

export function hasHeader(headers: Record<string, string>, name: string): boolean {
	const lower = name.toLowerCase();
	return Object.keys(headers).some((key) => key.toLowerCase() === lower);
}

export const okAssertion = (expected = 200): Assertion => ({ type: "status_code", expected });

/** Validates the parsed steps against the contract, caps them, and builds the response. */
export function finish(parsed: ParseResult, name?: string): { name: string; steps: FlowStep[]; warnings: string[] } {
	const warnings = [...parsed.warnings];
	const steps: FlowStep[] = [];
	for (const step of parsed.steps) {
		const method = HttpMethod.safeParse(step.method.toUpperCase());
		if (!method.success) {
			warnings.push(`${step.name}: skipped, method ${step.method} is not supported`);
			continue;
		}
		const result = FlowStep.safeParse({
			...step,
			id: crypto.randomUUID().slice(0, 8),
			name: step.name.slice(0, 200) || "Imported step",
			method: method.data,
			sensitiveBody: looksSensitive(step.body),
		});
		if (!result.success) {
			const issue = result.error.issues[0];
			warnings.push(`${step.name}: skipped, ${issue?.path.join(".") || "step"} ${issue?.message.toLowerCase() ?? "is invalid"}`);
			continue;
		}
		steps.push(result.data);
	}
	if (steps.length > MAX_STEPS) {
		warnings.push(`Found ${steps.length} requests; kept the first ${MAX_STEPS} (a flow holds at most ${MAX_STEPS} steps)`);
		steps.length = MAX_STEPS;
	}
	if (steps.length === 0) importFailed(warnings[0] ? `No requests could be imported (${warnings[0]})` : "No requests found to import");
	if (parsed.variables.length > 0) {
		warnings.push(`Uses variables: ${parsed.variables.join(", ")} — set them in the flow's environment`);
	}
	return { name: name?.trim() || parsed.title?.trim().slice(0, 200) || "Imported flow", steps, warnings };
}

/** `Basic …` header value; encodes UTF-8 first because `btoa` only takes Latin-1. */
export function basicAuth(credentials: string): string {
	return `Basic ${btoa(String.fromCharCode(...new TextEncoder().encode(credentials)))}`;
}
