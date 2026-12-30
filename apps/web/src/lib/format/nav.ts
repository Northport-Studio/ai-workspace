import type { OrgRole } from "@yard/shared";

/** Where the app remembers the organization that was open last. */
export const LAST_ORG_KEY = "yard:last-org";

/**
 * A `?next=` value that is safe to navigate to: a same-origin path that
 * starts with exactly one `/`. Anything else (absolute URLs, `//host`,
 * `/\host`) is dropped.
 */
export function safeNext(value: string | null | undefined): string | null {
	if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
	return value;
}

/** `path?next=<encoded>` when there is a destination to carry, else `path`. */
export function withNext(path: string, next: string | null | undefined): string {
	const safe = safeNext(next);
	return safe ? `${path}?next=${encodeURIComponent(safe)}` : path;
}

/** `url` with `email=<encoded>` added, so a sign-in or signup form can prefill it; `url` as it is without one. */
export function withEmail(url: string, email: string | null | undefined): string {
	if (!email) return url;
	return `${url}${url.includes("?") ? "&" : "?"}email=${encodeURIComponent(email)}`;
}

/** Message for a failed request; a network failure gets plain words instead of the browser's. */
export function errorText(err: unknown): string {
	const e = err as { status?: number; message?: string };
	if (e?.status === 0) return "Cannot reach the server. Check your connection and try again.";
	return e?.message || "Something went wrong.";
}

export const ROLE_LABEL: Record<OrgRole, string> = { owner: "Owner", admin: "Admin", member: "Member", viewer: "Viewer", guest: "Guest" };

/** Copies text to the clipboard; false when the browser refuses (no permission, insecure context). */
export async function copyText(text: string): Promise<boolean> {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		return false;
	}
}
