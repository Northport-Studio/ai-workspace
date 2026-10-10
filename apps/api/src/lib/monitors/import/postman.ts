import { checkUrlShape } from "@yard/monitors";
import { basicAuth, hasHeader, importFailed, normalizeTemplateVars, okAssertion, type ImportedStep, type ParseResult } from "./types.ts";

interface KeyValue {
	key: string;
	value?: string;
	disabled?: boolean;
}

// biome-ignore lint/suspicious/noExplicitAny: an untrusted document, every field is checked where it is read
type Json = any;

const kv = (list: unknown): KeyValue[] => (Array.isArray(list) ? list.filter((x): x is KeyValue => !!x && typeof x.key === "string") : []);
const field = (fields: KeyValue[], key: string): string => String(fields.find((f) => f.key === key)?.value ?? "");

/** Turns Postman's request or collection auth into headers or query parameters. */
function applyAuth(auth: Json, headers: Record<string, string>, query: string[], warnings: string[], stepName: string): void {
	if (!auth || typeof auth !== "object") return;
	const type = auth.type;
	if (type === "bearer") {
		headers.Authorization = `Bearer ${field(kv(auth.bearer), "token")}`;
	} else if (type === "basic") {
		const fields = kv(auth.basic);
		headers.Authorization = basicAuth(`${field(fields, "username")}:${field(fields, "password")}`);
	} else if (type === "apikey") {
		const fields = kv(auth.apikey);
		const key = field(fields, "key");
		const value = field(fields, "value");
		if (field(fields, "in") === "query") query.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
		else if (key) headers[key] = value;
	} else if (type && type !== "noauth") {
		warnings.push(`${stepName}: auth type "${type}" is not supported, add the credentials by hand`);
	}
}

function buildUrl(request: Json, warnings: string[], stepName: string): string {
	const url = request.url;
	if (typeof url === "string") return url;
	if (!url || typeof url !== "object") return "";
	let raw: string;
	if (typeof url.raw === "string") {
		raw = url.raw;
	} else {
		const host = Array.isArray(url.host) ? url.host.join(".") : url.host || "";
		const path = Array.isArray(url.path) ? url.path.join("/") : url.path || "";
		raw = `${url.protocol || "https"}://${host}${path ? `/${path}` : ""}`;
	}
	for (const v of kv(url.variable)) {
		if (v.value !== undefined) raw = raw.replace(`:${v.key}`, String(v.value)).replace(`{${v.key}}`, String(v.value));
		else warnings.push(`${stepName}: path variable "${v.key}" has no value, left as it is`);
	}
	const query = kv(url.query).filter((q) => !q.disabled);
	if (query.length > 0 && !raw.includes("?")) raw = `${raw}?${query.map((q) => `${q.key}=${q.value ?? ""}`).join("&")}`;
	return raw;
}

function buildBody(request: Json, headers: Record<string, string>, warnings: string[], stepName: string): Pick<ImportedStep, "body" | "bodyType"> {
	const body = request.body;
	if (!body || !body.mode || body.mode === "none") return { body: null, bodyType: "json" };
	switch (body.mode) {
		case "raw": {
			const language = body.options?.raw?.language;
			return { body: typeof body.raw === "string" ? body.raw : "", bodyType: language && language !== "json" ? "text" : "json" };
		}
		case "urlencoded": {
			const params = kv(body.urlencoded)
				.filter((f) => !f.disabled)
				.map((f) => `${encodeURIComponent(f.key)}=${encodeURIComponent(f.value ?? "")}`)
				.join("&");
			if (!hasHeader(headers, "Content-Type")) headers["Content-Type"] = "application/x-www-form-urlencoded";
			return { body: params, bodyType: "form" };
		}
		case "graphql": {
			let variables: unknown;
			try {
				variables = body.graphql?.variables ? JSON.parse(body.graphql.variables) : undefined;
			} catch {
				warnings.push(`${stepName}: GraphQL variables are not valid JSON and were left out`);
			}
			if (!hasHeader(headers, "Content-Type")) headers["Content-Type"] = "application/json";
			return { body: JSON.stringify({ query: body.graphql?.query ?? "", variables }), bodyType: "json" };
		}
		case "formdata":
		case "file":
			warnings.push(`${stepName}: multipart and file bodies are not supported, add the body in the editor`);
			return { body: null, bodyType: "json" };
		default:
			return { body: null, bodyType: "json" };
	}
}

function parseRequest(name: string, request: Json, collectionAuth: Json, variables: Set<string>, warnings: string[]): ImportedStep {
	const normalized = (input: string) => {
		const { value, vars } = normalizeTemplateVars(input);
		for (const v of vars) variables.add(v);
		return value;
	};
	const headers: Record<string, string> = {};
	for (const h of kv(request.header)) if (!h.disabled) headers[h.key] = String(h.value ?? "");

	const query: string[] = [];
	applyAuth(request.auth ?? collectionAuth, headers, query, warnings, name);
	let url = buildUrl(request, warnings, name);
	if (query.length > 0) url = `${url}${url.includes("?") ? "&" : "?"}${query.join("&")}`;
	url = normalized(url);

	const { body, bodyType } = buildBody(request, headers, warnings, name);
	for (const key of Object.keys(headers)) headers[key] = normalized(headers[key]!);

	if (url && !url.includes("{{")) {
		const shape = checkUrlShape(url);
		if (!shape.ok) warnings.push(`${name}: the URL ${shape.reason}`);
	}
	return {
		name,
		method: String(request.method || "GET").toUpperCase(),
		url,
		headers,
		bodyType,
		body: body === null ? null : normalized(body),
		assertions: [okAssertion()],
	};
}

/** Parses a Postman Collection (v2.0 or v2.1); folders are flattened in order and named "Folder / Request". */
export function parsePostman(json: unknown): ParseResult {
	if (!json || typeof json !== "object") importFailed("The collection must be a JSON object");
	const collection = json as Json;
	const schema = String(collection.info?.schema ?? "");
	if (!schema.includes("v2.1.0") && !schema.includes("v2.0.0")) importFailed("Unsupported Postman schema: export the collection as Collection v2.1");

	const warnings: string[] = [];
	if (!schema.includes("v2.1.0")) warnings.push("The collection uses schema v2.0, some fields may not map exactly");

	const variables = new Set<string>();
	const steps: ImportedStep[] = [];
	const walk = (items: unknown, path: string[]) => {
		if (!Array.isArray(items)) return;
		for (const item of items as Json[]) {
			if (!item || typeof item !== "object") continue;
			if (Array.isArray(item.item)) {
				walk(item.item, [...path, String(item.name || "Untitled folder")]);
			} else if (item.request) {
				const name = [...path, String(item.name || "Untitled request")].join(" / ");
				const step = parseRequest(name, typeof item.request === "string" ? { url: item.request } : item.request, collection.auth, variables, warnings);
				if (step.url) steps.push(step);
				else warnings.push(`${name}: skipped, it has no URL`);
			}
		}
	};
	walk(collection.item, []);

	return { title: typeof collection.info?.name === "string" ? collection.info.name : null, steps, variables: [...variables], warnings };
}
