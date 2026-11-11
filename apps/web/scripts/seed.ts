/**
 * Seeds a running API with the demo data screenshots and e2e tests expect:
 * the Northport org from the design, three people, and a pending invite.
 * Talks plain HTTP so it works against any API (in-process or remote).
 */
export interface Seeded {
	apiUrl: string;
	password: string;
	/** `yard_session=…` for each seeded person, keyed by first name. */
	cookies: Record<"alex" | "hannah" | "sam", string>;
	org: { id: string; slug: string };
	inviteUrl: string;
	/** Tokens for the two seeded org runners; connect a runner with one to bring it online. */
	runners: { online: { id: string; token: string }; offline: { id: string; token: string } };
	/** Set by `seedWorkspace` once a runner is online. */
	workspace?: { id: string; slug: string };
	/** Set by `seedGithub`: connected repositories by name. */
	repos?: Record<string, { id: string; slug: string }>;
	/** Set by `seedGithub`: where each connected repository's remote is on disk (a bare git repository), by the same names. Tests push branches there. */
	remotes?: Record<string, string>;
	/** Canvas blocks worth pointing at, set by `seedWorkspace`. */
	blocks?: { brief: string; thread: string };
	/** Set by `seedAgents`: a container whose spec has been drafted. */
	container?: { id: string; slug: string };
	/** Set by `seedMonkey`: the monkey workspace and what is in it. */
	monkey?: MonkeySeeded;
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
	// Every account confirms its email before it can use the app; the code is in the test outbox.
	const signUp = async (email: string, name: string) => {
		const cookie = cookieOf(await call(apiUrl, origin, "/v1/auth/signup", { json: { email, name, password: PASSWORD } }));
		const { messages } = (await (await call(apiUrl, origin, `/v1/test/outbox?to=${encodeURIComponent(email)}`)).json()) as { messages: { text: string }[] };
		const code = messages.at(-1)?.text.match(/\b(\d{6})\b/)?.[1];
		await call(apiUrl, origin, "/v1/auth/verify", { json: { code }, cookie });
		// The seeded people have been here for a while: the first steps of a new account are behind them.
		await call(apiUrl, origin, "/v1/auth/me/onboarding", { method: "POST", cookie });
		return cookie;
	};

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
	const runners = { online: await runner("northport-gpu-01"), offline: await runner("yard-server-01") };

	return { apiUrl, password: PASSWORD, cookies: { alex, hannah, sam }, org, inviteUrl: link.url, runners };
}

/**
 * Creates the "Asset library" workspace from the design on the online runner
 * and fills its canvas through the same realtime path a browser uses.
 * Call after a runner has connected with `seeded.runners.online.token`.
 */
export async function seedWorkspace(seeded: Seeded, origin: string): Promise<{ id: string; slug: string }> {
	const { addBlock, docIds, moveIntoContext, noteFragmentName, readBlocks } = await import("@yard/shared/canvas");
	const { applyMarkdownToFragment } = await import("@yard/shared/doc");
	const { DocProvider, HubSocket } = await import("@yard/shared/realtime");
	const Y = await import("yjs");
	const { apiUrl, cookies, org } = seeded;

	const created = (await (await call(apiUrl, origin, `/v1/orgs/${org.id}/workspaces`, { json: { name: "Asset library", runnerId: seeded.runners.online.id }, cookie: cookies.alex })).json()) as { id: string; slug: string };
	for (let i = 0; i < 200; i++) {
		const ws = (await (await call(apiUrl, origin, `/v1/workspaces/${created.id}`, { cookie: cookies.alex })).json()) as { status: string; error: string | null };
		if (ws.status === "ready") break;
		if (ws.status === "error") throw new Error(`workspace failed to provision: ${ws.error}`);
		await new Promise((r) => setTimeout(r, 50));
	}
	// A workspace its people have used for a while: its Quick start guide is put away (the workspace menu shows it again).
	await call(apiUrl, origin, `/v1/workspaces/${created.id}/quick-start`, { method: "PUT", json: { hidden: true }, cookie: cookies.alex });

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
	const thread = readBlocks(doc).find((b) => b.type === "link")!;
	seeded.blocks = { brief: n1.id, thread: thread.id };

	// The repository from the design, mounted and on the canvas with one highlighted file pulled out.
	const atlas = seeded.repos?.atlas;
	if (atlas) {
		await call(apiUrl, origin, `/v1/workspaces/${created.id}/repos`, { json: { repoId: atlas.id }, cookie: cookies.alex });
		for (let i = 0; i < 400; i++) {
			const { repos } = (await (await call(apiUrl, origin, `/v1/workspaces/${created.id}/repos`, { cookie: cookies.alex })).json()) as { repos: { status: string; error: string | null }[] };
			if (repos[0]?.status === "ready") break;
			if (repos[0]?.status === "error") throw new Error(`clone failed: ${repos[0].error}`);
			await new Promise((r) => setTimeout(r, 50));
		}
		const repo = addBlock(doc, {
			type: "repo",
			x: 660,
			y: 60,
			// The size of one made before new repository blocks were given room for their files: it sizes itself.
			w: 280,
			h: undefined,
			title: "northport/atlas",
			repoId: atlas.id,
			slug: atlas.slug,
			by: "Alex",
			highlights: [
				{ id: "hl_1", kind: "file", path: "apps/web/src/users/BulkActionBar.tsx", note: "Reuse this bar; do not build a second one." },
				{ id: "hl_2", kind: "dir", path: "apps/web/src/assets", note: "" },
			],
		});
		// Below the repository block (about 230px tall with its project worktree), clear of its Explore button.
		addBlock(doc, { type: "code", x: 660, y: 310, repoBlockId: repo.id, repoId: atlas.id, path: "apps/web/src/users/BulkActionBar.tsx", from: 1, to: 14, by: "Alex" });
	}

	// Give the runner a moment to write files, then commit so history has an entry.
	await new Promise((r) => setTimeout(r, 400));
	await call(apiUrl, origin, `/v1/workspaces/${created.id}/history/save`, { json: { message: "Linked support thread" }, cookie: cookies.alex });
	provider.destroy();
	socket.stop();
	seeded.workspace = created;
	return created;
}

/** Follows one redirect by hand, the way a browser would, without sending cookies along. */
const hop = async (url: string) => (await fetch(url, { redirect: "manual" })).headers.get("location")!;

const BULK_ACTION_BAR = `import { Button } from "@northport/design-system";

interface Props {
  count: number;
  onDelete(): void;
  onMove(): void;
  onClear(): void;
}

/** The bar that appears above a table while rows are selected. */
export function BulkActionBar({ count, onDelete, onMove, onClear }: Props) {
  if (count === 0) return null;
  return (
    <div className="bulk-bar" role="toolbar" aria-label="Bulk actions">
      <span>{count} selected</span>
      <Button onClick={onMove}>Move to folder</Button>
      <Button tone="danger" onClick={onDelete}>Delete</Button>
      <Button tone="ghost" onClick={onClear}>Clear</Button>
    </div>
  );
}
`;

/**
 * Sets up GitHub as the design has it: the App installed on `northport`,
 * Alex and Hannah connected as themselves, and two repositories connected to
 * the org (a third is left unconnected so the picker has something to offer).
 */
export async function seedGithub(seeded: Seeded, origin: string, github: import("@yard/shared/testing").FakeGithub): Promise<void> {
	const { apiUrl, cookies, org } = seeded;
	const all = ["northport/atlas", "northport/design-system", "northport/billing-api"];
	github.addUser("alexkim", { name: "Alex Kim", email: "alexkim@users.noreply.github.com", repos: all });
	github.addUser("hannahlee", { name: "Hannah Lee", repos: ["northport/atlas", "northport/design-system"] });
	const remotes: Record<string, string> = {};
	remotes.atlas = (await github.addRepo("northport/atlas", {
		description: "The Northport web app",
		files: {
			"README.md": "# atlas\n\nThe Northport web app.\n",
			"package.json": '{\n  "name": "atlas",\n  "private": true,\n  "scripts": {\n    "dev": "vite dev"\n  }\n}\n',
			"apps/web/src/users/BulkActionBar.tsx": BULK_ACTION_BAR,
			"apps/web/src/users/UserTable.tsx": 'import { BulkActionBar } from "./BulkActionBar";\n\nexport function UserTable() {\n  return <BulkActionBar count={0} onDelete={() => {}} onMove={() => {}} onClear={() => {}} />;\n}\n',
			"apps/web/src/assets/AssetGrid.tsx": "export function AssetGrid() {\n  return <div className=\"asset-grid\" />;\n}\n",
			"apps/web/src/assets/useAssets.ts": "export function useAssets() {\n  return { assets: [], loading: false };\n}\n",
		},
	})).dir;
	remotes.designSystem = (await github.addRepo("northport/design-system", { description: "Components and tokens", files: { "README.md": "# design-system\n", "src/Button.tsx": "export function Button() {\n  return <button />;\n}\n" } })).dir;
	await github.addRepo("northport/billing-api", { description: "Invoices and plans" });
	github.addInstallation(1, "northport");

	// Installing the App also connects the person who installed it.
	github.actingAs("alexkim");
	const install = (await (await call(apiUrl, origin, `/v1/orgs/${org.id}/github/install-url`, { json: {}, cookie: cookies.alex })).json()) as { url: string };
	await hop(await hop(install.url));
	github.actingAs("hannahlee");
	const connect = (await (await call(apiUrl, origin, "/v1/github/connect-url", { json: { next: "/account" }, cookie: cookies.hannah })).json()) as { url: string };
	await hop(await hop(connect.url));
	github.actingAs("alexkim");

	seeded.remotes = remotes;
	seeded.repos = {};
	for (const fullName of all.slice(0, 2)) {
		const repo = (await (await call(apiUrl, origin, `/v1/orgs/${org.id}/repos`, { json: { fullName }, cookie: cookies.alex })).json()) as { id: string; slug: string };
		seeded.repos[repo.slug === "design-system" ? "designSystem" : repo.slug] = repo;
	}
}

/**
 * Signs Alex in to the scripted agent (through the same sign-in flow a real
 * CLI uses) and creates the "Bulk select" container from the design, left
 * as a drafted spec.
 */
export async function seedAgents(seeded: Seeded, origin: string): Promise<void> {
	const { apiUrl, cookies, workspace } = seeded;
	const get = async <T>(path: string) => (await (await call(apiUrl, origin, path, { cookie: cookies.alex })).json()) as T;
	const wait = async (what: string, check: () => Promise<boolean>) => {
		for (let i = 0; i < 600; i++) {
			if (await check()) return;
			await new Promise((r) => setTimeout(r, 50));
		}
		throw new Error(`seed: timed out waiting for ${what}`);
	};

	const account = (await (await call(apiUrl, origin, "/v1/agent-accounts", { json: { provider: "fake", label: "Scripted agent" }, cookie: cookies.alex })).json()) as { id: string };
	await call(apiUrl, origin, `/v1/agent-accounts/${account.id}/login`, { json: {}, cookie: cookies.alex });
	await wait("the sign-in URL", async () => (await get<{ phase: string }>(`/v1/agent-accounts/${account.id}/login`)).phase === "awaiting_code");
	await call(apiUrl, origin, `/v1/agent-accounts/${account.id}/login/code`, { json: { code: "letmein" }, cookie: cookies.alex });
	await wait("the agent account", async () => (await get<{ accounts: { status: string }[] }>("/v1/agent-accounts")).accounts[0]?.status === "active");

	if (!workspace) return;
	const created = (await (
		await call(apiUrl, origin, `/v1/workspaces/${workspace.id}/containers`, {
			json: {
				title: "Bulk select for assets",
				instructions: "Add bulk select to the asset library. People select a batch of assets, then delete them or move them to a folder. Reuse the bulk action bar from the users table, and offer Undo after a delete.",
				blockIds: seeded.blocks ? [seeded.blocks.brief, seeded.blocks.thread] : [],
				repos: seeded.repos?.atlas ? [{ repoId: seeded.repos.atlas.id, mode: "worktree" }] : [],
				x: 40,
				y: 620,
			},
			cookie: cookies.alex,
		})
	).json()) as { id: string; slug: string };
	await wait("the spec draft", async () => (await get<{ status: string }>(`/v1/containers/${created.id}`)).status === "draft");
	// A project no longer puts its chat log on the canvas by itself. The demo canvas shows one, as the design does: someone pressed "Add chat log to canvas".
	await call(apiUrl, origin, `/v1/containers/${created.id}/chat-log-block`, { json: {}, cookie: cookies.alex });
	seeded.container = created;
}

/** Ids `seedMonkey` made, for the capture targets and the monkey journey. */
export interface MonkeySeeded {
	workspace: { id: string; slug: string };
	/** A second workspace named with emoji only. */
	emojiWorkspace: { id: string; slug: string };
	/** Projects by corpus id. */
	projects: Record<string, { id: string; slug: string }>;
	/** Canvas blocks by what they show: `note:<case>`, `image:<fixture>`, `file:<case>`. */
	blocks: Record<string, string>;
	/** Where each upload was stored, by the same keys as its block (`image:<fixture>`, `file:<case>`). */
	files: Record<string, string>;
}

/**
 * The monkey workspace: every edge case of `@yard/shared/testing/edge-cases.ts` put where people would type or drop
 * it, through the same HTTP and realtime paths a browser uses. Next to the Northport demo, which stays as it is. Call
 * after `seedAgents` (the projects' scripted agent needs Alex's agent account).
 */
export async function seedMonkey(seeded: Seeded, origin: string): Promise<MonkeySeeded> {
	const { readFileSync } = await import("node:fs");
	const { join } = await import("node:path");
	const { addBlock, docIds, moveIntoContext, noteFragmentName } = await import("@yard/shared/canvas");
	const { applyMarkdownToFragment } = await import("@yard/shared/doc");
	const { DocProvider, HubSocket } = await import("@yard/shared/realtime");
	const E = await import("@yard/shared/testing/edge-cases");
	const Y = await import("yjs");
	const { apiUrl, cookies, org } = seeded;
	const json = async <T>(path: string, init: Parameters<typeof call>[3] = {}) => (await (await call(apiUrl, origin, path, { cookie: cookies.alex, ...init })).json()) as T;
	const pick = (list: { id: string; value: string }[], id: string) => list.find((c) => c.id === id)!.value;
	const until = async (what: string, check: () => Promise<boolean>) => {
		for (let i = 0; i < 600; i++) {
			if (await check()) return;
			await new Promise((r) => setTimeout(r, 50));
		}
		throw new Error(`seedMonkey: timed out waiting for ${what}`);
	};

	// People whose names are at the edge: they show in avatars, mentions and member lists.
	const join2 = async (email: string, name: string) => {
		const created = await json<{ url: string }>(`/v1/orgs/${org.id}/invites`, { json: { email, role: "member" } });
		const cookie = cookieOf(await call(apiUrl, origin, "/v1/auth/signup", { json: { email, name, password: seeded.password } }));
		const { messages } = (await (await call(apiUrl, origin, `/v1/test/outbox?to=${encodeURIComponent(email)}`)).json()) as { messages: { text: string }[] };
		await call(apiUrl, origin, "/v1/auth/verify", { json: { code: messages.at(-1)?.text.match(/\b(\d{6})\b/)?.[1] }, cookie });
		await call(apiUrl, origin, "/v1/auth/me/onboarding", { method: "POST", cookie });
		await call(apiUrl, origin, `/v1/invites/${created.url.split("/invite/")[1]}/accept`, { method: "POST", json: {}, cookie });
	};
	await join2("longname@northport.dev", pick(E.EDGE_LENGTH, "person-name-max"));
	await join2("rtl@northport.dev", "مرحبا שלום");
	// An org whose name is at its max: the switcher lists it.
	await json(`/v1/orgs`, { json: { name: pick(E.EDGE_LENGTH, "name-max") } });

	const workspace = async (name: string) => {
		const created = await json<{ id: string; slug: string }>(`/v1/orgs/${org.id}/workspaces`, { json: { name, runnerId: seeded.runners.online.id } });
		await until(`workspace ${created.slug}`, async () => (await json<{ status: string }>(`/v1/workspaces/${created.id}`)).status === "ready");
		await json(`/v1/workspaces/${created.id}/quick-start`, { method: "PUT", json: { hidden: true } });
		return created;
	};
	const ws = await workspace(pick(E.EDGE_LENGTH, "name-max"));
	const emojiWorkspace = await workspace(pick(E.EDGE_SCRIPTS, "emoji-only"));

	// Files go in as a browser drops them: a ticket, then the bytes relayed through the API.
	const fixtures = join(import.meta.dir, "..", "..", "..", "e2e", "fixtures", "monkey");
	const upload = async (name: string, bytes: Uint8Array<ArrayBuffer>) => {
		const ticket = await json<{ url: string; path: string }>(`/v1/workspaces/${ws.id}/uploads`, { json: { name, size: bytes.length, contentType: "application/octet-stream", purpose: "uploads" } });
		const res = await fetch(ticket.url, { method: "PUT", headers: { origin, cookie: cookies.alex }, body: bytes });
		if (!res.ok) throw new Error(`upload ${name} → ${res.status} ${await res.text()}`);
		return ticket.path;
	};

	const socket = new HubSocket({ url: `${apiUrl.replace(/^http/, "ws")}/ws`, headers: { cookie: cookies.alex, origin } });
	socket.start();
	const doc = new Y.Doc();
	const provider = new DocProvider(socket, docIds.workspace(ws.id), doc);
	await provider.whenSynced();
	const blocks: Record<string, string> = {};
	const files: Record<string, string> = {};

	// One column per kind of block, one row per case: titles that wrap, cut or overflow show side by side.
	const titles = E.EDGE_TITLES.filter((c) => c.value.length <= 200);
	titles.forEach((c, i) => {
		const y = 60 + i * 200;
		const note = addBlock(doc, { type: "note", x: 40, y, w: 300, by: "Alex" });
		applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(note.id)), `## ${c.value}\n\n${c.value} — ${c.why}\n`, "seed");
		blocks[`note:${c.id}`] = note.id;
		blocks[`link:${c.id}`] = addBlock(doc, { type: "link", x: 380, y, w: 230, title: c.value, url: c.id === "long-url" ? c.value : `https://example.com/${encodeURIComponent(c.id)}`, by: "Sam" }).id;
		const ctx = addBlock(doc, { type: "context", x: 650, y, w: 300, h: 180, title: c.value, by: "Hannah" });
		blocks[`context:${c.id}`] = ctx.id;
	});
	// Long bodies: a note at 20 000 characters and one with a 200-character word, inside a context.
	for (const c of [...E.EDGE_LONG_WORDS, E.EDGE_LENGTH.find((l) => l.id === "note-20k")!]) {
		const note = addBlock(doc, { type: "note", x: 1000, y: 60 + Object.keys(blocks).filter((k) => k.startsWith("body:")).length * 260, w: 300, by: "Alex" });
		applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(note.id)), `${c.value}\n`, "seed");
		blocks[`body:${c.id}`] = note.id;
	}
	const longContext = addBlock(doc, { type: "context", x: 1000, y: -320, w: 300, h: 240, title: pick(E.EDGE_LONG_WORDS, "long-word"), by: "Hannah" });
	blocks["context:long-word"] = longContext.id;
	const inner = addBlock(doc, { type: "note", x: 0, y: 0, w: 240, by: "Hannah" });
	applyMarkdownToFragment(doc.getXmlFragment(noteFragmentName(inner.id)), `**${pick(E.EDGE_LONG_WORDS, "long-word")}**\n`, "seed");
	moveIntoContext(doc, [inner.id], longContext.id);

	// Images and files, as the canvas makes them from a drop: an image block for an image type, else a file block.
	const imageAt = { x: 1360, y: 60 };
	for (const img of E.EDGE_IMAGES) {
		const path = await upload(img.file, new Uint8Array(readFileSync(join(fixtures, img.file))));
		const block = addBlock(doc, { type: "image", x: imageAt.x, y: imageAt.y, w: 260, title: img.file, file: path, by: "Alex" });
		blocks[`image:${img.id}`] = block.id;
		files[`image:${img.id}`] = path;
		imageAt.y += 300;
	}
	const fileAt = { x: 1660, y: 60 };
	for (const f of E.EDGE_FILE_NAMES) {
		const path = await upload(f.value, new TextEncoder().encode(`${f.id}: ${f.why}\n`));
		files[`file:${f.id}`] = path;
		blocks[`file:${f.id}`] = addBlock(doc, { type: "file", x: fileAt.x, y: fileAt.y, w: 260, title: f.value, file: path, size: f.value.length, by: "Alex" }).id;
		fileAt.y += 120;
	}
	await new Promise((r) => setTimeout(r, 400));
	provider.destroy();
	socket.stop();

	// Comments at the edges, on the note that is one long word.
	const thread = await json<{ id: string }>(`/v1/workspaces/${ws.id}/comments`, { json: { anchor: { kind: "block", blockId: blocks["body:long-word"]! }, body: pick(E.EDGE_LENGTH, "comment-max") } });
	for (const c of [...E.EDGE_LONG_WORDS, ...E.EDGE_MARKUP, ...E.EDGE_SCRIPTS]) await json(`/v1/comment-threads/${thread.id}/comments`, { json: { body: c.value } });

	// Projects titled with the edge cases. Only one runs its scripted agent (the spec and chat below); the rest are set up and idle.
	const projects: Record<string, { id: string; slug: string }> = {};
	const project = async (key: string, title: string | undefined, instructions: string, start = false) => {
		projects[key] = await json<{ id: string; slug: string }>(`/v1/workspaces/${ws.id}/containers`, { json: { ...(title ? { title } : {}), instructions, start, x: 40, y: -400 } });
	};
	const titled = ["project-title-max", "one-char", "cjk", "emoji-only", "rtl-mixed", "zalgo", "script-tag", "img-onerror", "long-word", "accented"];
	for (const id of titled) await project(id, E.EDGE_TEXT.find((c) => c.id === id)!.value.slice(0, E.EDGE_LIMITS.projectTitle), `Edge case ${id}`);
	await project("version", undefined, pick(E.EDGE_PUNCTUATION, "version"));
	await project("same-title-1", "Same title", "One of two with the same title");
	await project("same-title-2", "Same title", "The other one");
	await project("unaccented", "Unicode facade", "Differs from the accented one only in its accents");

	// One project with a spec and a chat full of edge cases: 150 criteria, one long word, emoji, a wide code block.
	const longWord = pick(E.EDGE_LONG_WORDS, "long-word");
	const criteria = [`- [ ] ${longWord} (must)`, "- [ ] 🚀🚀🚀 (should)", `- [x] ${pick(E.EDGE_MARKUP, "img-onerror")} (must)`, ...Array.from({ length: 147 }, (_, i) => `- [ ] Criterion ${i + 1}: ${i % 7 === 0 ? pick(E.EDGE_SCRIPTS, "rtl-mixed") : "plain text"}`)];
	const spec = ["@@write spec.md", `# ${longWord}`, "", "## Goal", "", pick(E.EDGE_LONG_WORDS, "long-url"), "", "```", `const wide = "${"x".repeat(300)}";`, "```", "", "## Acceptance criteria", "", "### Edge", "", ...criteria, "@@end"];
	const says = [...E.EDGE_LONG_WORDS, ...E.EDGE_MARKUP, ...E.EDGE_SCRIPTS].map((c) => `@@say ${c.value}`);
	await project("chatty", "Chatty edge cases", [...spec, ...says].join("\n"), true);
	await until("the chatty project's spec", async () => (await json<{ status: string }>(`/v1/containers/${projects.chatty!.id}`)).status === "draft");

	return { workspace: ws, emojiWorkspace, projects, blocks, files };
}
