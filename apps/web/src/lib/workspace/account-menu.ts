export interface AccountMenuItem {
	id: string;
	label: string;
	href?: string;
	divider?: boolean;
}

/**
 * What the account menu at the top right of a workspace offers, in order: the workspace's settings, the organization's
 * (admins only) and the person's own; then the organization's runners (which also host apps); then signing out. Items without
 * an `href` (`settings`, `signout`) are acted on by the frame.
 */
export function accountMenuItems({ orgSlug, orgAdmin }: { orgSlug: string; orgAdmin: boolean }): AccountMenuItem[] {
	return [
		{ id: "settings", label: "Workspace settings" },
		...(orgAdmin ? [{ id: "org-settings", label: "Organization settings", href: `/${orgSlug}/settings` }] : []),
		{ id: "account", label: "Account settings", href: "/account" },
		{ id: "runners", label: "Computers", href: `/${orgSlug}/runners`, divider: true },
		{ id: "signout", label: "Sign out", divider: true },
	];
}
