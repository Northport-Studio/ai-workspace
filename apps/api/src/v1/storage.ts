import { createRoute, z } from "@hono/zod-openapi";
import { RequestError } from "@yard/shared";
import { OrgStorage, StorageTestResult, UpdateOrgStorageBody } from "@yard/shared/contract";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { putCustomerSecret } from "../lib/vault.ts";
import { requireOrgAdmin } from "../lib/scope.ts";

const tags = ["storage"];
const OrgParam = z.object({ org: z.string() });

const get = createRoute({ method: "get", path: "/orgs/{org}/storage", tags, summary: "Where this organization's files are stored", request: { params: OrgParam }, responses: { 200: jsonRes(OrgStorage), ...errorResponses } });
const put = createRoute({ method: "put", path: "/orgs/{org}/storage", tags, summary: "Set the organization's bucket", request: { params: OrgParam, body: jsonBody(UpdateOrgStorageBody) }, responses: { 200: jsonRes(OrgStorage), ...errorResponses } });
const test = createRoute({ method: "post", path: "/orgs/{org}/storage/test", tags, summary: "Write, read and delete a probe object", request: { params: OrgParam }, responses: { 200: jsonRes(StorageTestResult), ...errorResponses } });

export function registerStorageRoutes(v1: App, deps: AppDeps): void {
	v1.openapi(get, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		return c.json(await deps.storage.describe(scope.org.id), 200);
	});

	v1.openapi(put, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		if (body.kind !== "managed") {
			if (!body.bucket || !body.accessKeyId) throw new RequestError(400, "invalid_request", "A bucket name and access key id are required.");
			if (body.kind === "r2" && !body.endpoint) throw new RequestError(400, "invalid_request", "R2 needs its account endpoint, e.g. https://<account>.r2.cloudflarestorage.com");
			if (body.endpoint && !/^https:\/\//.test(body.endpoint) && deps.env.NODE_ENV === "production") throw new RequestError(400, "invalid_request", "The endpoint must use https.");
			const current = await deps.storage.describe(scope.org.id);
			if (!body.secretAccessKey && !body.sealedSecretAccessKey && !current.hasSecret) throw new RequestError(400, "invalid_request", "A secret access key is required.");
		}
		await deps.storage.update(scope.org.id, body, (secret) => putCustomerSecret(deps, "org", scope.org.id, "storage", scope.org.id, secret));
		return c.json(await deps.storage.describe(scope.org.id), 200);
	});

	v1.openapi(test, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		await deps.limiter.hit(`storage-test:${scope.org.id}`, { max: 20, windowMs: 10 * 60_000 });
		return c.json(await deps.storage.test(scope.org.id), 200);
	});
}
