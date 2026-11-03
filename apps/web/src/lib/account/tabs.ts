import { goto } from "$app/navigation";
import { ACCOUNT_SECTIONS, type AccountSection } from "#lib/format/settings-sections.ts";

/**
 * Account settings are a dialog over the page on screen. Which tab is open is part of the address
 * (`?account=security`), so a link, a reload or the old `/account/*` pages (which send the browser here) land on a tab.
 */
export const ACCOUNT_PARAM = "account";

/** The tab an address asks for; null when it asks for none. An unknown name opens Profile. */
export function parseAccountTab(value: string | null | undefined): AccountSection | null {
	if (value === null || value === undefined) return null;
	return ACCOUNT_SECTIONS.find((section) => section.id === value)?.id ?? "profile";
}

/** The same address with the account dialog on `tab`, or closed for null. Everything else in it stays. */
export function accountUrl(current: URL | string, tab: AccountSection | null): string {
	const url = new URL(current, "http://local");
	if (tab) url.searchParams.set(ACCOUNT_PARAM, tab);
	else url.searchParams.delete(ACCOUNT_PARAM);
	return `${url.pathname}${url.search}${url.hash}`;
}

/** Opens the account dialog at a tab (or moves it there), over the page on screen. Leaves no step in the history. */
export function openAccount(tab: AccountSection = "profile"): Promise<void> {
	return goto(accountUrl(location.href, tab), { replace: true, reset: false });
}

export function closeAccount(): Promise<void> {
	if (!new URL(location.href).searchParams.has(ACCOUNT_PARAM)) return Promise.resolve();
	return goto(accountUrl(location.href, null), { replace: true, reset: false });
}

/** Where an old account page (`/account/security`, `/account#agents`) is now: its tab, from its path or hash. */
export function accountTabFromPath(pathname: string, hash: string): AccountSection {
	const fromHash = hash.replace(/^#/, "");
	if (fromHash && ACCOUNT_SECTIONS.some((section) => section.id === fromHash)) return fromHash as AccountSection;
	const path = pathname.replace(/\/$/, "") || "/";
	return ACCOUNT_SECTIONS.find((section) => section.path === path)?.id ?? "profile";
}
