import { createRoute, z } from "@hono/zod-openapi";
import { randomToken, RequestError, sha256Hex } from "@yard/shared";
import { AcceptedInvite, CreatedInvite, CreateInviteBody, Invite, InvitePreview, Ok } from "@yard/shared/contract";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import type { App } from "../app.ts";
import { org, orgInvite, orgMember, user, workspace, workspaceMember } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";
import { toInvite } from "../lib/dto.ts";
import { inviteEmail } from "../lib/emails.ts";
import { errorResponses, jsonBody, jsonRes } from "../lib/openapi.ts";
import { LIMITS } from "../lib/rate-limit.ts";
import { requireOrgAdmin } from "../lib/scope.ts";
import { clientIp, requireAuth } from "../middleware/auth.ts";

const INVITE_TTL_MS = 7 * 24 * 3600_000;
const tags = ["invites"];
const OrgParam = z.object({ org: z.string() });
const TokenParam = z.object({ token: z.string().min(20).max(100) });

const create = createRoute({ method: "post", path: "/orgs/{org}/invites", tags, summary: "Invite by email, or create a shareable link", request: { params: OrgParam, body: jsonBody(CreateInviteBody) }, responses: { 200: jsonRes(CreatedInvite), ...errorResponses } });
const list = createRoute({ method: "get", path: "/orgs/{org}/invites", tags, summary: "Pending invites", request: { params: OrgParam }, responses: { 200: jsonRes(z.object({ invites: z.array(Invite) })), ...errorResponses } });
const resend = createRoute({ method: "post", path: "/orgs/{org}/invites/{id}/resend", tags, summary: "Send an email invite again", request: { params: OrgParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(z.object({ invite: Invite })), ...errorResponses } });
const revoke = createRoute({ method: "delete", path: "/orgs/{org}/invites/{id}", tags, summary: "Revoke an invite", request: { params: OrgParam.extend({ id: z.string() }) }, responses: { 200: jsonRes(Ok), ...errorResponses } });
const preview = createRoute({ method: "get", path: "/invites/{token}", tags, summary: "What an invite link grants (public)", request: { params: TokenParam }, responses: { 200: jsonRes(InvitePreview), ...errorResponses } });
const accept = createRoute({ method: "post", path: "/invites/{token}/accept", tags, summary: "Join the organization", request: { params: TokenParam }, responses: { 200: jsonRes(AcceptedInvite), ...errorResponses } });

export interface NewInvite {
	orgId: string;
	orgName: string;
	createdBy: { id: string; name: string };
	email?: string;
	role: "admin" | "member" | "viewer" | "guest";
	maxUses?: number;
	workspaceId?: string;
	workspaceRole?: "editor" | "viewer";
}

/** Creates an invite, "sends" it when it has an email, and returns the one-time URL. */
export async function createInvite(deps: AppDeps, input: NewInvite) {
	const token = randomToken(32);
	const [row] = await deps.db
		.insert(orgInvite)
		.values({
			orgId: input.orgId,
			email: input.email ?? null,
			role: input.role,
			workspaceId: input.workspaceId ?? null,
			workspaceRole: input.workspaceRole ?? null,
			tokenHash: await sha256Hex(token),
			// An email invite is for one person; a link is reusable unless capped.
			maxUses: input.email ? 1 : (input.maxUses ?? null),
			expiresAt: new Date(Date.now() + INVITE_TTL_MS),
			createdBy: input.createdBy.id,
		})
		.returning();
	const url = `${deps.env.PUBLIC_WEB_URL.replace(/\/+$/, "")}/invite/${token}`;
	if (input.email) {
		// Someone who already has an account can manage their email; a stranger only gets this one message.
		const [account] = await deps.db.select({ id: user.id }).from(user).where(eq(user.email, input.email.toLowerCase()));
		await deps.mailer.send({ to: input.email, kind: "invite", ...inviteEmail(deps, { inviter: input.createdBy.name, orgName: input.orgName, url, hasAccount: !!account }) });
	}
	return { row: row!, url };
}

/** Organizations can limit who joins to addresses at their own domains. */
export function assertDomainAllowed(domains: string[], email: string): void {
	if (!domains.length) return;
	const domain = email.split("@").pop()!.toLowerCase();
	if (!domains.includes(domain)) throw new RequestError(403, "domain_not_allowed", `This organization only accepts addresses at ${domains.map((d) => `@${d}`).join(", ")}.`);
}

export function registerInviteRoutes(v1: App, deps: AppDeps): void {
	const { db, limiter } = deps;

	/** A usable invite for this token, or 404. Expired, revoked and used-up invites look the same as unknown ones. */
	async function findUsable(token: string) {
		const [row] = await db
			.select({ invite: orgInvite, org, inviter: user.name })
			.from(orgInvite)
			.innerJoin(org, eq(org.id, orgInvite.orgId))
			.innerJoin(user, eq(user.id, orgInvite.createdBy))
			.where(and(eq(orgInvite.tokenHash, await sha256Hex(token)), isNull(orgInvite.revokedAt), gt(orgInvite.expiresAt, new Date())));
		if (!row || (row.invite.maxUses != null && row.invite.uses >= row.invite.maxUses)) {
			throw new RequestError(404, "invite_not_found", "This invite is no longer valid.");
		}
		return row;
	}

	v1.openapi(create, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const body = c.req.valid("json");
		await limiter.hit(`invite:${scope.org.id}`, LIMITS.invite);
		if (body.email) assertDomainAllowed(scope.org.allowedEmailDomains, body.email);
		if (body.email) {
			const [already] = await db
				.select({ id: user.id })
				.from(orgMember)
				.innerJoin(user, eq(user.id, orgMember.userId))
				.where(and(eq(orgMember.orgId, scope.org.id), eq(user.email, body.email)));
			if (already) throw new RequestError(409, "already_member", "That person is already a member.");
		}
		// A guest is invited to a project: without one they would see nothing.
		if (body.role === "guest" && !body.workspaceId) throw new RequestError(400, "guest_needs_project", "Choose the project the guest joins.");
		if (body.workspaceId) {
			const [ws] = await db.select({ id: workspace.id }).from(workspace).where(and(eq(workspace.id, body.workspaceId), eq(workspace.orgId, scope.org.id)));
			if (!ws) throw new RequestError(404, "workspace_not_found");
		}
		const { row, url } = await createInvite(deps, {
			orgId: scope.org.id,
			orgName: scope.org.name,
			createdBy: scope.auth.user,
			email: body.email,
			role: body.role,
			maxUses: body.maxUses,
			workspaceId: body.workspaceId,
			workspaceRole: body.workspaceId ? (body.workspaceRole ?? (body.role === "viewer" ? "viewer" : "editor")) : undefined,
		});
		return c.json({ invite: toInvite(row, scope.auth.user.name), url }, 200);
	});

	v1.openapi(resend, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		await limiter.hit(`invite:${scope.org.id}`, LIMITS.invite);
		const [old] = await db.select().from(orgInvite).where(and(eq(orgInvite.id, id), eq(orgInvite.orgId, scope.org.id), isNull(orgInvite.revokedAt)));
		if (!old) throw new RequestError(404, "invite_not_found");
		if (!old.email) throw new RequestError(409, "invite_is_link", "A link invite has no address to send to; copy the link instead.");
		// The token is only stored hashed, so a resend is a fresh invite that replaces the old one.
		const { row } = await createInvite(deps, {
			orgId: scope.org.id,
			orgName: scope.org.name,
			createdBy: scope.auth.user,
			email: old.email,
			role: old.role === "owner" ? "admin" : old.role,
			workspaceId: old.workspaceId ?? undefined,
			workspaceRole: old.workspaceRole === "editor" || old.workspaceRole === "viewer" ? old.workspaceRole : undefined,
		});
		await db.update(orgInvite).set({ revokedAt: new Date() }).where(eq(orgInvite.id, old.id));
		return c.json({ invite: toInvite(row, scope.auth.user.name) }, 200);
	});

	v1.openapi(list, async (c) => {
		const scope = await requireOrgAdmin(c, c.req.valid("param").org);
		const rows = await db
			.select({ invite: orgInvite, inviter: user.name })
			.from(orgInvite)
			.innerJoin(user, eq(user.id, orgInvite.createdBy))
			.where(and(eq(orgInvite.orgId, scope.org.id), isNull(orgInvite.revokedAt), gt(orgInvite.expiresAt, new Date())))
			.orderBy(desc(orgInvite.createdAt));
		const pending = rows.filter((r) => r.invite.maxUses == null || r.invite.uses < r.invite.maxUses);
		return c.json({ invites: pending.map((r) => toInvite(r.invite, r.inviter)) }, 200);
	});

	v1.openapi(revoke, async (c) => {
		const { org: orgRef, id } = c.req.valid("param");
		const scope = await requireOrgAdmin(c, orgRef);
		const [row] = await db
			.update(orgInvite)
			.set({ revokedAt: new Date() })
			.where(and(eq(orgInvite.id, id), eq(orgInvite.orgId, scope.org.id)))
			.returning({ id: orgInvite.id });
		if (!row) throw new RequestError(404, "invite_not_found");
		return c.json({ ok: true as const }, 200);
	});

	v1.openapi(preview, async (c) => {
		await limiter.hit(`invite-preview:ip:${clientIp(c)}`, LIMITS.invitePreviewIp);
		const found = await findUsable(c.req.valid("param").token);
		return c.json(
			{
				orgName: found.org.name,
				orgSlug: found.org.slug,
				role: found.invite.role,
				email: found.invite.email,
				invitedBy: found.inviter,
				workspaceName: null,
			},
			200,
		);
	});

	v1.openapi(accept, async (c) => {
		const auth = requireAuth(c, { allowUnverified: true });
		const found = await findUsable(c.req.valid("param").token);
		if (found.invite.email && found.invite.email !== auth.user.email) {
			throw new RequestError(403, "invite_email_mismatch", `This invite was sent to ${found.invite.email}. Sign in with that address to accept it.`);
		}
		const [existing] = await db.select().from(orgMember).where(and(eq(orgMember.orgId, found.org.id), eq(orgMember.userId, auth.user.id)));
		// A link anyone can open still only lets in addresses at the organization's domains.
		if (!existing) assertDomainAllowed(found.org.allowedEmailDomains, auth.user.email);
		if (!existing) {
			// Claim a use first; the guard makes two concurrent accepts of a single-use invite race safely.
			const [claimed] = await db
				.update(orgInvite)
				.set({ uses: sql`${orgInvite.uses} + 1` })
				.where(and(eq(orgInvite.id, found.invite.id), sql`(${orgInvite.maxUses} is null or ${orgInvite.uses} < ${orgInvite.maxUses})`))
				.returning({ id: orgInvite.id });
			if (!claimed) throw new RequestError(404, "invite_not_found", "This invite is no longer valid.");
			await db.insert(orgMember).values({ orgId: found.org.id, userId: auth.user.id, role: found.invite.role }).onConflictDoNothing();
			// "Start new members in": a member (not a guest) lands in the org's starting project too.
			if (found.org.startMembersIn && found.invite.role !== "guest" && found.invite.workspaceId !== found.org.startMembersIn) {
				await db
					.insert(workspaceMember)
					.values({ workspaceId: found.org.startMembersIn, userId: auth.user.id, role: found.invite.role === "viewer" ? "viewer" : "editor" })
					.onConflictDoNothing()
					.catch(() => undefined);
			}
		}
		// Someone a team invited skips the early-access queue: the organization vouches for them.
		if (!auth.user.approvedAt) await db.update(user).set({ approvedAt: new Date() }).where(and(eq(user.id, auth.user.id), isNull(user.approvedAt)));
		for (const hook of deps.inviteAccepted) await hook({ invite: found.invite, userId: auth.user.id });
		return c.json({ org: { id: found.org.id, slug: found.org.slug, name: found.org.name }, workspaceId: found.invite.workspaceId }, 200);
	});
}
