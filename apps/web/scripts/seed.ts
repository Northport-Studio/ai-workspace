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
	await call(apiUrl, origin, `${ws}/mods/studio/kv/brief?scope=org`, { method: "PUT", json: { value: "## Look\n\nInter for titles, the logo's teal for accents, dark backgrounds.\n\n## End card\n\nLogo, \"Wishlist on Steam\", 3 seconds.\n\n## Voice\n\nWarm and short. No hype words." }, cookie: cookies.alex });

	await make("studio.showcase", { Title: { text: "Bulk select with Undo" }, Status: status("new", "New", "info"), Text: { markdown: "Select forty assets, delete them, and get them all back with one Undo. A 10-second clip that sells it." }, Files: { paths: ["studio/clips/bulk-select-undo.mp4"] }, Source: { build: "v0.9.0", commit: "4f2a9c1e", captured_by: "Agent", project_id: container?.id }, Tags: { tags: ["kind:feature", ...project] } });
	await make("studio.showcase", { Title: { text: "Folders load twice as fast" }, Status: status("new", "New", "info"), Text: { markdown: "Opening a folder of 2,000 assets went from 1.8 s to 0.8 s. Side by side, before and after." }, Source: { build: "v0.9.0", commit: "b81d03aa" }, Tags: { tags: ["kind:improvement"] } });

	const video = await make("studio.video", { Title: { text: "Devlog #12: bulk select" }, Status: status("drafting", "Drafting", "info"), Text: { markdown: "## Hook (0:03)\nForty assets gone in one click.\n\n## The feature (0:20)\nstudio/clips/grid-old.mp4\nSelect, delete, Undo.\n\n## Call to action (0:05)\n\"Wishlist it now on Steam\"" }, Tags: { tags: ["devlog", ...project] } });
	const link = { service: "studio", externalId: video };
	const master = await make("studio.output", { Title: { text: "Master 16:9" }, Status: status("follows", "Follows master", "success"), Tags: { tags: ["format:16:9"] }, Link: link });
	const short = await make("studio.output", { Title: { text: "Short 9:16" }, Status: status("needs a look", "Needs a look", "warning"), Text: { markdown: "“Asset grid” is v0.8.2; the newest build is v0.9.0" }, Tags: { tags: ["format:9:16"] }, Link: link });
	await make("studio.output", { Title: { text: "Square 1:1" }, Status: status("adjusted", "Adjusted", "info"), Tags: { tags: ["format:1:1"] }, Link: link });

	await make("studio.template", { Title: { text: "Devlog" }, Text: { markdown: "## Hook (0:03)\n\n## The feature (0:20)\n\n## Call to action (0:05)\n\"Wishlist it now on Steam\"" }, Tags: { tags: [`from:${video}`] } });

	await make("studio.clip", { Title: { text: "Bulk select and Undo" }, Files: { paths: ["studio/clips/bulk-select-undo.mp4"] }, Source: { build: "v0.9.0", commit: "4f2a9c1e", captured_by: "Agent", recipe: "Select 40 assets, Delete, Undo", project_id: container?.id }, Tags: { tags: ["ui", ...project] }, UsedIn: { places: [{ key: master, as: "live", at: "2026-12-01T10:00:00.000Z" }] } });
	await make("studio.clip", { Title: { text: "Asset grid" }, Files: { paths: ["studio/clips/grid-old.mp4"] }, Source: { build: "v0.8.2", commit: "e03b7712", captured_by: "Hannah", recipe: "Scroll the grid from the top" }, Tags: { tags: ["ui", "older than v0.9.0"] }, UsedIn: { places: [{ key: short, as: "live", at: "2026-12-01T10:00:00.000Z" }, { key: video, as: "live", at: "2026-12-01T10:00:00.000Z" }] } });

	const phrase = { Title: { text: "Wishlist it now on Steam" }, Files: { paths: ["studio/voice/wishlist-1.wav", "studio/voice/wishlist-2.wav", "studio/voice/wishlist-3.wav"] }, Tags: { tags: ["call to action"] }, UsedIn: { places: [{ key: video, as: "live", at: "2026-12-01T10:00:00.000Z" }, { key: "studio:devlog-11", as: "live", at: "2026-12-01T10:00:00.000Z" }] } };
	await make("studio.phrase", { ...phrase, Due: { on: "2027-03-31" } });
	await make("studio.phrase", { Title: { text: "Out now in early access" }, Files: { paths: ["studio/voice/out-now-1.wav"] }, Tags: { tags: ["launch"] } });
}
