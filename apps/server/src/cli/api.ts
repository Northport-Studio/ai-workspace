/** The `yard` CLI's view of the API: which instance, the key, and a typed client that turns refusals into sentences. */
import { createApiClient, type ApiClient, ApiRequestError, unwrap } from "@yard/shared/client";
import { hostExec } from "../exec.ts";
import { loadConfig, readKey } from "./credentials.ts";
import { arg, DEFAULT_API_URL, serverFor } from "./util.ts";

export { unwrap };

export interface Session {
	apiUrl: string;
	key: string;
	client: ApiClient;
	/** `fetch` against the API with the key, for routes outside the typed client (raw file bytes). */
	raw: (path: string, init?: RequestInit) => Promise<Response>;
	org: string | undefined;
}

/** `--server`, then `YARD_SERVER`, then the server the CLI last connected to, then the official Yard. */
export const apiUrl = (): string => serverFor(() => loadConfig().current);

/** How to connect again to this server: `--server` only when it is not the official Yard. */
export const connectHint = (url: string) => `yard server connect${url === DEFAULT_API_URL ? "" : ` --server ${url}`}`;

export class NotSignedIn extends Error {}

export async function session(): Promise<Session> {
	const url = apiUrl();
	const key = await readKey(hostExec, url);
	if (!key) throw new NotSignedIn(`not signed in to ${url}. Run: ${connectHint(url)}`);
	const headers = { authorization: `Bearer ${key}` };
	return {
		apiUrl: url,
		key,
		client: createApiClient({ baseUrl: url, headers }),
		raw: (path, init = {}) => fetch(`${url}${path}`, { ...init, headers: { ...headers, ...(init.headers as Record<string, string> | undefined) } }),
		org: arg("org") ?? loadConfig().profiles[url]?.org,
	};
}

/** What to tell a person about a refused call. */
export function explain(err: unknown): string {
	if (err instanceof NotSignedIn) return err.message;
	if (err instanceof ApiRequestError) {
		if (err.status === 401) return "the API key is not valid any more (revoked or expired). Run: yard server connect";
		if (err.code === "key_scope") return `${err.message} Make a key with more scopes in Account → API keys (then: yard login --with-key).`;
		if (err.code === "key_not_allowed") return err.message;
		return `${err.message} (${err.status} ${err.code})`;
	}
	return err instanceof Error ? err.message : String(err);
}
