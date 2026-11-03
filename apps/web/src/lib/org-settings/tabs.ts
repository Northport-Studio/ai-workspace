import { goto } from "$app/navigation";
import { SETTINGS_SECTIONS } from "#lib/format/settings-sections.ts";

/**
 * Organization settings are a dialog over the page on screen. Which section is open is part of the address
 * (`?org-settings=members`), so a link, a reload or the old `/{org}/settings/*` pages (which send the browser here)
 * land on a section. `?settings=` is taken: it is the workspace's own settings dialog.
 */
export const ORG_SETTINGS_PARAM = "org-settings";

/** The section an address asks for; null when it asks for none. An unknown name opens General. */
export function parseOrgSection(value: string | null | undefined): string | null {
	if (value === null || value === undefined) return null;
	return SETTINGS_SECTIONS.find((section) => section.id === value)?.id ?? SETTINGS_SECTIONS[0]!.id;
}

/** The same address with the organization settings dialog on `section`, or closed for null. Everything else in it stays. */
export function orgSettingsUrl(current: URL | string, section: string | null): string {
	const url = new URL(current, "http://local");
	if (section) url.searchParams.set(ORG_SETTINGS_PARAM, section);
	else url.searchParams.delete(ORG_SETTINGS_PARAM);
	return `${url.pathname}${url.search}${url.hash}`;
}

/** Opens the organization settings dialog at a section (or moves it there), over the page on screen. Leaves no step in the history. */
export function openOrgSettings(section: string = SETTINGS_SECTIONS[0]!.id): Promise<void> {
	return goto(orgSettingsUrl(location.href, section), { replace: true, reset: false });
}

export function closeOrgSettings(): Promise<void> {
	if (!new URL(location.href).searchParams.has(ORG_SETTINGS_PARAM)) return Promise.resolve();
	return goto(orgSettingsUrl(location.href, null), { replace: true, reset: false });
}

/**
 * Where an old settings page (`/{org}/settings/billing?checkout=done`, in emails, docs and what GitHub and Stripe
 * come back to) is now: the organization's home with the dialog on that section. What the address carried
 * (`?github=…`, `?checkout=…`) goes along, for the section that reads it.
 */
export function orgSettingsFromPath(org: string, section: string | undefined, search: string): string {
	const params = new URLSearchParams(search);
	params.set(ORG_SETTINGS_PARAM, parseOrgSection(section ?? "")!);
	return `/${org}?${params}`;
}
