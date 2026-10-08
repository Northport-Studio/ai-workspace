import { RequestError } from "@yard/shared";
import { eq } from "drizzle-orm";
import type { UserRow } from "../auth/session.ts";
import { setting } from "../db/schema/index.ts";
import type { AppDeps } from "../deps.ts";

/** The `setting` key that turns early access on or off for the instance. */
export const REQUIRES_APPROVAL_KEY = "signup.requiresApproval";

/** Whether a new account waits for an admin: the instance setting, else `SIGNUP_REQUIRES_APPROVAL`. */
export async function signupRequiresApproval(deps: Pick<AppDeps, "db" | "env">): Promise<boolean> {
	const [row] = await deps.db.select({ value: setting.value }).from(setting).where(eq(setting.key, REQUIRES_APPROVAL_KEY));
	return typeof row?.value === "boolean" ? row.value : deps.env.SIGNUP_REQUIRES_APPROVAL;
}

export async function setSignupRequiresApproval(deps: Pick<AppDeps, "db">, on: boolean): Promise<void> {
	await deps.db
		.insert(setting)
		.values({ key: REQUIRES_APPROVAL_KEY, value: on })
		.onConflictDoUpdate({ target: setting.key, set: { value: on, updatedAt: new Date() } });
}

/** `approvedAt` for an account created now: null (waiting) while early access is on. */
export async function approvalForNewAccount(deps: Pick<AppDeps, "db" | "env">): Promise<Date | null> {
	return (await signupRequiresApproval(deps)) ? null : new Date();
}

/** Instance owners and admins are always in, whatever `approvedAt` says. */
export const isPendingApproval = (row: Pick<UserRow, "approvedAt" | "isAdmin" | "isOwner">): boolean => !row.approvedAt && !row.isAdmin && !row.isOwner;

export const pendingApproval = () => new RequestError(403, "pending_approval", "Your account is waiting for early access: an administrator of this instance has to let you in first.");
