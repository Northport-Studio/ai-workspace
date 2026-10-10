import { checkUrlShape } from "@yard/monitors";
import type { Assertion } from "@yard/shared/contract";
import { importFailed, okAssertion, type ImportedStep, type ParseResult } from "./types.ts";

// biome-ignore lint/suspicious/noExplicitAny: an untrusted document, every field is checked where it is read
type Json = any;

const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "head", "options"] as const;
const MAX_REF_DEPTH = 5;

/** Follows a local `#/…` pointer; external refs are reported and dropped. */
function resolveRef(spec: Json, ref: string, visited: Set<string>, warnings: string[]): Json {
	if (!ref.startsWith("#/")) {
		if (!warnings.includes(`Ignored external $ref: ${ref}`)) warnings.push(`Ignored external $ref: ${ref}`);
		return undefined;
	}
	if (visited.has(ref)) return undefined;
	visited.add(ref);
	let node = spec;
	for (const part of ref.slice(2).split("/")) {
		node = node?.[decodeURIComponent(part.replace(/~1/g, "/").replace(/~0/g, "~"))];
		if (node === undefined) return undefined;
	}
	return node;
}

/** Resolves a possibly `$ref`'d node, following chains up to MAX_REF_DEPTH and stopping on cycles. */
function deref(spec: Json, node: Json, warnings: string[], depth = MAX_REF_DEPTH, visited = new Set<string>()): Json {
	if (depth <= 0 || !node || typeof node !== "object" || typeof node.$ref !== "string") return node;
	return deref(spec, resolveRef(spec, node.$ref, visited, warnings), warnings, depth - 1, visited);
}

/** Inlines a schema into the subset the `response_schema` assertion checks (type, nullable, enum, required, properties, items). */
function normalizedSchema(spec: Json, node: Json, depth = MAX_REF_DEPTH, seen = new Set<string>()): Record<string, unknown> | null {
	if (!node || typeof node !== "object" || depth <= 0) return null;
	if (typeof node.$ref === "string") {
		if (seen.has(node.$ref)) return null;
		seen.add(node.$ref);
		return normalizedSchema(spec, resolveRef(spec, node.$ref, new Set(), []), depth - 1, seen);
	}
	const result: Record<string, unknown> = {};
	for (const key of ["type", "nullable", "enum", "required"]) if (node[key] !== undefined) result[key] = node[key];
	if (node.properties && typeof node.properties === "object") {
		result.properties = Object.fromEntries(Object.entries(node.properties).map(([key, value]) => [key, normalizedSchema(spec, value, depth - 1, new Set(seen)) ?? {}]));
	}
	if (node.items) result.items = normalizedSchema(spec, node.items, depth - 1, new Set(seen)) ?? {};
	return result;
}

/** A minimal request body: the schema's example, else its required fields with placeholder values. */
function synthesizeExample(spec: Json, node: Json, depth: number): unknown {
	const schema = deref(spec, node, []);
	if (!schema || depth <= 0) return {};
	if (schema.example !== undefined) return schema.example;
	switch (schema.type) {
		case "object": {
			const obj: Record<string, unknown> = {};
			for (const key of Array.isArray(schema.required) ? schema.required : []) {
				if (schema.properties?.[key]) obj[key] = synthesizeExample(spec, schema.properties[key], depth - 1);
			}
			return obj;
		}
		case "string":
			return "string";
		case "number":
		case "integer":
			return 0;
		case "boolean":
			return false;
		case "array":
			return [];
		default:
			return {};
	}
}

/** The base URL: the first absolute server (variables filled with their defaults), else `{{env.baseUrl}}`. */
function baseUrl(spec: Json, variables: Set<string>, warnings: string[]): string {
	const servers: string[] = [];
	for (const s of Array.isArray(spec.servers) ? spec.servers : []) {
		let url = typeof s?.url === "string" ? s.url : "";
		for (const [name, v] of Object.entries<Json>(s?.variables ?? {})) url = url.replace(`{${name}}`, String(v?.default ?? ""));
		if (url) servers.push(url);
	}
	const absolute = servers.find((url) => /^https?:\/\//i.test(url));
	if (absolute) {
		if (servers.length > 1) warnings.push(`The document lists ${servers.length} servers; used ${absolute}`);
		return absolute.replace(/\/$/, "");
	}
	variables.add("baseUrl");
	if (servers[0]) {
		warnings.push(`The server URL "${servers[0]}" is relative; it is prefixed with {{env.baseUrl}}`);
		return `{{env.baseUrl}}${servers[0].replace(/^\/?/, "/").replace(/\/$/, "")}`;
	}
	warnings.push("The document lists no server; URLs start with {{env.baseUrl}}");
	return "{{env.baseUrl}}";
}

/** A template value goes into the URL as is, so `{{env.x}}` is not percent-encoded. */
const queryValue = (value: string) => (/^\{\{[^}]+\}\}$/.test(value) ? value : encodeURIComponent(value));

/** Applies the operation's (or the document's) first security requirement. */
function applySecurity(spec: Json, op: Json, headers: Record<string, string>, query: string[], variables: Set<string>): void {
	const security = op.security ?? spec.security;
	if (!Array.isArray(security) || security.length === 0) return;
	const schemeName = Object.keys(security[0] ?? {})[0];
	if (schemeName === undefined) return; // `security: [{}]` makes auth optional
	const scheme = deref(spec, spec.components?.securitySchemes?.[schemeName], []);
	if (scheme?.type === "apiKey" && typeof scheme.name === "string" && (scheme.in === "header" || scheme.in === "query")) {
		variables.add("apiKey");
		if (scheme.in === "header") headers[scheme.name] = "{{env.apiKey}}";
		else query.push(`${encodeURIComponent(scheme.name)}={{env.apiKey}}`);
		return;
	}
	variables.add("authToken");
	headers.Authorization = scheme?.type === "http" && String(scheme.scheme).toLowerCase() === "basic" ? "Basic {{env.authToken}}" : "Bearer {{env.authToken}}";
}

function buildStep(spec: Json, base: string, path: string, method: string, pathItem: Json, op: Json, variables: Set<string>, warnings: string[]): ImportedStep {
	const name = String(op.summary || op.operationId || `${method.toUpperCase()} ${path}`);
	let url = base + path.replace(/\{([^}]+)\}/g, (_match, param: string) => {
		variables.add(param);
		return `{{env.${param}}}`;
	});

	const headers: Record<string, string> = {};
	const query: string[] = [];
	const params = [...(Array.isArray(pathItem.parameters) ? pathItem.parameters : []), ...(Array.isArray(op.parameters) ? op.parameters : [])];
	for (const raw of params) {
		const param = deref(spec, raw, warnings);
		if (!param?.required || typeof param.name !== "string" || param.in === "path") continue;
		const given = param.example ?? param.schema?.example ?? param.schema?.default;
		if (given === undefined) variables.add(param.name);
		const value = given === undefined ? `{{env.${param.name}}}` : String(given);
		if (param.in === "query") query.push(`${encodeURIComponent(param.name)}=${queryValue(value)}`);
		else if (param.in === "header") headers[param.name] = value;
	}
	applySecurity(spec, op, headers, query, variables);
	if (query.length > 0) url += `${url.includes("?") ? "&" : "?"}${query.join("&")}`;

	let body: string | null = null;
	const json = deref(spec, op.requestBody, warnings)?.content?.["application/json"];
	if (json) {
		headers["Content-Type"] = "application/json";
		body = JSON.stringify(json.example !== undefined ? json.example : synthesizeExample(spec, json.schema, 3), null, 2);
	}

	const responses = op.responses && typeof op.responses === "object" ? op.responses : {};
	const status = Object.keys(responses).map(Number).filter((n) => n >= 200 && n < 300).sort((a, b) => a - b)[0] ?? 200;
	const response = deref(spec, responses[String(status)] ?? responses.default, warnings);
	const schema = normalizedSchema(spec, response?.content?.["application/json"]?.schema);
	const assertions: Assertion[] = [okAssertion(status)];
	if (schema && Object.keys(schema).length > 0) assertions.push({ type: "response_schema", schema });

	if (!url.includes("{{")) {
		const shape = checkUrlShape(url);
		if (!shape.ok) warnings.push(`${name}: the URL ${shape.reason}`);
	}
	return { name, method: method.toUpperCase(), url, headers, bodyType: "json", body, assertions };
}

/** Reads JSON, or YAML through Bun's built-in parser. */
function parseDocument(source: string): unknown {
	try {
		return JSON.parse(source);
	} catch {
		try {
			return Bun.YAML.parse(source);
		} catch {
			return importFailed("The document is neither valid JSON nor valid YAML");
		}
	}
}

/** Parses an OpenAPI 3.x document into one step per operation, grouped by each operation's first tag. */
export function parseOpenApi(source: string): ParseResult {
	const spec = parseDocument(source) as Json;
	if (!spec || typeof spec !== "object") importFailed("The document must be an object");
	if (spec.swagger === "2.0") importFailed("This is a Swagger 2.0 document: only OpenAPI 3.x is supported");
	if (typeof spec.openapi !== "string" || !spec.openapi.startsWith("3.")) importFailed("Only OpenAPI 3.x documents are supported");

	const warnings: string[] = [];
	const variables = new Set<string>();
	const base = baseUrl(spec, variables, warnings);
	const groups = new Map<string, ImportedStep[]>();
	for (const [path, pathItem] of Object.entries<Json>(spec.paths ?? {})) {
		if (!pathItem || typeof pathItem !== "object") continue;
		for (const method of HTTP_METHODS) {
			const op = pathItem[method];
			if (!op || typeof op !== "object") continue;
			const tag = Array.isArray(op.tags) && typeof op.tags[0] === "string" ? op.tags[0] : "";
			const step = buildStep(spec, base, path, method, pathItem, op, variables, warnings);
			groups.set(tag, [...(groups.get(tag) ?? []), step]);
		}
	}
	const tagged = [...groups.keys()].some(Boolean);
	const steps = [...groups].flatMap(([tag, list]) => (tagged && tag ? list.map((s) => ({ ...s, name: `${tag} / ${s.name}` })) : list));
	return { title: typeof spec.info?.title === "string" ? spec.info.title : null, steps, variables: [...variables], warnings };
}
