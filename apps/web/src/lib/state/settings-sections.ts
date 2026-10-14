/** Org settings sub-navigation. Later phases append their sections here. */
export interface SettingsSection {
	/** Path segment under `/{org}/settings/`. */
	id: string;
	label: string;
	/** Shown to admins only (the page itself still explains itself to anyone who opens its address). */
	admin?: boolean;
}

export const SETTINGS_SECTIONS: SettingsSection[] = [
	{ id: "general", label: "General" },
	{ id: "members", label: "Members" },
	{ id: "billing", label: "Billing" },
	{ id: "repositories", label: "Repositories" },
	{ id: "models", label: "Models" },
	{ id: "integrations", label: "Integrations" },
	{ id: "storage", label: "Storage & git" },
	{ id: "vault", label: "Vault" },
	{ id: "usage", label: "Usage", admin: true },
	{ id: "api-keys", label: "API keys", admin: true },
];

/** Account sub-navigation, under `/account`. Profile is `/account` itself. */
export const ACCOUNT_SECTIONS = [
	{ id: "profile", label: "Profile", path: "/account" },
	{ id: "license", label: "License", path: "/account/license" },
	{ id: "appearance", label: "Appearance", path: "/account/appearance" },
	{ id: "context", label: "Agent context", path: "/account/context" },
	{ id: "security", label: "Security", path: "/account/security" },
	{ id: "email", label: "Email", path: "/account/email" },
	{ id: "agents", label: "Agents", path: "/account/agents" },
	{ id: "github", label: "GitHub", path: "/account/github" },
	{ id: "integrations", label: "Integrations", path: "/account/integrations" },
	{ id: "api-keys", label: "API keys", path: "/account/api-keys" },
] as const;

export type AccountSection = (typeof ACCOUNT_SECTIONS)[number]["id"];

/** `/account#agents` and `/account#github` (links from before the sections had pages of their own) go to the section's page. */
export function accountSectionFromHash(hash: string): (typeof ACCOUNT_SECTIONS)[number] | null {
	const id = hash.replace(/^#/, "");
	if (!id || id === "profile") return null;
	return ACCOUNT_SECTIONS.find((section) => section.id === id) ?? null;
}
