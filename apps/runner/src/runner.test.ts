import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { git, gitRepo, startFakeS3, tempDir, type FakeS3 } from "@yard/shared/testing";
import { containerDir, repoDir, worktreeDir } from "./fs/layout.ts";
import { createTestRunner, type TestRunner } from "./testing/harness.ts";

const WS = "ws_aaaaaaaaaaaaaaaaaaaaaaaaaa";
const ORG = "org_bbbbbbbbbbbbbbbbbbbbbbbbbb";
const root = { workspaceId: WS, scope: "workspace" as const };
const author = { name: "Alex Kim", email: "alex@northport.dev" };
/** A fake bucket's URL for `path`, signed as the API signs one (the fake does not check the signature). */
const signedUrl = (s3: FakeS3, path: string) => `${s3.url}/${s3.bucket}/${path}?X-Amz-Date=${new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "")}&X-Amz-Expires=600&X-Amz-Signature=test`;

let t: TestRunner;
let home: string;

beforeAll(async () => {
	t = createTestRunner();
	const account = await t.call("workspace.provision", { workspaceId: WS, orgId: ORG });
	home = account.home;
});
afterAll(() => t.stop());

describe("workspace provisioning", () => {
	test("creates the home layout and a history repo that only tracks workspace files", async () => {
		for (const dir of ["canvas", "uploads", "contexts", ".yard", "repos", ".git"]) expect(existsSync(join(home, dir))).toBe(true);
		const log = await t.call("git.log", { root });
		expect(log.commits.map((c) => c.message)).toEqual(["Workspace created"]);

		// A dotfile and a repo clone in ~ must never be committed; canvas files must.
		writeFileSync(join(home, ".bash_history"), "secret command");
		mkdirSync(join(home, "repos", "atlas"), { recursive: true });
		writeFileSync(join(home, "repos", "atlas", "x.txt"), "x");
		await t.call("fs.write", { root, path: "canvas/note.md", content: "# Bulk select" });
		const commit = await t.call("git.commit", { root, message: "Added note", author });
		expect(commit.sha).toMatch(/^[0-9a-f]{40}$/);
		const files = await t.call("git.diffFiles", { root, target: commit.sha! });
		expect(files.files.map((f) => f.path)).toEqual(["canvas/note.md"]);
		const head = (await t.call("git.log", { root, limit: 1 })).commits[0]!;
		expect(head).toMatchObject({ message: "Added note", author: "Alex Kim", email: "alex@northport.dev" });
	});

	test("provisioning again is a no-op and an unknown workspace is refused", async () => {
		const again = await t.call("workspace.provision", { workspaceId: WS, orgId: ORG });
		expect(again.home).toBe(home);
		expect((await t.call("git.log", { root })).commits.length).toBe(2);
		expect(readFileSync(join(home, ".git", "info", "exclude"), "utf8")).toContain("!/canvas");
		expect(t.call("fs.read", { root: { workspaceId: "ws_other", scope: "workspace" }, path: "canvas/note.md" })).rejects.toThrow(/not on this computer/);
	});
});

describe("link previews", () => {
	test("a page is read from inside the box; things that are not web pages are refused", async () => {
		const site = Bun.serve({
			port: 0,
			fetch(req) {
				const path = new URL(req.url).pathname;
				if (path === "/data.json") return Response.json({ not: "a page" });
				if (path === "/private") return new Response("<title>Private</title>", { headers: { "content-type": "text/html", "x-frame-options": "DENY" } });
				return new Response('<html><head><title>Design doc</title><meta property="og:description" content="How bulk select works"><meta property="og:image" content="/card.png"></head></html>', { headers: { "content-type": "text/html; charset=utf-8" } });
			},
		});
		try {
			const base = `http://127.0.0.1:${site.port}`;
			expect(await t.call("link.preview", { workspaceId: WS, url: `${base}/doc` })).toEqual({ url: `${base}/doc`, title: "Design doc", description: "How bulk select works", image: `${base}/card.png`, site: `127.0.0.1:${site.port}`, frameable: true });
			expect(await t.call("link.preview", { workspaceId: WS, url: `${base}/private` })).toMatchObject({ title: "Private", frameable: false });
			expect(t.call("link.preview", { workspaceId: WS, url: `${base}/data.json` })).rejects.toThrow(/could not be read/);
			expect(t.call("link.preview", { workspaceId: WS, url: "file:///etc/passwd" })).rejects.toThrow(/only web addresses/);
		} finally {
			await site.stop(true);
		}
	}, 30_000);
});

describe("files over RPC", () => {
	test("read, list, move, remove; hostile paths are refused", async () => {
		expect((await t.call("fs.read", { root, path: "canvas/note.md" })).content).toBe("# Bulk select");
		await t.call("fs.move", { root, from: "canvas/note.md", to: "canvas/renamed.md" });
		const listed = await t.call("fs.list", { root, path: "canvas" });
		expect(listed.entries.map((e) => e.path)).toEqual(["canvas/renamed.md"]);

		symlinkSync("/etc", join(home, "canvas", "etc-link"));
		expect(t.call("fs.read", { root, path: "canvas/etc-link/hostname" })).rejects.toThrow(/outside/);
		expect(t.call("fs.read", { root, path: "../../etc/hostname" })).rejects.toThrow();
		expect(t.call("fs.write", { root, path: "canvas/etc-link/planted", content: "x" })).rejects.toThrow();
		// A container slug cannot be used to climb out either.
		expect(t.call("fs.list", { root: { workspaceId: WS, scope: "container", container: "../.." }, path: "" })).rejects.toThrow(/invalid container/);

		await t.call("fs.remove", { root, path: "canvas/etc-link" });
		expect(existsSync("/etc")).toBe(true);
	});

	test("uncommitted changes show up in status and diff, and revert undoes a commit", async () => {
		await t.call("git.commit", { root, message: "Renamed note", author });
		await t.call("fs.write", { root, path: "canvas/todo.md", content: "- [ ] one\n" });
		const status = await t.call("git.status", { root });
		expect(status.dirty).toBeGreaterThan(0);
		const pending = await t.call("git.diffFiles", { root, target: "uncommitted" });
		expect(pending.files.find((f) => f.path === "canvas/todo.md")).toMatchObject({ status: "A", additions: 1 });
		const diff = await t.call("git.diff", { root, target: "uncommitted", path: "canvas/todo.md" });
		expect(diff.diff).toContain("+- [ ] one");
		// New files are read side by side; the whole diff keeps them in path order, as the browser splits it per file.
		for (const n of [1, 2, 3]) await t.call("fs.write", { root, path: `canvas/new-${n}.md`, content: `new ${n}\n` });
		const all = await t.call("git.diff", { root, target: "uncommitted" });
		const order = ["canvas/new-1.md", "canvas/new-2.md", "canvas/new-3.md", "canvas/todo.md"].map((p) => all.diff.indexOf(`diff --git a/${p} b/${p}`));
		expect(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1]!))).toBe(true);
		expect((await t.call("git.diffFiles", { root, target: "uncommitted" })).files.filter((f) => f.path.startsWith("canvas/new-")).map((f) => f.additions)).toEqual([1, 1, 1]);
		for (const n of [1, 2, 3]) await t.call("fs.remove", { root, path: `canvas/new-${n}.md` });

		const { sha } = await t.call("git.commit", { root, message: "Added todo", author });
		await t.call("git.revert", { root, sha: sha!, author });
		expect(existsSync(join(home, "canvas", "todo.md"))).toBe(false);
		expect((await t.call("git.log", { root, limit: 1 })).commits[0]!.message).toContain("Revert");
		expect(t.call("git.revert", { root, sha: "--upload-pack=evil", author })).rejects.toThrow(/invalid commit/);
	});

	test("a range of commits diffs as one change, also from the first commit", async () => {
		const shas: string[] = [];
		for (const n of [1, 2, 3]) {
			await t.call("fs.write", { root, path: `canvas/range-${n}.md`, content: `range ${n}\n` });
			shas.push((await t.call("git.commit", { root, message: `Range ${n}`, author })).sha!);
		}
		const range = `range:${shas[0]!.slice(0, 12)}..${shas[2]}`;
		expect((await t.call("git.diffFiles", { root, target: range })).files.map((f) => f.path)).toEqual(["canvas/range-1.md", "canvas/range-2.md", "canvas/range-3.md"]);
		// Two of them: the first one's change is not in it.
		expect((await t.call("git.diffFiles", { root, target: `range:${shas[1]}..${shas[2]}` })).files.map((f) => f.path)).toEqual(["canvas/range-2.md", "canvas/range-3.md"]);
		const diff = await t.call("git.diff", { root, target: range, path: "canvas/range-2.md" });
		expect(diff.diff).toContain("+range 2");

		// From the first commit of the history: what it added counts, against the empty tree.
		const commits = (await t.call("git.log", { root, limit: 500 })).commits;
		const first = commits[commits.length - 1]!.sha;
		const all = (await t.call("git.diffFiles", { root, target: `range:${first}..${shas[2]}` })).files.map((f) => f.path);
		expect(all).toEqual(expect.arrayContaining(["canvas/range-1.md", "canvas/range-2.md", "canvas/range-3.md"]));
		expect(t.call("git.diffFiles", { root, target: `range:--evil..${shas[2]}` })).rejects.toThrow(/invalid commit/);
	});

	test("the plain diff between a merge base and head lists the files committed since", async () => {
		const start = (await t.call("git.log", { root, limit: 1 })).commits[0]!.sha;
		await t.call("fs.write", { root, path: "canvas/review/fee.ts", content: "export function fee(amount: number) {\n  return amount * 0.03;\n}\n" });
		await t.call("fs.write", { root, path: "canvas/review/notes.md", content: "# Fees\n" });
		await t.call("git.commit", { root, message: "Fees", author });
		const head = (await t.call("git.log", { root, limit: 1 })).commits[0]!.sha;
		const plain = await t.call("git.diffFiles", { root, target: `between:${start}..${head}` });
		expect(plain.files.map((f) => f.path).sort()).toEqual(["canvas/review/fee.ts", "canvas/review/notes.md"]);
		expect(t.call("git.diffFiles", { root, target: `between:--evil..${head}` })).rejects.toThrow(/invalid commit/);
	});
});

describe("repositories and worktrees", () => {
	test("a clone stopped part way (a .git with no branches) is cloned again, not fetched into", async () => {
		const remote = await gitRepo({ bare: true, files: { "README.md": "# atlas\n" }, dir: join(tempDir("yard-remote-"), "partial.git") });
		const account = t.runner.account(WS);
		const spec = await t.runner.boxes.ensure(t.runner.boxes.spec(account, null));
		const primary = repoDir(account, "partial-clone");
		// What a killed `git clone` leaves: the repository and its origin, no refs, no files.
		mkdirSync(primary, { recursive: true });
		await git(primary, "init", "-q", "-b", "trunk");
		await git(primary, "remote", "add", "origin", `file://${remote}`);
		const cloned = await t.runner.gitOps.ensurePrimary(spec, primary, `file://${remote}`, {});
		expect(cloned.defaultBranch).toBe("main");
		expect(cloned.head).toMatch(/^[0-9a-f]{40}$/);
		expect(readFileSync(join(primary, "README.md"), "utf8")).toBe("# atlas\n");
	});

	test("a clone with branches of its own and no remote ones (its projects gone) is kept, not cloned again", async () => {
		const remote = await gitRepo({ bare: true, files: { "README.md": "# atlas\n" }, dir: join(tempDir("yard-remote-"), "kept.git") });
		const account = t.runner.account(WS);
		const spec = await t.runner.boxes.ensure(t.runner.boxes.spec(account, null));
		const primary = repoDir(account, "kept-clone");
		mkdirSync(primary, { recursive: true });
		await git(primary, "init", "-q", "-b", "main");
		await git(primary, "-c", "user.name=t", "-c", "user.email=t@x", "commit", "-q", "--allow-empty", "-m", "local");
		await git(primary, "remote", "add", "origin", `file://${remote}`);
		// Something only this copy has: it must still be there afterwards.
		writeFileSync(join(primary, ".git", "yard-kept"), "x");
		await t.runner.gitOps.ensurePrimary(spec, primary, `file://${remote}`, {});
		expect(existsSync(join(primary, ".git", "yard-kept"))).toBe(true);
	});


	test("clone a primary, add a worktree on ctr/<slug>, commit there, push to the remote", async () => {
		const remote = await gitRepo({ bare: true, files: { "README.md": "# atlas\n" }, dir: join(tempDir("yard-remote-"), "atlas.git") });

		const account = t.runner.account(WS);
		const spec = await t.runner.boxes.ensure(t.runner.boxes.spec(account, null));
		const primary = repoDir(account, "atlas-clone");
		const cloned = await t.runner.gitOps.ensurePrimary(spec, primary, `file://${remote}`, {});
		expect(cloned.defaultBranch).toBe("main");

		mkdirSync(containerDir(account, "bulk-select"), { recursive: true });
		const worktree = worktreeDir(account, "bulk-select", "atlas-clone");
		await t.runner.gitOps.addWorktree(spec, primary, worktree, "ctr/bulk-select", "origin/main");
		const wtRoot = { workspaceId: WS, scope: "worktree" as const, container: "bulk-select", repo: "atlas-clone" };
		expect((await t.call("git.status", { root: wtRoot })).branch).toBe("ctr/bulk-select");

		await t.call("fs.write", { root: wtRoot, path: "src/select.ts", content: "export const x = 1;\n" });
		await t.call("git.commit", { root: wtRoot, message: "Selection state", author });
		const branchDiff = await t.call("git.diffFiles", { root: wtRoot, target: "base:origin/main" });
		expect(branchDiff.files.map((f) => f.path)).toEqual(["src/select.ts"]);
		expect((await t.call("git.files", { root: wtRoot })).files.sort()).toEqual(["README.md", "src/select.ts"]);

		// The container's own directory lists what is really in it — a file an agent left at its root included —
		// and neither the worktree (a root of its own) nor anything a symlink points at.
		const ctrRoot = { workspaceId: WS, scope: "container" as const, container: "bulk-select" };
		writeFileSync(join(containerDir(account, "bulk-select"), "test.md"), "# made by the agent\n");
		mkdirSync(join(containerDir(account, "bulk-select"), "notes", "node_modules"), { recursive: true });
		writeFileSync(join(containerDir(account, "bulk-select"), "notes", "plan.md"), "plan\n");
		writeFileSync(join(containerDir(account, "bulk-select"), "notes", "node_modules", "x.js"), "");
		symlinkSync("/etc", join(containerDir(account, "bulk-select"), "outside"));
		expect((await t.call("git.files", { root: ctrRoot })).files).toEqual(["notes/plan.md", "outside", "test.md"]);
		// The workspace home: its own files, without primary clones or any other checkout below it.
		const wsFiles = (await t.call("git.files", { root: { workspaceId: WS, scope: "workspace" } })).files;
		expect(wsFiles.some((f) => f.startsWith("repos/") || f.startsWith("bulk-select/atlas-clone/"))).toBe(false);

		// The runner that hosts the apps gets the worktree as it is now: a changed file and a new one, not what git ignores; the index is untouched.
		const s3 = startFakeS3();
		try {
			const worktreeFiles = worktreeDir(account, "bulk-select", "atlas-clone");
			writeFileSync(join(worktreeFiles, "README.md"), "# atlas, edited\n");
			writeFileSync(join(worktreeFiles, "new.ts"), "export {};\n");
			writeFileSync(join(worktreeFiles, ".gitignore"), "dist/\n");
			mkdirSync(join(worktreeFiles, "dist"));
			writeFileSync(join(worktreeFiles, "dist", "out.js"), "built");
			const url = signedUrl(s3, "orgs/x/hosted/ctr/atlas.tar.gz");
			const packed = await t.call("container.sourceArchive", { workspaceId: WS, slug: "bulk-select", repo: "atlas-clone", url });
			expect(packed.sha).toMatch(/^[0-9a-f]{40}$/);
			const tar = Bun.gunzipSync(new Uint8Array(s3.objects.get("orgs/x/hosted/ctr/atlas.tar.gz")!));
			const text = new TextDecoder().decode(tar);
			expect(text).toContain("# atlas, edited");
			expect(text).toContain("new.ts");
			expect(text).not.toContain("dist/out.js");
			expect(await git(worktreeFiles, "status", "--porcelain")).toContain("?? new.ts");
			// Nothing changed: the same sha, so hosting does not rebuild.
			expect((await t.call("container.sourceArchive", { workspaceId: WS, slug: "bulk-select", repo: "atlas-clone", url })).sha).toBe(packed.sha);
			expect((await t.call("container.pathsExist", { workspaceId: WS, slug: "bulk-select", repo: "atlas-clone", paths: ["src", "web/Dockerfile", "../../etc"] })).missing).toEqual(["web/Dockerfile", "../../etc"]);
			await git(worktreeFiles, "checkout", "--", "README.md");
			await git(worktreeFiles, "clean", "-fdq");
		} finally {
			s3.stop();
		}

		const pushed = await t.call("git.push", { root: wtRoot, auth: { token: "ghs_not_needed_for_file_remote" }, url: `file://${remote}` });
		expect(pushed.branch).toBe("ctr/bulk-select");
		expect(await git(remote, "log", "-1", "--format=%s", "ctr/bulk-select")).toBe("Selection state");

		// An environment on that branch: the tree of origin/<branch> in the workspace's copy, never its working copy.
		await git(primary, "fetch", "-q", "--prune", "origin");
		const envS3 = startFakeS3();
		try {
			const url = signedUrl(envS3, "orgs/x/hosted/apenv/atlas.tar.gz");
			const packed = await t.call("container.sourceArchive", { workspaceId: WS, slug: null, repo: "atlas-clone", url, branch: "ctr/bulk-select" });
			expect(packed.sha).toBe((await git(primary, "rev-parse", "origin/ctr/bulk-select^{tree}")).trim());
			const text = new TextDecoder().decode(Bun.gunzipSync(new Uint8Array(envS3.objects.get("orgs/x/hosted/apenv/atlas.tar.gz")!)));
			expect(text).toContain("export const x = 1;");
			expect(await git(primary, "status", "--porcelain")).toBe("");
			expect((await git(primary, "rev-parse", "--abbrev-ref", "HEAD")).trim()).toBe("main");
			expect((await t.call("container.pathsExist", { workspaceId: WS, slug: null, repo: "atlas-clone", paths: ["src", "src/select.ts", "web/Dockerfile", "../../etc"], branch: "ctr/bulk-select" })).missing).toEqual(["web/Dockerfile", "../../etc"]);
			expect((await t.call("container.pathsExist", { workspaceId: WS, slug: null, repo: "atlas-clone", paths: ["src"], branch: "gone" })).missing).toEqual(["src"]);
			expect(t.call("container.sourceArchive", { workspaceId: WS, slug: null, repo: "atlas-clone", url, branch: "gone" })).rejects.toThrow(/not on the remote/);
			expect(t.call("container.sourceArchive", { workspaceId: WS, slug: null, repo: "atlas-clone", url, branch: "--upload-pack=touch /tmp/x" })).rejects.toThrow(/Not a branch name/);
			expect(t.call("container.sourceArchive", { workspaceId: WS, slug: null, repo: "atlas-clone", url, branch: "a..b" })).rejects.toThrow(/Not a branch name/);
		} finally {
			envS3.stop();
		}

		await t.runner.gitOps.removeWorktree(spec, primary, worktree, { deleteBranch: "ctr/bulk-select" });
		expect(existsSync(worktree)).toBe(false);
	});
});

describe("bucket sync", () => {
	let s3: FakeS3;
	beforeAll(() => {
		s3 = startFakeS3();
		t.runner.api = {
			emit: () => {},
			call: (async (_method: string, params: { workspaceId: string; items: { path: string }[] }) => ({
				configured: true,
				urls: params.items.map((i) => ({ path: i.path, url: signedUrl(s3, `orgs/${ORG}/workspaces/${params.workspaceId}/${i.path}`) })),
			})) as never,
		};
	});
	afterAll(() => s3.stop());

	const key = (path: string) => `orgs/${ORG}/workspaces/${WS}/${path}`;

	test("uploads changed files, then the manifest last; a second run uploads nothing", async () => {
		await t.call("fs.write", { root, path: "uploads/sketch.png", content: Buffer.from([137, 80, 78, 71]).toString("base64"), encoding: "base64" });
		const first = await t.call("sync.now", { workspaceId: WS });
		expect(first.uploaded).toBeGreaterThan(0);
		expect(s3.puts.at(-1)).toBe(key("manifest.json"));
		expect(s3.objects.has(key("files/uploads/sketch.png"))).toBe(true);
		expect(s3.objects.has(key("files/canvas/renamed.md"))).toBe(true);
		expect(s3.objects.has(key("git/workspace.bundle"))).toBe(true);
		// Neither home dotfiles nor repo clones are mirrored file by file.
		expect([...s3.objects.keys()].some((k) => k.includes(".bash_history") || k.includes("files/repos/"))).toBe(false);
		const manifest = JSON.parse(s3.text(key("manifest.json"))!);
		expect(manifest.files.map((f: { path: string }) => f.path)).toContain("uploads/sketch.png");

		const before = s3.puts.filter((k) => k.includes("/files/")).length;
		await t.call("sync.now", { workspaceId: WS });
		expect(s3.puts.filter((k) => k.includes("/files/")).length).toBe(before);

		await t.call("fs.write", { root, path: "canvas/renamed.md", content: "# Bulk select v2" });
		await t.call("sync.now", { workspaceId: WS });
		const fileUploads = s3.puts.filter((k) => k.includes("/files/")).slice(before);
		expect(fileUploads).toEqual([key("files/canvas/renamed.md")]);
		expect(s3.text(key("files/canvas/renamed.md"))).toBe("# Bulk select v2");
	});

	test("a signed URL lets the runner pull an uploaded file into the workspace", async () => {
		s3.objects.set("orgs/x/uploads/u1/photo.jpg", new Uint8Array([1, 2, 3]));
		const pulled = await t.call("storage.pull", { root, path: "uploads/photo.jpg", url: signedUrl(s3, "orgs/x/uploads/u1/photo.jpg") });
		expect(pulled.size).toBe(3);
		expect([...readFileSync(join(home, "uploads", "photo.jpg"))]).toEqual([1, 2, 3]);
		expect(t.call("storage.pull", { root, path: "../escape.jpg", url: signedUrl(s3, "x") })).rejects.toThrow();
	});
});
