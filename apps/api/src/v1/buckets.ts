import { createRoute, z } from "@hono/zod-openapi";
import { isOrgAdmin, notFound, RequestError } from "@yard/shared";
import { CreateStorageBucketBody, Ok, StorageBucket, StorageTestResult, UpdateStorageBucketBody, WorkspaceStorage } from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import type { App } from "../app.ts";
import { storageBucket } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";
import { type BucketRow, bucketSecret } from "../lib/storage.ts";
import { workspacesOn } from "../lib/storage-migration.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";
import { deleteCustomerSecret, hasCustomerSecret, putCustomerSecret } from "../lib/vault.ts";
import { requireInstanceAdmin } from "../middleware/auth.ts";

const tags = ["storage"];
const OrgParam = z.object({ org: z.string() });
const Buckets = z.object({ buckets: z.array(StorageBucket) });
const IdP = z.object({ id: z.string() });
const OrgIdP = OrgParam.extend({ id: z.string() });
const WsP = z.object({ ws: z.string() });
const adminList = createRoute({ method: "get", path: "/admin/storage/buckets", tags, summary: "The host's buckets (instance admins)", responses: { 200: jsonRes(Buckets), ...errorResponses } });
const adminCreate = createRoute({ method: "post", path: "/admin/storage/buckets", tags, summary: "Add a bucket every organization can use (instance admins)", request: { body: jsonBody(CreateStorageBucketBody) }, responses: { 200: jsonRes(StorageBucket), ...errorResponses } });
const adminUpdate = createRoute({ method: "patch", path: "/admin/storage/buckets/{id}", tags, summary: "Rename, make default, stop new workspaces or change keys (instance admins)", request: { params: IdP, body: jsonBody(UpdateStorageBucketBody) }, responses: { 200: jsonRes(StorageBucket), ...errorResponses } });
const adminDelete = createRoute({ method: "delete", path: "/admin/storage/buckets/{id}", tags, summary: "Remove a host bucket no workspace uses (instance admins)", request: { params: IdP }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const adminTest = createRoute({ method: "post", path: "/admin/storage/buckets/{id}/test", tags, summary: "Write, read and delete a probe object (instance admins)", request: { params: IdP }, responses: { 200: jsonRes(StorageTestResult), ...errorResponses } });
const orgList = createRoute({ method: "get", path: "/orgs/{org}/storage/buckets", tags, summary: "Buckets this organization's workspaces can use", request: { params: OrgParam }, responses: { 200: jsonRes(Buckets), ...errorResponses } });
const orgCreate = createRoute({ method: "post", path: "/orgs/{org}/storage/buckets", tags, summary: "Add a bucket of the organization's own (org admins)", request: { params: OrgParam, body: jsonBody(CreateStorageBucketBody) }, responses: { 200: jsonRes(StorageBucket), ...errorResponses } });
const orgUpdate = createRoute({ method: "patch", path: "/orgs/{org}/storage/buckets/{id}", tags, summary: "Change one of the organization's buckets (org admins)", request: { params: OrgIdP, body: jsonBody(UpdateStorageBucketBody) }, responses: { 200: jsonRes(StorageBucket), ...errorResponses } });
const orgDelete = createRoute({ method: "delete", path: "/orgs/{org}/storage/buckets/{id}", tags, summary: "Remove one of the organization's buckets no workspace uses (org admins)", request: { params: OrgIdP }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const orgTest = createRoute({ method: "post", path: "/orgs/{org}/storage/buckets/{id}/test", tags, summary: "Write, read and delete a probe object (org admins)", request: { params: OrgIdP }, responses: { 200: jsonRes(StorageTestResult), ...errorResponses } });
const wsStorage = createRoute({ method: "get", path: "/workspaces/{ws}/storage", tags, summary: "Which bucket this workspace's files are in, and any move under way", request: { params: WsP }, responses: { 200: jsonRes(WorkspaceStorage), ...errorResponses } });
const wsMove = createRoute({ method: "post", path: "/workspaces/{ws}/storage/migrate", tags, summary: "Move this workspace's files to another bucket (org admins)", request: { params: WsP, body: jsonBody(z.object({ bucketId: z.string() })) }, responses: { 200: jsonRes(WorkspaceStorage), ...errorResponses } });

/**
 * The bucket registry: the host's buckets (instance admins) and each
 * organization's own (org admins). A workspace picks one when it is created
 * and stays on it; moving it is explicit (`StorageMigrations`).
 */
export function registerBucketRoutes(v1: App, deps: AppDeps): void {
	const { db, storage, secrets } = deps;

	const toDto = async (row: BucketRow, manage: boolean): Promise<z.infer<typeof StorageBucket>> => {
		const where = bucketSecret(row);
		return {
			id: row.id,
			scope: row.scope,
			name: row.name,
			provider: row.provider,
			isDefault: row.isDefault,
			acceptsNew: row.acceptsNew,
			source: row.source,
			endpoint: manage ? row.endpoint : null,
			region: manage ? row.region : null,
			bucket: manage ? row.bucket : null,
			accessKeyId: manage ? row.accessKeyId : null,
			hasSecret: manage ? (where.scope === "org" ? await hasCustomerSecret(deps, "org", where.owner, where.name) : !!(await secrets.get(where.scope, where.owner, where.name))) : false,
			workspaces: manage ? await workspacesOn(deps, row.id) : null,
		};
	};

	const validate = (body: z.infer<typeof CreateStorageBucketBody>) => {
		if ((body.provider === "r2" || body.provider === "s3c") && !body.endpoint) throw new RequestError(400, "invalid_request", "This provider needs its endpoint, e.g. https://<account>.r2.cloudflarestorage.com");
		if (body.endpoint && !/^https:\/\//.test(body.endpoint) && deps.env.NODE_ENV === "production") throw new RequestError(400, "invalid_request", "The endpoint must use https.");
	};

	/** One default per owner: making a bucket the default unmarks the others. */
	const clearDefault = (scope: "instance" | "org", orgId: string | null) =>
		db.update(storageBucket).set({ isDefault: false }).where(scope === "org" ? and(eq(storageBucket.scope, "org"), eq(storageBucket.orgId, orgId!)) : eq(storageBucket.scope, "instance"));

	/**
	 * Stores a bucket's secret key: an org bucket's sealed to the org vault (decision 22; plain only from a client older
	 * than the vault), an instance bucket's (Yard's own) under the master key.
	 */
	const putKey = async (row: BucketRow, body: { secretAccessKey?: string; sealedSecretAccessKey?: { id: string; sealed: string } }) => {
		const where = bucketSecret(row);
		if (where.scope === "org") {
			if (!(await putCustomerSecret(deps, "org", where.owner, where.name, where.owner, { sealed: body.sealedSecretAccessKey, value: body.secretAccessKey }))) throw new RequestError(400, "invalid_request", "A secret access key is required.");
			return;
		}
		if (!body.secretAccessKey) throw new RequestError(400, "invalid_request", "A secret access key is required.");
		await secrets.put(where.scope, where.owner, where.name, body.secretAccessKey);
	};

	/** Before the buckets change: a workspace made while none took new ones stays with the bucket its files went to since. */
	const pinFirst = (scope: "instance" | "org", orgId: string | null) => deps.storage.pinUnpinned(scope === "org" ? orgId! : undefined);

	const create = async (scope: "instance" | "org", orgId: string | null, body: z.infer<typeof CreateStorageBucketBody>) => {
		validate(body);
		if (!body.secretAccessKey && !body.sealedSecretAccessKey) throw new RequestError(400, "invalid_request", "A secret access key is required.");
		await pinFirst(scope, orgId);
		if (body.isDefault) await clearDefault(scope, orgId);
		const [row] = await db
			.insert(storageBucket)
			.values({ scope, orgId, name: body.name, provider: body.provider, endpoint: body.endpoint || null, region: body.region || null, bucket: body.bucket, accessKeyId: body.accessKeyId, isDefault: body.isDefault, acceptsNew: body.acceptsNew, source: "added" })
			.returning();
		await putKey(row!, body);
		return row!;
	};

	const update = async (row: BucketRow, body: z.infer<typeof UpdateStorageBucketBody>) => {
		await pinFirst(row.scope, row.orgId);
		if (body.isDefault) await clearDefault(row.scope, row.orgId);
		const [next] = await db
			.update(storageBucket)
			.set({ ...(body.name ? { name: body.name } : {}), ...(body.isDefault !== undefined ? { isDefault: body.isDefault } : {}), ...(body.acceptsNew !== undefined ? { acceptsNew: body.acceptsNew } : {}), ...(body.accessKeyId ? { accessKeyId: body.accessKeyId } : {}) })
			.where(eq(storageBucket.id, row.id))
			.returning();
		if (body.secretAccessKey || body.sealedSecretAccessKey) await putKey(row, body);
		return next!;
	};

	const remove = async (row: BucketRow) => {
		await pinFirst(row.scope, row.orgId);
		if ((await workspacesOn(deps, row.id)) > 0) throw new RequestError(409, "bucket_in_use", "Workspaces still keep their files here. Move them to another bucket first.");
		await db.delete(storageBucket).where(eq(storageBucket.id, row.id));
		const where = bucketSecret(row);
		if (where.scope === "org") await deleteCustomerSecret(deps, "org", where.owner, where.name);
		else await secrets.delete(where.scope, where.owner, where.name);
	};

	const hostBucket = async (id: string) => {
		const [row] = await db.select().from(storageBucket).where(and(eq(storageBucket.id, id), eq(storageBucket.scope, "instance")));
		if (!row) throw notFound("not_found");
		return row;
	};
	const orgBucket = async (orgId: string, id: string) => {
		const [row] = await db.select().from(storageBucket).where(and(eq(storageBucket.id, id), eq(storageBucket.scope, "org"), eq(storageBucket.orgId, orgId)));
		if (!row) throw notFound("not_found");
		return row;
	};

	v1.openapi(adminList, async (c) => {
		requireInstanceAdmin(c);
		const rows = await db.select().from(storageBucket).where(eq(storageBucket.scope, "instance"));
		return c.json({ buckets: await Promise.all(rows.map((b) => toDto(b, true))) }, 200);
	});
	v1.openapi(adminCreate, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await create("instance", null, c.req.valid("json"));
		await audit(deps, c, { actorId: auth.user.id, action: "bucket.created", targetKind: "bucket", targetId: row.id, payload: { name: row.name, provider: row.provider } });
		return c.json(await toDto(row, true), 200);
	});
	v1.openapi(adminUpdate, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await update(await hostBucket(c.req.valid("param").id), c.req.valid("json"));
		await audit(deps, c, { actorId: auth.user.id, action: "bucket.updated", targetKind: "bucket", targetId: row.id });
		return c.json(await toDto(row, true), 200);
	});
	v1.openapi(adminDelete, async (c) => {
		const auth = requireInstanceAdmin(c);
		const row = await hostBucket(c.req.valid("param").id);
		await remove(row);
		await audit(deps, c, { actorId: auth.user.id, action: "bucket.removed", targetKind: "bucket", targetId: row.id });
		return c.json({ ok: true as const }, 200);
	});
	v1.openapi(adminTest, async (c) => {
		requireInstanceAdmin(c);
		const row = await hostBucket(c.req.valid("param").id);
		return c.json(await storage.test("instance", await storage.configOf(row)), 200);
	});

	v1.openapi(orgList, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		const rows = await storage.choices(scope.org.id);
		const manage = (b: BucketRow) => b.scope === "org" && isOrgAdmin(scope.role);
		return c.json({ buckets: await Promise.all(rows.map((b) => toDto(b, manage(b)))) }, 200);
	});
	v1.openapi(orgCreate, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const row = await create("org", scope.org.id, c.req.valid("json"));
		return c.json(await toDto(row, true), 200);
	});
	v1.openapi(orgUpdate, async (c) => {
		const params = c.req.valid("param");
		const scope = await requireOrgAdmin(c, params.org);
		const row = await update(await orgBucket(scope.org.id, params.id), c.req.valid("json"));
		return c.json(await toDto(row, true), 200);
	});
	v1.openapi(orgDelete, async (c) => {
		const params = c.req.valid("param");
		const scope = await requireOrgAdmin(c, params.org);
		await remove(await orgBucket(scope.org.id, params.id));
		return c.json({ ok: true as const }, 200);
	});
	v1.openapi(orgTest, async (c) => {
		const params = c.req.valid("param");
		const scope = await requireOrgAdmin(c, params.org);
		await deps.limiter.hit(`storage-test:${scope.org.id}`, { max: 20, windowMs: 10 * 60_000 });
		return c.json(await storage.test(scope.org.id, await storage.configOf(await orgBucket(scope.org.id, params.id))), 200);
	});

	const describe = async (wsRow: Awaited<ReturnType<typeof requireWorkspace>>) => {
		const manage = isOrgAdmin(wsRow.orgRole);
		const rows = await storage.choices(wsRow.org.id);
		const current = rows.find((b) => b.id === wsRow.workspace.storageBucketId) ?? null;
		const move = await deps.storageMoves.current(wsRow.workspace.id);
		return {
			bucket: current ? await toDto(current, manage && current.scope === "org") : null,
			migration: move ? { state: move.state, toBucketId: move.toBucketId, copied: move.copied, total: move.total, error: move.error, startedAt: move.startedAt.toISOString(), finishedAt: move.finishedAt?.toISOString() ?? null } : null,
			choices: manage ? await Promise.all(rows.filter((b) => b.id !== current?.id).map((b) => toDto(b, b.scope === "org"))) : [],
		};
	};

	v1.openapi(wsStorage, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		return c.json(await describe(scope), 200);
	});
	v1.openapi(wsMove, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws, "own");
		if (!isOrgAdmin(scope.orgRole)) throw new RequestError(403, "forbidden", "Only org admins move a workspace's files.");
		await deps.storageMoves.start(scope.workspace, (c.req.valid("json") as { bucketId: string }).bucketId, scope.auth.user.id);
		return c.json(await describe(scope), 200);
	});
}
