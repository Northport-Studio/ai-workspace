import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import "#lib/testing/runes.ts";
import type * as AddModule from "./add/add-mod.svelte.ts";
import type * as PublishModule from "./publish/publish-page.svelte.ts";

/*
 * The systems behind the Add a mod and Publish pages: the mod shown, needs left out, the lock lines and the install's
 * body; the version cards, the checks sorted into rows, the file tree and where the mod goes. The API is faked: each
 * call is kept, and answered from `answers` by its path.
 */

const calls: { method: string; path: string; body?: unknown }[] = [];
let answers: Record<string, unknown> = {};
const answer = (method: string) => (path: string, init?: { body?: unknown }) => {
	calls.push({ method, path, body: init?.body });
	const data = answers[`${method} ${path}`];
	return Promise.resolve(data === undefined ? { error: { error: "not here" }, response: { ok: false, status: 404 } } : { data, response: { ok: true, status: 200 } });
};
mock.module("#lib/api.ts", () => ({ api: { GET: answer("GET"), POST: answer("POST"), PUT: answer("PUT"), PATCH: answer("PATCH"), DELETE: answer("DELETE") }, ApiRequestError, settle, unwrap }));
const shown: string[] = [];
// The real toasts module stays whole (a mock lasts the whole run, and other files use its other exports); its
// singleton is a real `Toasts` that also keeps each text shown.
const realToasts = { ...(await import("#lib/state/toasts.svelte.ts")) };
class KeptToasts extends realToasts.Toasts {
	override show(...args: Parameters<InstanceType<typeof realToasts.Toasts>["show"]>): string {
		shown.push(args[0]);
		return super.show(...args);
	}
}
mock.module("#lib/state/toasts.svelte.ts", () => ({ ...realToasts, toasts: new KeptToasts() }));

let add: typeof AddModule;
let pub: typeof PublishModule;
beforeAll(async () => {
	add = await import("./add/add-mod.svelte.ts");
	pub = await import("./publish/publish-page.svelte.ts");
});
beforeEach(() => {
	calls.length = 0;
	shown.length = 0;
	answers = {};
});

const repoMod = (path: string, extra: Record<string, unknown> = {}) => ({ id: path, path: `mods/${path}`, name: path, version: "1.0.0", description: "", adds: { entities: [], components: [], systems: [], actions: [], views: [] }, needs: [], missing: [], problems: [], installed: null, runs: true, ...extra });

describe("Add a mod page", () => {
	test("why a mod cannot be ticked", () => {
		expect(add.blockedBecause(repoMod("a") as never)).toBeNull();
		expect(add.blockedBecause(repoMod("a", { installed: "1.0.0" }) as never)).toBe("installed 1.0.0");
		expect(add.blockedBecause(repoMod("a", { runs: false }) as never)).toBe("needs a newer Yard");
		expect(add.blockedBecause(repoMod("a", { missing: ["mod: x"] }) as never)).toBe("needs mod: x");
	});

	test("opening a repo at a ref shows the first ticked mod, previews its lock line, and installs without the needs unticked, for the project", async () => {
		answers["POST /v1/workspaces/{ws}/mod-repos/inspect"] = { repo: "acme/mods", ref: "v2.3.0", sha: "abcdef1234", mods: [repoMod("a", { installed: "1.0.0" }), repoMod("linear", { needs: ["network: api.linear.app", "secret: LINEAR_TOKEN"] })] };
		answers["POST /v1/workspaces/{ws}/mod-repos/install"] = { installed: ["linear"], lock: { entries: [], text: "", written: true } };
		const s = new add.AddModState("ws1", "ctr_1");
		s.query = "acme/mods";
		s.ref = "v2.3.0";
		await s.openTyped();
		expect(calls[0]!.body).toEqual({ repo: "acme/mods", ref: "v2.3.0" });
		expect(s.current?.id).toBe("linear");
		expect(s.lockPreview).toHaveLength(1);
		expect(s.lockPreview[0]).toContain("acme/mods");
		expect(s.lockPreview[0]).toContain("v1.0.0 abcdef1");
		s.keepNeed("network: api.linear.app", false);
		s.keepNeed("network: api.linear.app", false);
		s.forWhom = "project";
		expect(await s.install()).toBe(true);
		expect(calls.at(-1)!.body).toEqual({ repo: "acme/mods", ref: "v2.3.0", mods: ["mods/linear"], for: "project", project: "ctr_1", without: ["network: api.linear.app"] });
		s.keepNeed("network: api.linear.app", true);
		expect(s.without).toEqual([]);
	});

	test("the code link points at the commit, and the installed list keeps only mods from GitHub", async () => {
		answers["POST /v1/workspaces/{ws}/mod-repos/inspect"] = { repo: "acme/mods", ref: "main", sha: "abc", mods: [repoMod("a")] };
		answers["GET /v1/workspaces/{ws}/mods"] = { mods: [{ id: "x", origin: { repo: "acme/mods", path: "mods/x", ref: "main", sha: "s" } }, { id: "y", origin: null }] };
		answers["POST /v1/workspaces/{ws}/mods/{mod}/update"] = { draft: null, conflicts: [] };
		const s = new add.AddModState("ws1");
		await s.inspect("acme/mods");
		expect(s.codeUrl(s.current!)).toBe("https://github.com/acme/mods/tree/abc/mods/a");
		await s.loadInstalled();
		expect(s.installed.map((m) => m.id)).toEqual(["x"]);
		await s.update({ id: "x", name: "X" });
		expect(calls.at(-1)!.path).toBe("/v1/workspaces/{ws}/mods/{mod}/update");
		expect(s.updating).toBeNull();
	});
});

describe("Publish page", () => {
	test("version cards: fix, feature, breaking after a published version; a first release otherwise", () => {
		expect(pub.versionChoices("1.1.0", true).map((c) => c.version)).toEqual(["1.1.1", "1.2.0", "2.0.0"]);
		expect(pub.versionChoices("0.1.0", false).map((c) => [c.version, c.bump])).toEqual([["0.1.0", "first"], ["0.2.0", "minor"], ["1.0.0", "major"]]);
	});

	test("checks are pending before the plan, then sorted into rows by what was found", () => {
		expect(pub.sortChecks(null).every((c) => c.state === "pending")).toBe(true);
		const checks = pub.sortChecks({
			version: "1.2.0",
			bump: "minor",
			changelog: "",
			tag: "x-v1.2.0",
			problems: [{ path: "actions/a.yaml", message: "has a Stripe key: keys belong in the vault" }],
			warnings: [{ path: "README.md", message: "the README has no picture of what the mod shows" }],
		});
		const by = Object.fromEntries(checks.map((c) => [c.id, c.state]));
		expect(by).toEqual({ manifest: "ok", keys: "fail", needs: "ok", version: "ok", readme: "warn" });
		expect(checks[0]!.id).toBe("manifest");
	});

	test("the file tree lists folders before files at each level", () => {
		expect(pub.fileTree(["mod.json", "actions/b.yaml", "README.md", "actions/a.yaml"]).map((r) => `${r.depth}:${r.name}`)).toEqual(["0:actions", "1:a.yaml", "1:b.yaml", "0:mod.json", "0:README.md"]);
	});

	test("where it goes sets the repo, folder and whether the repo is made; the command follows", async () => {
		answers["GET /v1/workspaces/{ws}/mods/{mod}"] = { id: "refunds", name: "Refunds", version: "1.0.0", origin: null, files: { "mod.json": "{}" }, source: "local" };
		const s = new pub.PublishPageState("ws1", "refunds");
		await s.load();
		expect(s.form!.folder).toBe("mods/refunds");
		s.setRepo("beside", "acme/yard-mods");
		expect(s.form!.repo).toBe("acme/yard-mods");
		s.setRepo("new", "acme/yard-refunds");
		expect(s.form!.repo).toBe("acme/yard-mods");
		s.setWhere("new");
		expect([s.form!.repo, s.form!.folder, s.form!.create]).toEqual(["acme/yard-refunds", "", true]);
		s.setPrivate(false);
		s.pickVersion("1.0.0");
		expect(s.command).toBe('yard mod publish refunds --repo acme/yard-refunds --path "" --version 1.0.0');
		answers["POST /v1/workspaces/{ws}/mods/{mod}/publish/plan"] = { version: "1.0.0", bump: "patch", changelog: "- first", tag: "refunds-v1.0.0", problems: [], warnings: [] };
		await s.form!.check();
		expect(calls.at(-1)!.body).toEqual({ repo: "acme/yard-refunds", path: "", create: true, private: false, version: "1.0.0" });
		expect(s.form!.changelog).toBe("- first");
	});
});
