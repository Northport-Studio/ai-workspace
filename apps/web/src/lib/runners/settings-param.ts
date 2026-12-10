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

/**
 * The Runners page opens on a runner's vault approval card (scrolled to, highlighted) when the address names it:
 * `/<org>/runners?approve=<id>`. The chat links there when a turn failed because the runner has no vault access.
 */
export const APPROVE_PARAM = "approve";

/** Where an org admin approves runner `id`'s vault access; absolute when `origin` is given (a link to send an admin). */
export function runnerApproveUrl(org: string, id: string, origin?: string): string {
	const path = `/${encodeURIComponent(org)}/runners?${APPROVE_PARAM}=${encodeURIComponent(id)}`;
	return origin ? new URL(path, origin).href : path;
}

/** How a chat offers the fix for a runner without vault access: admins follow `href`, anyone else copies `link` for one. */
export interface VaultFix {
	admin: boolean;
	/** The approval address on this site (`/<org>/runners?approve=<id>`). */
	href: string;
	/** The same, absolute, to send to an admin. */
	link: string;
}

/** Where a chat's turn ran, as the chat knows it: its org, the workspace's runner now, and who reads it. */
export interface FixPlace {
	org: string | null;
	runner: { id: string; kind: string } | null;
	admin: boolean;
	origin: string;
}

const isOfficial = (kind: string | undefined) => kind === "official" || kind === "official-pro";

/**
 * The fix a turn refused with `vault_missing` offers, for the runner it names (else the workspace's): null on an
 * official runner, which no one approves (it is granted on the spot).
 */
export function vaultFixFor(place: FixPlace, runnerId?: string | null): VaultFix | null {
	const id = runnerId ?? place.runner?.id;
	if (!id || !place.org || (id === place.runner?.id && isOfficial(place.runner.kind))) return null;
	return { admin: place.admin, href: runnerApproveUrl(place.org, id), link: runnerApproveUrl(place.org, id, place.origin) };
}

/** A turn refused with `runner_outdated`: the runner's settings, for someone who may update it (not on official runners). */
export function updateHrefFor(place: FixPlace, runnerId?: string | null): string | null {
	const id = runnerId ?? place.runner?.id;
	if (!id || !place.org || (id === place.runner?.id && isOfficial(place.runner.kind))) return null;
	if (place.runner?.kind === "org" && !place.admin) return null;
	return runnerSettingsUrl(`/${place.org}/runners`, id);
}

/** The Runners panel: open over any page of the organization, workspaces included (`?runners`). */
export const RUNNERS_PARAM = "runners";
/** The Connect a machine dialog (`?connect`, or `?connect=<workspace id>` to allow the new runner there). */
export const CONNECT_PARAM = "connect";

/** The same address with the Runners panel open or closed; everything else in it stays. */
export function runnersPanelUrl(current: URL | string, open: boolean): string {
	const url = new URL(current, "http://local");
	if (open) url.searchParams.set(RUNNERS_PARAM, "");
	else url.searchParams.delete(RUNNERS_PARAM);
	return `${url.pathname}${url.search.replace(`${RUNNERS_PARAM}=&`, `${RUNNERS_PARAM}&`).replace(new RegExp(`${RUNNERS_PARAM}=$`), RUNNERS_PARAM)}${url.hash}`;
}

/** The same address with the Connect a machine dialog open (for `workspaceId`, when given) or closed. */
export function connectUrl(current: URL | string, open: boolean, workspaceId?: string | null): string {
	const url = new URL(current, "http://local");
	if (open) url.searchParams.set(CONNECT_PARAM, workspaceId ?? "");
	else url.searchParams.delete(CONNECT_PARAM);
	return `${url.pathname}${url.search.replace(new RegExp(`${CONNECT_PARAM}=(&|$)`), `${CONNECT_PARAM}$1`)}${url.hash}`;
}

/** The confirmation page a code opens (`yard server connect` prints the same address); `workspace` pre-checks that workspace. */
export function connectPageUrl(code: string, workspaceId?: string | null): string {
	const params = new URLSearchParams({ code });
	if (workspaceId) params.set("workspace", workspaceId);
	return `/connect?${params}`;
}
