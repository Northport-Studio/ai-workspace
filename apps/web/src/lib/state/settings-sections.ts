/** Org settings sub-navigation. Later phases append their sections here. */
export interface SettingsSection {
	/** Path segment under `/{org}/settings/`. */
	id: string;
	label: string;
}

export const SETTINGS_SECTIONS: SettingsSection[] = [
	{ id: "general", label: "General" },
	{ id: "members", label: "Members" },
	{ id: "repositories", label: "Repositories" },
	{ id: "models", label: "Models" },
	{ id: "storage", label: "Storage & git" },
];
