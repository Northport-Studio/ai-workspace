import type { OrgRole } from "@horus/shared";
import type { Invite, Member, Org, User } from "@horus/shared/contract";
import type { UserRow } from "../auth/session.ts";
import type { orgInvite } from "../db/schema/index.ts";
import type { OrgRow } from "./scope.ts";

export const toUser = (row: UserRow): User => ({
	id: row.id,
	email: row.email,
	name: row.name,
	emailVerified: !!row.emailVerifiedAt,
	isAdmin: row.isAdmin,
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
	historyRemote: row.historyRemote,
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
