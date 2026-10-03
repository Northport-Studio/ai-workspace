import { RequestError } from "@yard/shared";
import type { Env } from "../env.ts";

/**
 * A git remote people may push a workspace's history to. People paste
 * `github.com/acme/history`, which means https. Credentials in the URL are
 * refused: they would be stored in plain text and shown to everyone who can
 * open the settings.
 */
export function normaliseHistoryRemote(value: string | null, env: Pick<Env, "NODE_ENV">): string | null {
	if (value === null || value.trim() === "") return null;
	const raw = /^[a-z][a-z0-9+.-]*:\/\//i.test(value.trim()) ? value.trim() : `https://${value.trim()}`;
	let url: URL | null = null;
	try {
		url = new URL(raw);
	} catch {
		url = null;
	}
	const allowed = url && (url.protocol === "https:" || (url.protocol === "file:" && env.NODE_ENV === "test")) && !url.username && !url.password;
	if (!allowed) throw new RequestError(400, "invalid_remote", "Enter an https:// git URL without credentials in it.");
	return url!.toString();
}
