import type { EmailCategory } from "#lib/state/email-preferences.svelte.ts";

/** The optional emails, grouped as Account → Email shows them. Codes and invites are always sent. */
export const EMAIL_GROUPS: { title: string; description: string; categories: { id: EmailCategory; label: string; description: string }[] }[] = [
	{
		title: "Security",
		description: "Changes to things that protect your account and your computers.",
		categories: [{ id: "security", label: "Security notices", description: "A computer you manage connects from another machine." }],
	},
	{
		title: "Monitors",
		description: "Outages in workspaces you can see. On unless you turn it off, so an outage reaches you.",
		categories: [{ id: "monitors", label: "Monitor alerts", description: "A flow keeps failing, a cron job is late, failed or stuck, a computer goes offline, and when they recover." }],
	},
	{
		title: "Activity",
		description: "What happens in your workspaces while you are away. Off until you turn it on; each event sends one email.",
		categories: [
			{ id: "comments", label: "Mentions and replies", description: "Someone @-mentions you, or replies in a thread you commented in." },
			{ id: "agent_input", label: "Agent needs my input", description: "An agent you started stops to ask you questions." },
			{ id: "agent_result", label: "Agent finished or failed", description: "An agent you started finishes the spec, or stops with an error." },
			{ id: "conflicts", label: "File conflicts", description: "Two changes to a file you worked on could not be merged." },
		],
	},
];

export const categoryLabel = (id: string): string | null => EMAIL_GROUPS.flatMap((g) => g.categories).find((c) => c.id === id)?.label ?? null;
