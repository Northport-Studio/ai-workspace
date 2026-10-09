/** A runner's settings dialog opens over the page on screen when the address names it: `?runner=<id>`. */
export const RUNNER_PARAM = "runner";

/** The same address with the settings of runner `id` open, or closed for null. Everything else in it stays. */
export function runnerSettingsUrl(current: URL | string, id: string | null): string {
	const url = new URL(current, "http://local");
	if (id) url.searchParams.set(RUNNER_PARAM, id);
	else url.searchParams.delete(RUNNER_PARAM);
	return `${url.pathname}${url.search}${url.hash}`;
}
