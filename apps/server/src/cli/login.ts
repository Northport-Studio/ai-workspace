/**
 * `yard login --with-key`, `yard logout`, `yard whoami`: the CLI's API key. `yard login` without a key is
 * `yard server connect` (connect.ts), which brings the key along with the confirmed code.
 */
import { createApiClient } from "@yard/shared/client";
import { hostExec } from "../exec.ts";
import { apiUrl, explain, session, unwrap } from "./api.ts";
import { forget, type Profile, saveLogin } from "./credentials.ts";
import { fail, has, say } from "./util.ts";

async function readStdin(): Promise<string> {
	if (process.stdin.isTTY) return "";
	return (await new Response(Bun.stdin.stream()).text()).trim();
}

/** Opens the address in the person's browser, when there is one to open. */
export async function openBrowser(url: string): Promise<boolean> {
	const argv = process.platform === "darwin" ? ["open", url] : process.platform === "win32" ? ["cmd", "/c", "start", "", url] : ["xdg-open", url];
	return (await hostExec(argv, { timeoutMs: 5_000 }).catch(() => ({ code: 1 }))).code === 0;
}

export interface SavedKey {
	store: Profile["store"];
	name: string;
	email: string;
}

/** Checks a key against the API and keeps it for that server (keychain or a 0600 file), as the current one. Throws when the API refuses it. */
export async function saveCliKey(url: string, key: string, keyId: string | null): Promise<SavedKey> {
	const client = createApiClient({ baseUrl: url, headers: { authorization: `Bearer ${key}` } });
	const me = await unwrap(client.GET("/v1/auth/me"));
	const store = await saveLogin(hostExec, url, key, { keyId, email: me.user.email, name: me.user.name });
	return { store, name: me.user.name, email: me.user.email };
}

export const storeText = (store: Profile["store"]) => (store === "keychain" ? "the keychain" : "a file only you can read");

/** `yard login --with-key`: a key made in Account → API keys, for CI and machines without a browser. */
export async function loginCommand(): Promise<number> {
	const url = apiUrl();
	const key = process.env.YARD_API_KEY ?? (await readStdin());
	if (!key) {
		fail("pass the key on stdin or in YARD_API_KEY: echo $KEY | yard login --with-key");
		return 1;
	}
	try {
		const saved = await saveCliKey(url, key, null);
		say(`signed in to ${url} as ${saved.name} <${saved.email}> (key kept in ${storeText(saved.store)}).`);
		return 0;
	} catch (err) {
		fail(explain(err));
		return 1;
	}
}

export async function logoutCommand(): Promise<number> {
	try {
		const s = await session();
		// Revokes the key itself, so a copy left anywhere stops working too.
		await unwrap(s.client.POST("/v1/cli/logout")).catch(() => {});
		await forget(hostExec, s.apiUrl);
		say(`signed out of ${s.apiUrl}.`);
		return 0;
	} catch (err) {
		fail(explain(err));
		return 1;
	}
}

export async function whoamiCommand(): Promise<number> {
	try {
		const s = await session();
		const me = await unwrap(s.client.GET("/v1/auth/me"));
		if (has("json")) say(JSON.stringify({ api: s.apiUrl, user: { id: me.user.id, name: me.user.name, email: me.user.email }, org: s.org ?? null }, null, 2));
		else say(`${me.user.name} <${me.user.email}> on ${s.apiUrl}${s.org ? ` · org ${s.org}` : ""}`);
		return 0;
	} catch (err) {
		fail(explain(err));
		return 1;
	}
}
