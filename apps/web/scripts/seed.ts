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
	/** Set by `seedWorkspace` once a runner is online. */
	workspace?: { id: string; slug: string };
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

/**
 * Creates the "Asset library" workspace from the design on the online runner
 * and fills its canvas through the same realtime path a browser uses.
 * Call after a runner has connected with `seeded.runners.online.token`.
 */
export async function seedWorkspace(seeded: Seeded, origin: string): Promise<{ id: string; slug: string }> {
	const { addBlock, docIds, linkToContainer, moveIntoContext, noteFragmentName } = await import("@horus/shared/canvas");
	const { applyMarkdownToFragment } = await import("@horus/shared/doc");
	const { DocProvider, HubSocket } = await import("@horus/shared/realtime");
	const Y = await import("yjs");
	const { apiUrl, cookies, org } = seeded;

	const created = (await (await call(apiUrl, origin, `/v1/orgs/${org.id}/workspaces`, { json: { name: "Asset library", runnerId: seeded.runners.online.id }, cookie: cookies.alex })).json()) as { id: string; slug: string };
	for (let i = 0; i < 200; i++) {
		const ws = (await (await call(apiUrl, origin, `/v1/workspaces/${created.id}`, { cookie: cookies.alex })).json()) as { status: string; error: string | null };
		if (ws.status === "ready") break;
		if (ws.status === "error") throw new Error(`workspace failed to provision: ${ws.error}`);
		await new Promise((r) => setTimeout(r, 50));
	}

	const socket = new HubSocket({ url: `${apiUrl.replace(/^http/, "ws")}/ws`, headers: { cookie: cookies.alex, origin } });
	socket.start();
	const doc = new Y.Doc();
	const provider = new DocProvider(socket, docIds.workspace(created.id), doc);
	await provider.whenSynced();

	const note = (x: number, y: number, by: string, markdown: string, w = 300) => {
		const block = addBlock(doc, { type: "note", x, y, w, by });
		applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(block.id)), markdown, "seed");
		return block;
	};
	const n1 = note(40, 60, "Alex", "## Bulk select in the asset library\n\nTeams with big libraries delete assets one at a time. Let people select a batch and act on it.\n\n- Delete\n- Move to folder\n");
	addBlock(doc, { type: "link", x: 370, y: 300, w: 230, title: "Support thread #4471", url: "https://support.northport.dev/t/4471", by: "Sam" });
	const context = addBlock(doc, { type: "context", x: 40, y: 330, w: 300, h: 230, title: "UI rules", by: "Hannah" });
	const rule1 = note(0, 0, "Hannah", "**Tokens only**\n\nNever raw hex.\n");
	const rule2 = note(0, 0, "Hannah", "**Undo**\n\nDestructive actions offer Undo.\n");
	moveIntoContext(doc, [rule1.id, rule2.id], context.id);
	note(370, 60, "Hannah", "## Open questions\n\n- [x] Does Undo cover moves?\n- [ ] Keyboard: ⌘A selects all visible\n- [ ] What about shared folders?\n", 240);
	void linkToContainer;
	void n1;

	// Give the runner a moment to write files, then commit so history has an entry.
	await new Promise((r) => setTimeout(r, 400));
	await call(apiUrl, origin, `/v1/workspaces/${created.id}/history/save`, { json: { message: "Linked support thread" }, cookie: cookies.alex });
	provider.destroy();
	socket.stop();
	seeded.workspace = created;
	return created;
}
