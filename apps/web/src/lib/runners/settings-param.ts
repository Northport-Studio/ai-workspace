/**
 * A runner's settings dialog opens over the page on screen when the address names it: `?runner=<id>`, and the tab
 * on screen with `?runner-tab=<tab>` (General when it is missing or unknown).
 */
export const RUNNER_PARAM = "runner";
export const RUNNER_TAB_PARAM = "runner-tab";

export const RUNNER_TABS = [
	{ id: "general", label: "General" },
	{ id: "agents", label: "Agents and load" },
	{ id: "queue", label: "Queue" },
	{ id: "hosting", label: "Hosting" },
	{ id: "network", label: "Network" },
	{ id: "security", label: "Machine and token" },
	/** Instance admins only, on an org or personal runner: submit it to become official. */
	{ id: "official", label: "Make official" },
] as const;
export type RunnerTab = (typeof RUNNER_TABS)[number]["id"];

/** The tab an address asks for: an unknown or missing one is General. */
export function parseRunnerTab(value: string | null | undefined): RunnerTab {
	return RUNNER_TABS.find((tab) => tab.id === value)?.id ?? "general";
}

/**
 * The same address with the settings of runner `id` open (on `tab`, when one is given), or closed for null, which
 * drops the tab too. Everything else in it stays.
 */
export function runnerSettingsUrl(current: URL | string, id: string | null, tab?: RunnerTab): string {
	const url = new URL(current, "http://local");
	if (id) {
		url.searchParams.set(RUNNER_PARAM, id);
		if (tab) url.searchParams.set(RUNNER_TAB_PARAM, tab);
	} else {
		url.searchParams.delete(RUNNER_PARAM);
		url.searchParams.delete(RUNNER_TAB_PARAM);
	}
	return `${url.pathname}${url.search}${url.hash}`;
}
