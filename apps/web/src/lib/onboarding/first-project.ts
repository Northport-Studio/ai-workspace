/**
 * The "Where to start" step of onboarding: where a new account goes when the steps are done. A new organization goes
 * through `/setup` (its name and first project, this computer, an agent); "continue" goes where the person was going
 * (an invitation's organization, a link they opened), or the app's start when there was none.
 */
export type FirstProjectStart = "setup" | "continue";

export interface FirstProjectChoice {
	value: FirstProjectStart;
	label: string;
	description: string;
	icon: "folder-plus" | "user-plus" | "laptop";
}

/** Someone who came with a link (an invitation) is going somewhere: that is the first choice for them. */
export const defaultStart = (next: string): FirstProjectStart => (next === "/app" ? "setup" : "continue");

/** Without a link there is nowhere else to go yet (Yard opens in an organization): a new one is the only start. */
export function firstProjectChoices(next: string): FirstProjectChoice[] {
	const setup: FirstProjectChoice = { value: "setup", label: "Start a new organization", description: "Name it and its first project, use this computer, sign in to an agent. Only the name is required.", icon: "folder-plus" };
	if (next === "/app") return [setup];
	// Yard for desktop (or `yard connect`) opened the sign-up: the machine is confirmed first, the organization after.
	if (next.startsWith("/connect")) return [{ value: "continue", label: "Connect this computer", description: "Confirm the machine that opened this page. Setting up your organization comes right after.", icon: "laptop" }, setup];
	return [setup, { value: "continue", label: "Join where I was going", description: "Open the organization or link that brought you here, and start a project there.", icon: "user-plus" }];
}

export const firstProjectHref = (start: FirstProjectStart, next: string): string => (start === "setup" ? "/setup" : next);
