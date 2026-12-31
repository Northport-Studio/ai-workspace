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
	org: { id: string; slug: string; name: string };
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
	const org = (await (await call(apiUrl, origin, "/v1/orgs", { json: { name: "Northport" }, cookie: alex })).json()) as { id: string; slug: string; name: string };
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
		// Below the repository block, clear of its Explore button: about 230px tall with its project worktree, and a line
		// taller once its main branch is not GitHub's default (e2e/groups.test.ts switches it).
		addBlock(doc, { type: "code", x: 660, y: 350, repoBlockId: repo.id, repoId: atlas.id, path: "apps/web/src/users/BulkActionBar.tsx", from: 1, to: 14, by: "Alex" });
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

/**
 * Makes Alex the instance admin, the way a person does on a fresh instance: ask for a code, read it from the API's
 * console (the API runs in this process), claim with it. Only for the admin shots: the claim screen needs no admin.
 */
export async function seedAdmin(seeded: Seeded, origin: string): Promise<void> {
	const { apiUrl, cookies } = seeded;
	let code: string | undefined;
	const log = console.log;
	console.log = (...parts: unknown[]) => {
		const match = typeof parts[0] === "string" ? /^admin claim code for .+?: (\d{4}-\d{4})/.exec(parts[0]) : null;
		if (match) code = match[1];
		else log(...parts);
	};
	try {
		await call(apiUrl, origin, "/v1/admin/claim/request", { method: "POST", cookie: cookies.alex });
	} finally {
		console.log = log;
	}
	if (!code) throw new Error("admin claim: no code on the console");
	await call(apiUrl, origin, "/v1/admin/claim", { json: { code }, cookie: cookies.alex });
}

/**
 * The Studio of the demo workspace: two Worth showing items, a video with outputs (one needs a look, because its clip
 * shows an older build), a template, clips with where they came from, and the voice library.
 */
export async function seedStudio(seeded: Seeded, origin: string): Promise<void> {
	const { apiUrl, cookies, workspace, container } = seeded;
	if (!workspace) return;
	const ws = `/v1/workspaces/${workspace.id}`;
	const make = async (kind: string, components: Record<string, unknown>) => ((await (await call(apiUrl, origin, `${ws}/entities`, { json: { kind, components }, cookie: cookies.alex })).json()) as { id: string }).id;
	const project = container ? [`project:${container.id}`] : [];
	const status = (state: string, label: string, tone: string) => ({ state, label, tone });

	await call(apiUrl, origin, `${ws}/mods/studio/kv/showcase?scope=org`, { method: "PUT", json: { value: { level: "notable", devlog: true, clip: true, digest: false } }, cookie: cookies.alex });
	const brief = [
		"## Colour",
		"- Night #0D1B2A background",
		"- Lantern gold #F7C548 accent",
		"- Parchment #F4EAD2 text",
		"- Ember #E2552E danger",
		"- Moss #2F5D62 secondary",
		"",
		"## Type",
		"Cinzel for titles, Inter Bold for captions, Inter for body. Never more than six words on screen.",
		"",
		"## End card",
		"Logo on Night, \"Wishlist on Steam\", 3 seconds.",
		"",
		"## Tone",
		"- Moody",
		"- Quiet",
		"- Hopeful",
		"Do: slow pushes, cuts on the beat, short lines",
		"Don't: memes, fast zooms, more than 6 words on screen",
		"",
		"## Sound",
		"Own soundtrack only. Voice at −14 LUFS, music ducks −9 dB under talk.",
	].join("\n");
	await call(apiUrl, origin, `${ws}/mods/studio/kv/brief?scope=org`, { method: "PUT", json: { value: brief }, cookie: cookies.alex });

	const at = "2026-12-01T10:00:00.000Z";
	await make("studio.showcase", { Title: { text: "Bulk select with Undo" }, Status: status("new", "New", "info"), Text: { markdown: "Select forty assets, delete them, and get them all back with one Undo. A 10-second clip that sells it." }, Files: { paths: ["studio/clips/bulk-select-undo.mp4"] }, Source: { build: "v0.9.0", commit: "4f2a9c1e", captured_by: "Agent", project_id: container?.id }, Tags: { tags: ["kind:feature", "length:0:08", ...project] } });
	await make("studio.showcase", { Title: { text: "Folders load twice as fast" }, Status: status("new", "New", "info"), Text: { markdown: "Opening a folder of 2,000 assets went from 1.8 s to 0.8 s. Side by side, before and after." }, Source: { build: "v0.9.0", commit: "b81d03aa" }, Tags: { tags: ["kind:improvement", "length:0:06"] } });
	await make("studio.showcase", { Title: { text: "v0.9 tagged · 40 commits" }, Status: status("new", "New", "info"), Text: { markdown: "Enough for a devlog: bulk select, faster folders and the new importer. I can draft it like Devlog #11." }, Source: { build: "v0.9.0" }, Tags: { tags: ["kind:release"] } });

	/** Each output's tags, so a clip made later can add `clip:<id>` to the outputs that use it. */
	const outputTags = new Map<string, string[]>();
	const out = (video: string) => async (title: string, format: string, family: string, length: string, state: [string, string, string], extra: Record<string, unknown> = {}, tags: string[] = []) => {
		const all = [`format:${format}`, `family:${family}`, `length:${length}`, ...tags];
		const id = await make("studio.output", { Title: { text: title }, Status: status(...state), Tags: { tags: all }, Link: { service: "studio", externalId: video }, ...extra });
		outputTags.set(id, all);
		return id;
	};
	const follows: [string, string, string] = ["follows", "Follows master", "success"];

	const video = await make("studio.video", { Title: { text: "Devlog #12: bulk select" }, Status: status("needs review", "Needs review", "warning"), Text: { markdown: "## Hook (0:03)\nForty assets gone in one click.\n\n## The feature (0:20)\nstudio/clips/grid-old.mp4\nSelect, delete, Undo.\n\n## Faster folders (0:12)\nBefore and after, side by side.\n\n## Call to action (0:05)\n\"Wishlist it now on Steam\"" }, Tags: { tags: ["devlog", ...project] } });
	const add = out(video);
	const master = await add("Master 16:9", "16:9", "Master", "0:40", follows, {}, ["master"]);
	const short = await add("Undo", "9:16", "Reels 9:16", "0:15", ["needs a look", "Needs a look", "warning"], { Text: { markdown: "“Asset grid” is from v0.8.2; the newest build is v0.9.0" } });
	await add("Folders", "9:16", "Reels 9:16", "0:12", follows);
	await add("Importer", "9:16", "Reels 9:16", "0:10", ["adjusted", "Adjusted", "info"]);
	await add("1:1 cut", "1:1", "Reels 9:16", "0:30", follows);
	await add("Store banner", "21:9", "Store page", "0:40", follows);
	await add("GIF · bulk select", "16:9", "Store page", "0:04", follows);
	await add("YouTube thumb", "16:9", "Thumbnails and captions", "—", ["adjusted", "Adjusted", "info"]);

	const done = await make("studio.video", { Title: { text: "Devlog #11" }, Status: status("done", "Published", "success"), Text: { markdown: "## Hook (0:05)\n\n## What's new (1:20)\n\n## Behind it (0:40)\n\n## Next (0:15)\n\n## End card (0:05)" }, Tags: { tags: ["devlog"] } });
	await out(done)("Master 16:9", "16:9", "Master", "2:25", follows, {}, ["master"]);
	await make("studio.video", { Title: { text: "Importer teaser" }, Status: status("idea", "Idea", "neutral"), Text: { markdown: "## Tease (0:03)\n\n## Show it (0:12)\n\n## Call to action (0:05)" }, Tags: { tags: [] } });

	const devlog = await make("studio.template", { Title: { text: "Devlog" }, Text: { markdown: "## Hook (0:05)\nYour voice, calm\n\n## What's new (1:20)\nLower third v2\n\n## Behind it (0:40)\nCut on the beat\n\n## Next (0:15)\n\n## End card (0:05)\n\"Wishlist it now on Steam\"" }, Tags: { tags: [`from:${done}`] } });
	await make("studio.template", { Title: { text: "Store trailer" }, Text: { markdown: "## Mood (0:10)\nNo voice\n\n## Gameplay (0:25)\nMusic drop at 0:20\n\n## Boss (0:12)\n\n## Title (0:06)\n≤ 6 words on screen\n\n## Wishlist (0:07)" }, Tags: { tags: [] } });
	await make("studio.template", { Title: { text: "Funny bug short" }, Text: { markdown: "## Setup (0:04)\n9:16\n\n## It breaks (0:05)\nCaption on top\n\n## Replay (0:04)\nSFX sting\n\n## \"Fixed\" (0:02)" }, Tags: { tags: [] } });
	await call(apiUrl, origin, `${ws}/entities/${video}/components/Tags`, { method: "PATCH", json: { data: { tags: ["devlog", `template:${devlog}`, ...project] } }, cookie: cookies.alex });

	const clip = async (title: string, file: string, length: string | null, source: Record<string, unknown>, tags: string[], used: string[] = [], note?: string) => {
		const id = await make("studio.clip", { Title: { text: title }, Files: { paths: [file] }, Source: source, Tags: { tags: [...tags, ...(length ? [`length:${length}`] : [])] }, ...(used.length ? { UsedIn: { places: used.map((key) => ({ key, as: "live", at })) } } : {}), ...(note ? { Text: { markdown: note } } : {}) });
		for (const key of used) {
			const outputTagsOf = outputTags.get(key);
			if (!outputTagsOf) continue;
			outputTagsOf.push(`clip:${id}`);
			await call(apiUrl, origin, `${ws}/entities/${key}/components/Tags`, { method: "PATCH", json: { data: { tags: outputTagsOf } }, cookie: cookies.alex });
		}
		return id;
	};
	await clip("Bulk select and Undo", "studio/clips/bulk-select-undo.mp4", "0:08", { build: "v0.9.0", commit: "4f2a9c1e", captured_by: "the agent", recipe: "Select 40 assets, Delete, Undo", project_id: container?.id }, ["ui", ...project], [master]);
	await clip("Asset grid", "studio/clips/grid-old.mp4", "0:04", { build: "v0.8.2", commit: "e03b7712", captured_by: "Hannah", recipe: "capture/grid_scroll.ts · seed 1142" }, ["ui", "older than v0.9.0"], [short], "Shows the old toolbar; v0.9 moved Delete into the selection bar.");
	await clip("Folder open, before", "studio/clips/folder-before.mp4", "0:05", { build: "v0.8.2", commit: "77c01d9e", captured_by: "the agent", recipe: "Open /textures with 2,000 files" }, ["perf"]);
	await clip("Folder open, after", "studio/clips/folder-after.mp4", "0:03", { build: "v0.9.0", commit: "b81d03aa", captured_by: "the agent", recipe: "Open /textures with 2,000 files" }, ["perf"]);
	await clip("Importer drag and drop", "studio/clips/importer.mp4", "0:06", { build: "v0.9.0", commit: "c4e8a210", captured_by: "the agent" }, ["ui"]);
	await clip("Title card", "studio/clips/title-card.mp4", "0:03", {}, ["graphics"]);
	await clip("Logo, end card", "studio/graphics/logo-end.png", null, {}, ["graphic"]);
	await clip("Upbeat loop", "studio/music/upbeat-loop.mp3", "1:12", { captured_by: "Hannah" }, ["music", "licensed"], [master]);
	await clip("Calm piano", "studio/music/calm-piano.mp3", "2:05", {}, ["music"]);

	const phrase = (text: string, tags: string[], takes: string[], length: string, from: string, used = 0, until?: string) =>
		make("studio.phrase", { Title: { text }, Files: { paths: takes.map((t) => `studio/voice/${t}.wav`) }, Tags: { tags: [...tags, `length:${length}`] }, Text: { markdown: from }, ...(used ? { UsedIn: { places: Array.from({ length: used }, (_, i) => ({ key: i ? `studio:past-${i}` : video, as: "live", at })) } } : {}), ...(until ? { Due: { on: until } } : {}) });
	await phrase("Wishlist it now on Steam", ["call to action"], ["wishlist-calm", "wishlist-upbeat", "wishlist-short"], "1.6 s", "Best take from Devlog #11 · also in 3 other videos", 7);
	await phrase("Link's in the description", ["call to action"], ["link-a", "link-b"], "1.2 s", "From Devlog #10", 4);
	await phrase("Play the demo, it's free during Next Fest", ["call to action"], ["demo-a"], "2.4 s", "Recorded for the launch trailer", 0, "2027-02-16");
	await phrase("Hey, it's Henrik. Back with another devlog", ["opener"], ["hey-a", "hey-b", "hey-c"], "2.1 s", "From Devlog #9–#11", 3);
	await phrase("See you next time", ["sign-off"], ["see-you-a"], "1.1 s", "From Devlog #11", 3);
	await phrase("Out now in early access", ["launch"], ["out-now-a"], "1.4 s", "Recorded ahead of launch");
}
