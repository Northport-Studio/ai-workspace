import { createRoute, z } from "@hono/zod-openapi";
import { isOrgAdmin } from "@yard/shared";
import { MyVaults, OrgVault, ResetVaultBody, SetUpVaultBody, WorkspaceVault } from "@yard/shared/contract";
import { requireAuth } from "../middleware/auth.ts";
import type { App } from "../app.ts";
import type { AppDeps } from "../deps.ts";
import { audit } from "../lib/admin.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { requireOrgAdmin, requireOrgMember } from "../lib/scope.ts";
import { requireWorkspace } from "../lib/workspace-scope.ts";

const tags = ["vault"];
const OrgParam = z.object({ org: z.string() });
const GrantParam = OrgParam.extend({ runner: z.string() });

const get = createRoute({ method: "get", path: "/orgs/{org}/vault", tags, summary: "The org vault: the public key secrets are sealed to, its fingerprint, the runners that hold it and those waiting for approval", request: { params: OrgParam }, responses: { 200: jsonRes(OrgVault), ...errorResponses } });
const setUp = createRoute({ method: "post", path: "/orgs/{org}/vault", tags, summary: "Set up the org vault on one of its online runners (org admins)", request: { params: OrgParam, body: jsonBody(SetUpVaultBody) }, responses: { 200: jsonRes(OrgVault), ...errorResponses } });
const approve = createRoute({ method: "post", path: "/orgs/{org}/vault/grants/{runner}", tags, summary: "Give a runner access to the org vault (org admins); a runner that holds it wraps the key for it", request: { params: GrantParam }, responses: { 200: jsonRes(OrgVault), ...errorResponses } });
const revoke = createRoute({ method: "delete", path: "/orgs/{org}/vault/grants/{runner}", tags, summary: "Take a runner's vault access away (org admins); rotate the vault afterwards, as it may still know the key", request: { params: GrantParam }, responses: { 200: jsonRes(OrgVault), ...errorResponses } });

const rotate = createRoute({ method: "post", path: "/orgs/{org}/vault/rotate", tags, summary: "Rotate the org vault (org admins): a runner holding it makes a new key and seals every secret again; a runner that once held the old key opens nothing sealed after", request: { params: OrgParam }, responses: { 200: jsonRes(OrgVault), ...errorResponses } });

const reset = createRoute({
	method: "post",
	path: "/orgs/{org}/vault/reset",
	tags,
	summary:
		"Reset the org vault (org admins) when no online runner can share its key: an online runner makes a new vault, the runners approved for the old one get its key, and the secrets sealed to the old one are deleted, to be entered again. Refused (409 vault_reachable) while a runner that opens the key is online",
	request: { params: OrgParam, body: jsonBody(ResetVaultBody) },
	responses: { 200: jsonRes(OrgVault), ...errorResponses },
});

const forWorkspace = createRoute({ method: "get", path: "/workspaces/{ws}/vault", tags, summary: "The public key this workspace's secrets are sealed to (its organization's vault)", request: { params: z.object({ ws: z.string() }) }, responses: { 200: jsonRes(WorkspaceVault), ...errorResponses } });

const mine = createRoute({ method: "get", path: "/me/vaults", tags, summary: "The vaults of the caller's organizations: a secret of their own (an agent API key) is sealed for each", responses: { 200: jsonRes(MyVaults), ...errorResponses } });

export function registerVaultRoutes(v1: App, deps: AppDeps): void {
	v1.openapi(mine, async (c) => {
		const auth = requireAuth(c);
		const targets = await deps.vaults.userTargets(auth.user.id);
		const orgs = targets.length ? await deps.vaults.orgsOf(targets.map((t) => t.vaultId)) : new Map<string, string>();
		return c.json({ userId: auth.user.id, vaults: targets.map((t) => ({ id: t.vaultId, orgId: orgs.get(t.vaultId) ?? "", publicKey: t.publicKey })) }, 200);
	});

	const view = async (orgId: string, canManage: boolean) => {
		const s = await deps.vaults.status(orgId);
		return {
			orgId,
			vault: s.vault ? { id: s.vault.id, publicKey: s.vault.publicKey, fingerprint: s.vault.fingerprint, createdAt: s.vault.createdAt.toISOString() } : null,
			holders: s.holders.map((h) => ({ ...h, createdAt: h.createdAt.toISOString() })),
			// Members seal with the key; only admins decide about runners, so only they see who waits.
			pending: canManage ? s.pending : [],
			canManage,
			legacySecrets: await deps.vaultMigration.waitingCount(orgId),
			reachable: s.reachable,
			sealedSecrets: s.vault ? await deps.sealed.countOf(s.vault.id) : 0,
		};
	};

	v1.openapi(get, async (c) => {
		const scope = await requireOrgMember(c, c.req.valid("param").org);
		return c.json(await view(scope.org.id, isOrgAdmin(scope.role)), 200);
	});

	v1.openapi(forWorkspace, async (c) => {
		const scope = await requireWorkspace(c, c.req.valid("param").ws);
		const vault = await deps.vaults.forOrg(scope.org.id);
		return c.json({ orgId: scope.org.id, vault: vault ? { id: vault.id, publicKey: vault.publicKey, fingerprint: vault.fingerprint, createdAt: vault.createdAt.toISOString() } : null }, 200);
	});

	v1.openapi(setUp, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const vault = await deps.vaults.setUp(scope.org.id, c.req.valid("json").runnerId);
		await audit(deps, c, { actorId: scope.auth.user.id, action: "vault.setup", targetKind: "vault", targetId: vault.id, payload: { orgId: scope.org.id } });
		return c.json(await view(scope.org.id, true), 200);
	});

	v1.openapi(approve, async (c) => {
		const { org, runner } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, org);
		await deps.vaults.approve(scope.org.id, runner, scope.auth.user.id);
		await audit(deps, c, { actorId: scope.auth.user.id, action: "vault.grant", targetKind: "runner", targetId: runner, payload: { orgId: scope.org.id } });
		return c.json(await view(scope.org.id, true), 200);
	});

	v1.openapi(rotate, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const vault = await deps.vaults.rotate(scope.org.id);
		await audit(deps, c, { actorId: scope.auth.user.id, action: "vault.rotate", targetKind: "vault", targetId: vault.id, payload: { orgId: scope.org.id } });
		return c.json(await view(scope.org.id, true), 200);
	});

	v1.openapi(reset, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const { vault, dropped } = await deps.vaults.reset(scope.org.id, c.req.valid("json").runnerId);
		await audit(deps, c, { actorId: scope.auth.user.id, action: "vault.reset", targetKind: "vault", targetId: vault.id, payload: { orgId: scope.org.id, dropped } });
		return c.json(await view(scope.org.id, true), 200);
	});

	v1.openapi(revoke, async (c) => {
		const { org, runner } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, org);
		// Idempotent: a runner without a grant is simply left without one.
		if (await deps.vaults.revoke(scope.org.id, runner)) await audit(deps, c, { actorId: scope.auth.user.id, action: "vault.revoke", targetKind: "runner", targetId: runner, payload: { orgId: scope.org.id } });
		return c.json(await view(scope.org.id, true), 200);
	});
}
