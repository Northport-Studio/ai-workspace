import type { OrgRole } from "@yard/shared";
import type { Invite, Member, Org, PrimaryFactor, User } from "@yard/shared/contract";
import type { UserRow } from "../auth/session.ts";
import type { orgInvite } from "../db/schema/index.ts";
import type { OrgRow } from "./scope.ts";
import { isPendingApproval } from "./early-access.ts";

/** The stored default when it is still set up, else the first method that is (app, passkey, email). */
export function preferredFactor(available: PrimaryFactor[], stored: PrimaryFactor | null): PrimaryFactor | null {
	return stored && available.includes(stored) ? stored : (available[0] ?? null);
}

/** `twoFactor` counts come from other tables; callers that show them (the account page) pass them in. */
export const toUser = (row: UserRow, factors: { passkeys: number; recoveryCodesLeft: number } = { passkeys: 0, recoveryCodesLeft: 0 }): User => {
	const email = row.emailTwoFactor && !!row.emailVerifiedAt;
	const available: PrimaryFactor[] = [];
	if (row.totpEnabled) available.push("totp");
	if (factors.passkeys > 0) available.push("passkey");
	// Email is a backup: it is only a way in once there is a second step at all.
	if (email && available.length) available.push("email");
	return {
		id: row.id,
		email: row.email,
		name: row.name,
		emailVerified: !!row.emailVerifiedAt,
		isAdmin: row.isAdmin,
		pendingApproval: isPendingApproval(row),
		onboarded: !!row.onboardedAt,
		twoFactor: { totp: row.totpEnabled, email, ...factors, preferred: preferredFactor(available, row.twoFactorPreferred) },
		createdAt: row.createdAt.toISOString(),
	};
};

export const toOrg = (row: OrgRow, role: OrgRole, memberCount: number): Org => ({
	id: row.id,
	slug: row.slug,
	name: row.name,

	retentionDays: row.retentionDays,
	defaultAgent: row.defaultAgent,
	defaultModel: row.defaultModel,
	defaultEffort: row.defaultEffort,
	allowedEmailDomains: row.allowedEmailDomains,
	agentFeedback: row.agentFeedback,
	publicReadableNames: row.publicReadableNames,
	allowPublicDocLinks: row.allowPublicDocLinks,
	description: row.description,
	timeZone: row.timeZone,
	startMembersIn: row.startMembersIn,
	runDefault: row.runDefault,
	wakeOfflineBoxes: row.wakeOfflineBoxes,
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
