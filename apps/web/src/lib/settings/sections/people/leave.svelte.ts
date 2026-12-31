/**
 * Leaving an organization (People → your own row → Leave…, and General → Leave organization): `DELETE
 * /v1/orgs/{org}/members/{your id}`. An organization needs an owner, so its last owner cannot leave and is told why
 * (the API answers 409 `last_owner` too).
 */
import { goto } from "$app/navigation";
import { LAST_ORG_KEY } from "#lib/format/nav.ts";
import { auth } from "#lib/state/auth.svelte.ts";
import type { OrgState } from "#lib/state/orgs.svelte.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";

export const LAST_OWNER_REASON = "You are its only owner. Transfer ownership before leaving.";

/** Why the signed-in person cannot leave, or null when they can. */
export function leaveBlocked(me: string | undefined, members: { userId: string; role: string }[]): string | null {
	if (!me) return "Sign in again to leave";
	const mine = members.find((m) => m.userId === me);
	if (mine?.role !== "owner") return null;
	return members.filter((m) => m.role === "owner").length <= 1 ? LAST_OWNER_REASON : null;
}

/** What the confirm says: what they lose, and how they come back. */
export function leaveBody(orgName: string, role: string | undefined): string {
	return `You lose access to every project in ${orgName}${role === "guest" ? " you were given" : ""}. Your chats and work stay with the organization. To come back, someone has to invite you again.`;
}

/** Leaves, then goes to another organization (or the start). Resolves to the error, or null once gone. */
export async function leaveOrg(orgState: OrgState): Promise<string | null> {
	const org = orgState.org;
	const me = auth.user?.id;
	if (!org || !me) return "Not signed in";
	if (!(await orgState.removeMember(me))) return orgState.error ?? "Could not leave the organization";
	localStorage.removeItem(LAST_ORG_KEY);
	await auth.refresh();
	toasts.show(`You left ${org.name}`);
	await goto("/app");
	return null;
}

/** The leave confirm's state, for a section's system. */
export class LeaveFlow {
	open = $state(false);
	busy = $state(false);
	error = $state<string | null>(null);

	constructor(private readonly orgState: () => OrgState) {}

	ask = () => {
		this.error = null;
		this.open = true;
	};
	cancel = () => {
		if (!this.busy) this.open = false;
	};
	confirm = async () => {
		if (this.busy) return;
		this.busy = true;
		const error = await leaveOrg(this.orgState());
		this.busy = false;
		if (error) this.error = error;
		else this.open = false;
	};
}
