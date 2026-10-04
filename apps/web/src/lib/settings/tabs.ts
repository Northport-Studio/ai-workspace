import { goto } from "$app/navigation";

/**
 * The tabs of the workspace settings dialog. Which one is open is part of the address (`?settings=resources`),
 * so a link, a reload or another part of the app (`openSettings("projects")`) lands on a tab.
 */
export const SETTINGS_TABS = [
	{ value: "general", label: "General" },
	{ value: "runner", label: "Runner" },
	{ value: "resources", label: "Resources" },
	{ value: "processes", label: "Processes" },
	{ value: "projects", label: "Projects" },
	{ value: "access", label: "Access" },
	{ value: "apps", label: "Apps" },
] as const;

export type SettingsTab = (typeof SETTINGS_TABS)[number]["value"];

export const SETTINGS_PARAM = "settings";

/** The tab an address asks for; null when it asks for none. An unknown name opens General. */
export function parseSettingsTab(value: string | null | undefined): SettingsTab | null {
	if (value === null || value === undefined) return null;
	return SETTINGS_TABS.find((tab) => tab.value === value)?.value ?? "general";
}

/** The same address with the settings dialog on `tab`, or closed for null. Everything else in it stays. */
export function settingsUrl(current: URL | string, tab: SettingsTab | null): string {
	const url = new URL(current, "http://local");
	if (tab) url.searchParams.set(SETTINGS_PARAM, tab);
	else url.searchParams.delete(SETTINGS_PARAM);
	return `${url.pathname}${url.search}${url.hash}`;
}

/** Opens the settings dialog of the workspace on screen at a tab (or moves it there). Leaves no step in the browser's history. */
export function openSettings(tab: SettingsTab = "general"): Promise<void> {
	return goto(settingsUrl(location.href, tab), { replace: true, reset: false });
}

export function closeSettings(): Promise<void> {
	if (!new URL(location.href).searchParams.has(SETTINGS_PARAM)) return Promise.resolve();
	return goto(settingsUrl(location.href, null), { replace: true, reset: false });
}
