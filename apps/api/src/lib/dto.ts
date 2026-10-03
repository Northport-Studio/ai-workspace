import type { OrgRole } from "@yard/shared";
import type { Invite, Member, Org, User } from "@yard/shared/contract";
import type { UserRow } from "../auth/session.ts";
import type { orgInvite } from "../db/schema/index.ts";
import type { OrgRow } from "./scope.ts";

/** `twoFactor` counts come from other tables; callers that show them (the account page) pass them in. */
export const toUser = (row: UserRow, factors: { passkeys: number; recoveryCodesLeft: number } = { passkeys: 0, recoveryCodesLeft: 0 }): User => ({
	id: row.id,
	email: row.email,
	name: row.name,
	emailVerified: !!row.emailVerifiedAt,
	isAdmin: row.isAdmin,
	twoFactor: { totp: row.totpEnabled, ...factors },
	createdAt: row.createdAt.toISOString(),
});

export const toOrg = (row: OrgRow, role: OrgRole, memberCount: number): Org => ({
	id: row.id,
	slug: row.slug,
	name: row.name,
	plan: row.plan,
	retentionDays: row.retentionDays,
	defaultAgent: row.defaultAgent,
	defaultModel: row.defaultModel,
	defaultEffort: row.defaultEffort,
	allowedEmailDomains: row.allowedEmailDomains,
	role,
	memberCount,
	createdAt: row.createdAt.toISOString(),
});

export const toMember = (row: { userId: string; name: string; email: string; role: OrgRole; createdAt: Date }): Member => ({
	userId: row.userId,
	name: row.name,
	email: row.email,
	role: row.role,
	joinedAt: row.createdAt.toISOString(),
});

export const toInvite = (row: typeof orgInvite.$inferSelect, invitedBy: string): Invite => ({
	id: row.id,
	email: row.email,
	role: row.role,
	workspaceId: row.workspaceId,
	workspaceRole: row.workspaceRole,
	maxUses: row.maxUses,
	uses: row.uses,
	expiresAt: row.expiresAt.toISOString(),
	createdAt: row.createdAt.toISOString(),
	invitedBy,
});
