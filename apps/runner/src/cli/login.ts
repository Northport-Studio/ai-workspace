/** `yard login`, `yard logout`, `yard whoami`: signing the CLI in to a Yard instance with an API key. */
import { createApiClient } from "@yard/shared/client";
import { hostname } from "node:os";
import { hostExec } from "../exec.ts";
import { apiUrl, explain, session, unwrap } from "./api.ts";
import { forget, saveLogin } from "./credentials.ts";
import { arg, fail, has, say } from "./util.ts";

const SCOPES = ["read", "write", "runners", "admin"] as const;
type Scope = (typeof SCOPES)[number];

async function readStdin(): Promise<string> {
	if (process.stdin.isTTY) return "";
	return (await new Response(Bun.stdin.stream()).text()).trim();
}

/** Opens the address in the person's browser, when there is one to open. */
async function openBrowser(url: string): Promise<boolean> {
	const argv = process.platform === "darwin" ? ["open", url] : process.platform === "win32" ? ["cmd", "/c", "start", "", url] : ["xdg-open", url];
	return (await hostExec(argv, { timeoutMs: 5_000 }).catch(() => ({ code: 1 }))).code === 0;
}

/** Checks a key against the API and keeps it. */
async function keep(url: string, key: string, keyId: string | null): Promise<number> {
	const client = createApiClient({ baseUrl: url, headers: { authorization: `Bearer ${key}` } });
	try {
		const me = await unwrap(client.GET("/v1/auth/me"));
		const store = await saveLogin(hostExec, url, key, { keyId, email: me.user.email, name: me.user.name });
		say(`signed in to ${url} as ${me.user.name} <${me.user.email}> (key kept in ${store === "keychain" ? "the system keychain" : "a file only you can read"}).`);
		return 0;
	} catch (err) {
		fail(explain(err));
		return 1;
	}
}

export async function loginCommand(): Promise<number> {
	const url = (arg("api") ?? process.env.YARD_API_URL ?? apiUrl())?.replace(/\/$/, "");
	if (!url) {
		fail("which Yard? yard login --api https://api.example.com");
		return 1;
	}
	if (has("with-key")) {
		const key = process.env.YARD_API_KEY ?? (await readStdin());
		if (!key) {
			fail("pass the key on stdin or in YARD_API_KEY: echo $KEY | yard login --with-key");
			return 1;
		}
		return keep(url, key, null);
	}

	const scopes = (arg("scopes") ?? "read,write").split(",").map((s) => s.trim()) as Scope[];
	if (scopes.some((s) => !SCOPES.includes(s))) {
		fail(`scopes are ${SCOPES.join(", ")}`);
		return 1;
	}
	const client = createApiClient({ baseUrl: url });
	let started: { code: string; deviceToken: string; verifyUrl: string; interval: number; expiresAt: string };
	try {
		started = await unwrap(client.POST("/v1/cli/login/start", { body: { hostname: hostname().slice(0, 120) || "this computer", scopes } }));
	} catch (err) {
		fail(`could not reach ${url}: ${explain(err)}`);
		return 1;
	}
	say(`Confirm this code in your browser: ${started.code}`);
	say(`  ${started.verifyUrl}`);
	if (!has("no-browser") && (await openBrowser(started.verifyUrl))) say("(opened in your browser)");
	const until = Date.parse(started.expiresAt);
	while (Date.now() < until) {
		await Bun.sleep(Math.max(1, started.interval) * 1000);
		let answer: { status: string; key?: string; keyId?: string };
		try {
			answer = await unwrap(client.POST("/v1/cli/login/poll", { body: { deviceToken: started.deviceToken } }));
		} catch {
			continue;
		}
		if (answer.status === "approved" && answer.key) return keep(url, answer.key, answer.keyId ?? null);
		if (answer.status === "denied") {
			fail("refused in the browser. Nothing was signed in.");
			return 1;
		}
		if (answer.status === "expired") break;
	}
	fail("the code expired. Run yard login again.");
	return 1;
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
