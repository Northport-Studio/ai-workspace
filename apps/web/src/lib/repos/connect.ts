import { goto } from "$app/navigation";

/**
 * The "Connect a repository" dialog of a workspace. Whether it is open is part of the address (`?connect-repos=1`),
 * so GitHub's redirect after installing the App or connecting an account lands back in it.
 */
export const CONNECT_REPOS_PARAM = "connect-repos";

/** The same address with the dialog open or closed. A `?github=` result GitHub came back with is dropped either way. */
export function connectReposUrl(current: URL | string, open: boolean): string {
	const url = new URL(current, "http://local");
	if (open) url.searchParams.set(CONNECT_REPOS_PARAM, "1");
	else url.searchParams.delete(CONNECT_REPOS_PARAM);
	url.searchParams.delete("github");
	return `${url.pathname}${url.search}${url.hash}`;
}

/** Path GitHub should send the browser back to: this page, with the dialog open. */
export function connectReposReturn(): string {
	return connectReposUrl(location.href, true);
}

/** Opens the dialog over the page on screen. Leaves no step in the browser's history. */
export function openConnectRepos(): Promise<void> {
	return goto(connectReposUrl(location.href, true), { replace: true, reset: false });
}

export function closeConnectRepos(): Promise<void> {
	if (!new URL(location.href).searchParams.has(CONNECT_REPOS_PARAM)) return Promise.resolve();
	return goto(connectReposUrl(location.href, false), { replace: true, reset: false });
}
