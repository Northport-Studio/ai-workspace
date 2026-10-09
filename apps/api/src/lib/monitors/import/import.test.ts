import { describe, expect, test } from "bun:test";
import { RequestError } from "@yard/shared";
import { importFlow } from "./index.ts";
import { normalizeTemplateVars } from "./types.ts";

function failure(run: () => unknown): RequestError {
	try {
		run();
	} catch (err) {
		if (err instanceof RequestError) return err;
		throw err;
	}
	throw new Error("expected a RequestError");
}

describe("curl", () => {
	test("headers, JSON data and -u become one POST step", () => {
		const result = importFlow(
			"curl",
			`$ curl -X POST 'https://api.example.com/v1/login' \\
  -H 'Content-Type: application/json' -H "X-Trace: a b" \\
  -u alice:s3cret --compressed \\
  -d '{"user":"alice","password":"pw"}'`,
		);
		expect(result.name).toBe("POST /v1/login");
		expect(result.warnings).toEqual([]);
		const [step] = result.steps;
		expect(step).toMatchObject({
			method: "POST",
			url: "https://api.example.com/v1/login",
			bodyType: "json",
			body: '{"user":"alice","password":"pw"}',
			sensitiveBody: true,
			assertions: [{ type: "status_code", expected: 200 }],
			retries: 0,
			captures: [],
		});
		expect(step!.headers).toEqual({ "Content-Type": "application/json", "X-Trace": "a b", Authorization: `Basic ${btoa("alice:s3cret")}` });
		expect(step!.id).toHaveLength(8);
	});

	test("-G moves the data into the query string; form data defaults to form", () => {
		const get = importFlow("curl", "curl -G https://example.com/search -d q=yard -d page=2", "Search");
		expect(get.name).toBe("Search");
		expect(get.steps[0]).toMatchObject({ method: "GET", url: "https://example.com/search?q=yard&page=2", body: null });

		const post = importFlow("curl", "curl https://example.com/form --data 'a=1&b=2'");
		expect(post.steps[0]).toMatchObject({ method: "POST", bodyType: "form", body: "a=1&b=2", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
	});

	test("warns about unknown flags and bad URLs; refuses non-curl input", () => {
		const result = importFlow("curl", "curl --retry-all-errors ftp://example.com/x");
		expect(result.warnings).toEqual(["Ignored unsupported curl flag: --retry-all-errors", "The URL must use http or https"]);
		expect(failure(() => importFlow("curl", "wget https://example.com"))).toMatchObject({ status: 400, code: "import_failed" });
		expect(failure(() => importFlow("curl", "curl -s")).message).toBe("No URL found in the curl command");
		expect(failure(() => importFlow("curl", `curl https://e.com/${"x".repeat(20_000)}`)).message).toContain("too long");
	});

	test("a method outside the contract skips the step", () => {
		expect(failure(() => importFlow("curl", "curl -X PROPFIND https://example.com/dav")).message).toContain("method PROPFIND is not supported");
	});
});

describe("postman", () => {
	const collection = {
		info: { name: "Shop API", schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json" },
		auth: { type: "bearer", bearer: [{ key: "token", value: "{{TOKEN}}" }] },
		item: [
			{ name: "Health", request: { method: "GET", url: { raw: "{{baseUrl}}/health" } } },
			{
				name: "Auth",
				item: [
					{
						name: "Login",
						request: {
							method: "POST",
							header: [{ key: "X-Tenant", value: "{{tenant}}" }, { key: "X-Off", value: "1", disabled: true }],
							url: { raw: "{{baseUrl}}/login", host: ["{{baseUrl}}"], path: ["login"] },
							body: { mode: "raw", raw: '{"user":"{{user}}","next":"{{steps.0.body.id}}"}', options: { raw: { language: "json" } } },
						},
					},
					{
						name: "Form",
						request: { method: "POST", auth: { type: "noauth" }, url: "{{baseUrl}}/form", body: { mode: "urlencoded", urlencoded: [{ key: "a b", value: "c&d" }] } },
					},
					{ name: "Upload", request: { method: "POST", url: "{{baseUrl}}/upload", body: { mode: "formdata", formdata: [] } } },
				],
			},
		],
	};

	test("folders flatten in order with their path in the step name; bare variables move to env", () => {
		const result = importFlow("postman", JSON.stringify(collection));
		expect(result.name).toBe("Shop API");
		expect(result.steps.map((s) => s.name)).toEqual(["Health", "Auth / Login", "Auth / Form", "Auth / Upload"]);
		const [health, login, form, upload] = result.steps;
		expect(health).toMatchObject({ method: "GET", url: "{{env.baseUrl}}/health", headers: { Authorization: "Bearer {{env.TOKEN}}" } });
		expect(login).toMatchObject({
			url: "{{env.baseUrl}}/login",
			headers: { "X-Tenant": "{{env.tenant}}", Authorization: "Bearer {{env.TOKEN}}" },
			bodyType: "json",
			body: '{"user":"{{env.user}}","next":"{{steps.0.body.id}}"}',
		});
		expect(form).toMatchObject({ bodyType: "form", body: "a%20b=c%26d", headers: { "Content-Type": "application/x-www-form-urlencoded" } });
		expect(form!.headers.Authorization).toBeUndefined();
		expect(upload!.body).toBeNull();
		expect(result.warnings).toEqual([
			"Auth / Upload: multipart and file bodies are not supported, add the body in the editor",
			"Uses variables: baseUrl, TOKEN, tenant, user — set them in the flow's environment",
		]);
	});

	test("caps the flow at 50 steps", () => {
		const big = { info: collection.info, item: Array.from({ length: 60 }, (_, i) => ({ name: `R${i}`, request: { method: "GET", url: `https://example.com/${i}` } })) };
		const result = importFlow("postman", JSON.stringify(big));
		expect(result.steps).toHaveLength(50);
		expect(result.warnings[0]).toContain("Found 60 requests; kept the first 50");
	});

	test("refuses invalid JSON and unknown schemas", () => {
		expect(failure(() => importFlow("postman", "{nope")).message).toBe("The collection is not valid JSON");
		expect(failure(() => importFlow("postman", JSON.stringify({ info: { schema: "v1" }, item: [] }))).message).toContain("Collection v2.1");
	});
});

describe("openapi", () => {
	const doc = {
		openapi: "3.0.3",
		info: { title: "Pets" },
		servers: [{ url: "https://{region}.pets.dev/v1", variables: { region: { default: "eu" } } }],
		security: [{ bearer: [] }],
		components: {
			securitySchemes: { bearer: { type: "http", scheme: "bearer" } },
			schemas: { Pet: { type: "object", required: ["id", "name"], properties: { id: { type: "integer" }, name: { type: "string" } } } },
		},
		paths: {
			"/pets": {
				get: {
					tags: ["pets"],
					summary: "List pets",
					security: [],
					parameters: [{ name: "limit", in: "query", required: true, schema: { type: "integer" } }],
					responses: { "200": { content: { "application/json": { schema: { type: "array", items: { $ref: "#/components/schemas/Pet" } } } } } },
				},
				post: {
					tags: ["pets"],
					summary: "Create a pet",
					requestBody: { content: { "application/json": { schema: { $ref: "#/components/schemas/Pet" } } } },
					responses: { "201": { content: { "application/json": { schema: { $ref: "#/components/schemas/Pet" } } } } },
				},
			},
			"/pets/{petId}": {
				delete: { tags: ["admin"], operationId: "deletePet", responses: { "204": { description: "gone" } } },
			},
		},
	};

	test("servers, two paths, tags as folders, auth and response schemas", () => {
		const result = importFlow("openapi", JSON.stringify(doc));
		expect(result.name).toBe("Pets");
		expect(result.steps.map((s) => `${s.method} ${s.name}`)).toEqual(["GET pets / List pets", "POST pets / Create a pet", "DELETE admin / deletePet"]);
		const [list, create, remove] = result.steps;
		expect(list).toMatchObject({ url: "https://eu.pets.dev/v1/pets?limit={{env.limit}}", headers: {}, body: null });
		expect(list!.assertions[1]).toEqual({
			type: "response_schema",
			schema: { type: "array", items: { type: "object", required: ["id", "name"], properties: { id: { type: "integer" }, name: { type: "string" } } } },
		});
		expect(create).toMatchObject({
			url: "https://eu.pets.dev/v1/pets",
			headers: { "Content-Type": "application/json", Authorization: "Bearer {{env.authToken}}" },
			body: JSON.stringify({ id: 0, name: "string" }, null, 2),
		});
		expect(create!.assertions[0]).toEqual({ type: "status_code", expected: 201 });
		expect(remove).toMatchObject({ url: "https://eu.pets.dev/v1/pets/{{env.petId}}", assertions: [{ type: "status_code", expected: 204 }] });
		expect(result.warnings).toEqual(["Uses variables: limit, authToken, petId — set them in the flow's environment"]);
	});

	test("YAML without servers falls back to {{env.baseUrl}}; Swagger 2 is refused", () => {
		const yaml = "openapi: 3.1.0\ninfo:\n  title: Tiny\npaths:\n  /health:\n    get:\n      responses:\n        '200':\n          description: ok\n";
		const result = importFlow("openapi", yaml, "My checks");
		expect(result.name).toBe("My checks");
		expect(result.steps[0]).toMatchObject({ name: "GET /health", url: "{{env.baseUrl}}/health" });
		expect(result.warnings).toContain("The document lists no server; URLs start with {{env.baseUrl}}");
		expect(failure(() => importFlow("openapi", JSON.stringify({ swagger: "2.0" }))).message).toContain("Swagger 2.0");
	});
});

test("normalizeTemplateVars leaves namespaced templates alone", () => {
	expect(normalizeTemplateVars("{{HOST}}/{{ env.X }}/{{steps.0.status}}/{{captures.id}}/{{response.body}}/{{HOST}}")).toEqual({
		value: "{{env.HOST}}/{{env.X}}/{{steps.0.status}}/{{captures.id}}/{{response.body}}/{{env.HOST}}",
		vars: ["HOST"],
	});
});

test("refuses sources over 2 MB", () => {
	expect(failure(() => importFlow("postman", "x".repeat(2_000_001))).message).toContain("too large");
});
