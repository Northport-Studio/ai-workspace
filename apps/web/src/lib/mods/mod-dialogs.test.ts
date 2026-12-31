import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import "#lib/testing/runes.ts";
import type * as AddModule from "./add-from-github.svelte.ts";
import type * as PublishModule from "./publish-mod.svelte.ts";
import type * as ReportModule from "./report-broken.svelte.ts";
import type * as HooksModule from "./mod-webhooks.svelte.ts";

/*
 * The systems behind the Mods pages' dialogs and sections, which the components only draw: what Add from GitHub ticks
 * and installs, what Publish starts from and checks, what Report broken sends, and a webhook's calls opened and shut.
 * The API is faked: each call is kept, and answered from `answers` by its path.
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

let AddFromGitHubState: typeof AddModule.AddFromGitHubState;
let isRepo: typeof AddModule.isRepo;
let PublishModState: typeof PublishModule.PublishModState;
let ReportBrokenState: typeof ReportModule.ReportBrokenState;
let ModWebhooksState: typeof HooksModule.ModWebhooksState;
beforeAll(async () => {
	({ AddFromGitHubState, isRepo } = await import("./add-from-github.svelte.ts"));
	({ PublishModState } = await import("./publish-mod.svelte.ts"));
	({ ReportBrokenState } = await import("./report-broken.svelte.ts"));
	({ ModWebhooksState } = await import("./mod-webhooks.svelte.ts"));
});
beforeEach(() => {
	calls.length = 0;
	shown.length = 0;
	answers = {};
});

const mod = (path: string, extra: Record<string, unknown> = {}) => ({ id: path, path, name: path, version: "1.0.0", description: "", adds: { entities: [], actions: [], systems: [] }, needs: [], missing: [], problems: [], installed: null, runs: true, ...extra });

describe("Add from GitHub", () => {
	test("owner/repo is opened, anything else searched", () => {
		expect(isRepo(" acme/mods ")).toBe(true);
		expect(isRepo("acme")).toBe(false);
		expect(isRepo("acme/mods/x")).toBe(false);
	});

	test("opening a repo ticks the mods that can be installed, and installing sends them for whom was picked", async () => {
		answers["POST /v1/workspaces/{ws}/mod-repos/inspect"] = { repo: "acme/mods", ref: "main", sha: "abcdef1234", mods: [mod("a"), mod("b", { installed: "1.0.0" }), mod("c", { missing: ["x"] }), mod("d")] };
		answers["POST /v1/workspaces/{ws}/mod-repos/install"] = { installed: ["a"], lock: { written: true } };
		const add = new AddFromGitHubState("ws_1");
		await add.inspect("acme/mods");
		expect(add.picked).toEqual(["a", "d"]);
		add.toggle("d", false);
		add.forWhom = "me";
		expect(await add.install()).toBe(true);
		expect(calls.at(-1)?.body).toEqual({ repo: "acme/mods", ref: "main", mods: ["a"], for: "me", without: [] });
		expect(shown.at(-1)).toBe("Installed a. .yard/mods.lock is written.");
		add.back();
		expect(add.repo).toBeNull();
	});

	test("an install that fails keeps the dialog open", async () => {
		answers["POST /v1/workspaces/{ws}/mod-repos/inspect"] = { repo: "acme/mods", ref: "main", sha: "abcdef1234", mods: [mod("a")] };
		const add = new AddFromGitHubState("ws_1");
		await add.inspect("acme/mods");
		expect(await add.install()).toBe(false);
		expect(add.busy).toBeNull();
	});
});

describe("Publish", () => {
	test("a mod from GitHub starts from where it came from and is checked straight away", async () => {
		answers["POST /v1/workspaces/{ws}/mods/{mod}/publish/plan"] = { version: "1.1.0", bump: "minor", changelog: "New view", problems: [], warnings: [] };
		const publish = new PublishModState("ws_1", { id: "crm", name: "CRM", origin: { repo: "acme/mods", path: "mods/crm", ref: "main", sha: "x" } } as never);
		expect(publish.repo).toBe("acme/mods");
		expect(publish.folder).toBe("mods/crm");
		await Promise.resolve();
		await new Promise((r) => setTimeout(r, 0));
		expect(publish.plan?.version).toBe("1.1.0");
		expect(publish.version).toBe("1.1.0");
		expect(publish.changelog).toBe("New view");
		publish.setRepo("acme/other");
		expect(publish.plan).toBeNull();
	});

	test("a mod made here waits for Check, and a repo must be owner/repo", () => {
		const publish = new PublishModState("ws_1", { id: "crm", name: "CRM", origin: null } as never);
		expect(calls).toEqual([]);
		expect(publish.folder).toBe("mods/crm");
		expect(publish.valid).toBe(false);
		publish.setRepo("acme/mods");
		expect(publish.valid).toBe(true);
	});
});

describe("Report broken", () => {
	test("sends what was broken with the note, when there is one", async () => {
		answers["POST /v1/workspaces/{ws}/mods/{mod}/report"] = { diagnosis: { cause: "unknown", title: "", detail: "", fixes: [] }, prompt: "p", context: "c" };
		const report = new ReportBrokenState("ws_1", "crm", { webhook: "wh_1" });
		await report.send();
		expect(calls.at(-1)?.body).toEqual({ webhook: "wh_1" });
		report.note = "  it stopped  ";
		await report.send();
		expect(calls.at(-1)?.body).toEqual({ webhook: "wh_1", note: "it stopped" });
		expect(report.report?.prompt).toBe("p");
	});
});

describe("Webhooks", () => {
	test("opening a webhook loads its calls; opening it again shuts it", async () => {
		answers["GET /v1/workspaces/{ws}/mods/{mod}/webhooks/{hook}/events"] = { events: [{ id: "ev_1" }] };
		const hooks = new ModWebhooksState("ws_1", "crm");
		hooks.toggle("wh_1");
		expect(hooks.open).toBe("wh_1");
		await new Promise((r) => setTimeout(r, 0));
		expect(hooks.events.wh_1?.map((e) => e.id)).toEqual(["ev_1"]);
		hooks.toggle("wh_1");
		expect(hooks.open).toBeNull();
		hooks.toggleRotate("wh_1");
		expect(hooks.rotating).toBe("wh_1");
	});
});
