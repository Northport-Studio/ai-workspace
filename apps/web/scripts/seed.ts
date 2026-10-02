/**
 * Seeds a running API with the demo data screenshots and e2e tests expect:
 * the Northport org from the design, three people, and a pending invite.
 * Talks plain HTTP so it works against any API (in-process or remote).
 */
export interface Seeded {
	apiUrl: string;
	password: string;
	/** `horus_session=…` for each seeded person, keyed by first name. */
	cookies: Record<"alex" | "hannah" | "sam", string>;
	org: { id: string; slug: string };
	inviteUrl: string;
	/** Tokens for the two seeded org runners; connect a runner with one to bring it online. */
	runners: { online: { id: string; token: string }; offline: { id: string; token: string } };
}

const PASSWORD = "correct horse battery";

async function call(apiUrl: string, origin: string, path: string, init: { method?: string; json?: unknown; cookie?: string } = {}) {
	const res = await fetch(apiUrl + path, {
		method: init.method ?? (init.json !== undefined ? "POST" : "GET"),
		headers: { origin, ...(init.json !== undefined ? { "content-type": "application/json" } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) },
		body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
	});
	if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path} → ${res.status} ${await res.text()}`);
	return res;
}

const cookieOf = (res: Response) => (res.headers.get("set-cookie") ?? "").split(";")[0]!;

export async function seed(apiUrl: string, origin: string): Promise<Seeded> {
	const signUp = async (email: string, name: string) => cookieOf(await call(apiUrl, origin, "/v1/auth/signup", { json: { email, name, password: PASSWORD } }));

	const alex = await signUp("alex@northport.dev", "Alex Kim");
	const org = (await (await call(apiUrl, origin, "/v1/orgs", { json: { name: "Northport" }, cookie: alex })).json()) as { id: string; slug: string };
	await call(apiUrl, origin, "/v1/orgs", { json: { name: "Halcyon Labs" }, cookie: alex });

	const join = async (email: string, name: string, role: "admin" | "member") => {
		const created = (await (await call(apiUrl, origin, `/v1/orgs/${org.id}/invites`, { json: { email, role }, cookie: alex })).json()) as { url: string };
		const cookie = await signUp(email, name);
		await call(apiUrl, origin, `/v1/invites/${created.url.split("/invite/")[1]}/accept`, { method: "POST", json: {}, cookie });
		return cookie;
	};
	const sam = await join("sam@northport.dev", "Sam Ortiz", "admin");
	const hannah = await join("hannah@northport.dev", "Hannah Lee", "member");

	await call(apiUrl, origin, `/v1/orgs/${org.id}/invites`, { json: { email: "priya@northport.dev", role: "member" }, cookie: alex });
	const link = (await (await call(apiUrl, origin, `/v1/orgs/${org.id}/invites`, { json: { role: "member" }, cookie: alex })).json()) as { url: string };

	const runner = async (name: string) => {
		const created = (await (await call(apiUrl, origin, `/v1/orgs/${org.id}/runners`, { json: { name }, cookie: alex })).json()) as { runner: { id: string }; token: string };
		return { id: created.runner.id, token: created.token };
	};
	const runners = { online: await runner("northport-gpu-01"), offline: await runner("horus-server-01") };

	return { apiUrl, password: PASSWORD, cookies: { alex, hannah, sam }, org, inviteUrl: link.url, runners };
}
