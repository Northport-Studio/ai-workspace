/**
 * The API reference at /docs/api, read from the API's own OpenAPI document
 * (`bun run codegen` writes it next to the generated types), so it cannot
 * drift from the routes. Built into the prerendered page; nothing is fetched.
 */
import document from "@yard/shared/openapi.json";

interface Schema {
	$ref?: string;
	type?: string | string[];
	enum?: unknown[];
	const?: unknown;
	items?: Schema;
	properties?: Record<string, Schema>;
	required?: string[];
	anyOf?: Schema[];
	oneOf?: Schema[];
	allOf?: Schema[];
	description?: string;
	additionalProperties?: boolean | Schema;
}

interface Parameter {
	name: string;
	in: string;
	required?: boolean;
	description?: string;
	schema?: Schema;
}

interface Operation {
	tags?: string[];
	summary?: string;
	description?: string;
	parameters?: Parameter[];
	requestBody?: { content?: Record<string, { schema?: Schema }> };
	responses?: Record<string, { description?: string; content?: Record<string, { schema?: Schema }> }>;
}

export interface ApiField {
	name: string;
	type: string;
	/** Schema names the type mentions, linked to their entry under Schemas. */
	refs: string[];
	required: boolean;
	description?: string;
}

export interface ApiShape {
	/** The type in one line, e.g. `CreatedApiKey` or `object`. */
	type: string;
	refs: string[];
	/** The fields of an inline object; a named schema's fields are under Schemas. */
	fields: ApiField[];
}

export interface ApiOperation {
	id: string;
	method: string;
	path: string;
	summary: string;
	description?: string;
	params: ApiField[];
	query: ApiField[];
	body?: ApiShape;
	/** The success answer: its status and shape. */
	success?: { status: string; description: string; shape?: ApiShape };
	/** The error statuses it can answer, each with an `ErrorBody`. */
	errors: string[];
}

export interface ApiGroup {
	id: string;
	title: string;
	operations: ApiOperation[];
}

export interface ApiSchema {
	name: string;
	type: string;
	refs: string[];
	fields: ApiField[];
}

const doc = document as unknown as { info: { title: string; version: string }; paths: Record<string, Record<string, Operation>>; components: { schemas: Record<string, Schema> } };

const METHODS = ["get", "post", "put", "patch", "delete"];

/** Tag names as headings. Tags not listed are capitalized as they are. */
const TITLES: Record<string, string> = { meta: "Health", "api-keys": "API keys", cli: "CLI sign-in", github: "GitHub", direct: "Direct computer domains" };

const refName = (ref: string): string => ref.split("/").pop()!;

/** One line for a schema's type, with the named schemas it mentions. */
function typeOf(schema: Schema | undefined, refs: Set<string>): string {
	if (!schema) return "unknown";
	if (schema.$ref) {
		const name = refName(schema.$ref);
		refs.add(name);
		return name;
	}
	const union = schema.anyOf ?? schema.oneOf;
	if (union) return union.map((s) => typeOf(s, refs)).join(" | ");
	if (schema.allOf) return schema.allOf.map((s) => typeOf(s, refs)).join(" & ");
	if (schema.const !== undefined) return JSON.stringify(schema.const);
	if (schema.enum) return schema.enum.map((v) => JSON.stringify(v)).join(" | ");
	const types = Array.isArray(schema.type) ? schema.type : schema.type ? [schema.type] : [];
	const named = types.map((t) => (t === "array" ? `${wrap(typeOf(schema.items, refs))}[]` : t));
	return named.join(" | ") || (schema.properties ? "object" : "unknown");
}

const wrap = (type: string): string => (type.includes(" ") ? `(${type})` : type);

function fieldsOf(schema: Schema | undefined): ApiField[] {
	if (!schema?.properties) return [];
	const required = new Set(schema.required ?? []);
	return Object.entries(schema.properties).map(([name, prop]) => {
		const refs = new Set<string>();
		return { name, type: typeOf(prop, refs), refs: [...refs], required: required.has(name), ...(prop.description ? { description: prop.description } : {}) };
	});
}

function shapeOf(schema: Schema | undefined): ApiShape | undefined {
	if (!schema) return undefined;
	const refs = new Set<string>();
	const type = typeOf(schema, refs);
	return { type, refs: [...refs], fields: schema.$ref ? [] : fieldsOf(schema) };
}

const json = (content: Record<string, { schema?: Schema }> | undefined): Schema | undefined => content?.["application/json"]?.schema;

function param(p: Parameter): ApiField {
	const refs = new Set<string>();
	return { name: p.name, type: typeOf(p.schema, refs), refs: [...refs], required: p.required ?? false, ...(p.description ? { description: p.description } : {}) };
}

function operation(method: string, path: string, op: Operation): ApiOperation {
	const statuses = Object.keys(op.responses ?? {});
	const ok = statuses.find((s) => s.startsWith("2"));
	const response = ok ? op.responses![ok]! : undefined;
	return {
		id: `${method}-${path}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
		method: method.toUpperCase(),
		path,
		summary: op.summary ?? "",
		...(op.description ? { description: op.description } : {}),
		params: (op.parameters ?? []).filter((p) => p.in === "path").map(param),
		query: (op.parameters ?? []).filter((p) => p.in === "query").map(param),
		...(op.requestBody ? { body: shapeOf(json(op.requestBody.content)) } : {}),
		...(ok && response ? { success: { status: ok, description: response.description ?? "", shape: shapeOf(json(response.content)) } } : {}),
		errors: statuses.filter((s) => !s.startsWith("2")),
	};
}

const groups: ApiGroup[] = (() => {
	const byTag = new Map<string, ApiOperation[]>();
	for (const [path, item] of Object.entries(doc.paths)) {
		for (const method of METHODS) {
			const op = item[method];
			if (!op) continue;
			const tag = op.tags?.[0] ?? "other";
			// Instance administration is documented in docs/hosting.md, not for members.
			if (tag === "admin" || path.startsWith("/v1/admin")) continue;
			if (!byTag.has(tag)) byTag.set(tag, []);
			byTag.get(tag)!.push(operation(method, path, op));
		}
	}
	return [...byTag].map(([tag, operations]) => ({ id: `tag-${tag.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`, title: TITLES[tag] ?? tag.charAt(0).toUpperCase() + tag.slice(1), operations }));
})();

/** The named schemas the operations use, directly or through other schemas, by name. */
const schemas: ApiSchema[] = (() => {
	const seen = new Set<string>();
	const queue = groups.flatMap((g) => g.operations.flatMap((o) => [...(o.body?.refs ?? []), ...(o.success?.shape?.refs ?? []), ...o.params.flatMap((p) => p.refs), ...o.query.flatMap((p) => p.refs)]));
	const out: ApiSchema[] = [];
	while (queue.length) {
		const name = queue.shift()!;
		if (seen.has(name) || name === "ErrorBody") continue;
		seen.add(name);
		const schema = doc.components.schemas[name];
		if (!schema) continue;
		const refs = new Set<string>();
		const type = schema.properties ? "object" : typeOf(schema, refs);
		const fields = fieldsOf(schema);
		for (const f of fields) f.refs.forEach((r) => refs.add(r));
		queue.push(...refs);
		out.push({ name, type, refs: [...refs], fields });
	}
	return out.sort((a, b) => a.name.localeCompare(b.name));
})();

export const apiGroups = (): ApiGroup[] => groups;
export const apiSchemas = (): ApiSchema[] => schemas;
export const errorBody = (): ApiField[] => fieldsOf(doc.components.schemas.ErrorBody);
