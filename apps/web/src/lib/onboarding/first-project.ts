/**
 * The "First project" step of onboarding: where a new account goes when the steps are done. A new organization goes
 * through the setup wizard (computer, GitHub, agent login, tools, mods, invite, first project); "continue" goes where
 * the person was going (an invitation's organization, a link they opened), or the app's start when there was none.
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

export function firstProjectChoices(next: string): FirstProjectChoice[] {
	const invited = next !== "/app";
	return [
		{ value: "setup", label: "Start a new organization", description: "Connect a computer, sign in to an AI and give an agent its first project. Each step can be skipped.", icon: "folder-plus" },
		invited
			? { value: "continue", label: "Join where I was going", description: "Open the organization or link that brought you here, and start a project there.", icon: "user-plus" }
			: { value: "continue", label: "Look around first", description: "Open Yard as it is. Set up an organization any time from the organization menu.", icon: "laptop" },
	];
}

export const firstProjectHref = (start: FirstProjectStart, next: string): string => (start === "setup" ? "/setup" : next);
