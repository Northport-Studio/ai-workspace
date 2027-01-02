import { afterAll, describe, expect, test } from "bun:test";
import { FOLDED_MODS, type FoldedMod } from "./mod/fold.ts";
import { foldedModRedirect, itemTab, REDIRECT_ROWS, type RedirectLookups, type RedirectRowId, resolveRedirect, rewriteTaskRefs, taskRefItem } from "./redirects.ts";

const lookups: RedirectLookups = {
	projectKey: async (ws) => ({ main: "ACME", old: "OLD" })[ws] ?? null,
	itemRef: async (ws, of) => {
		if ("container" in of) return ws === "main" && of.container === "fix-login" ? "ACME-12" : null;
		return of.task === "tsk_1" ? "ACME-7" : null;
	},
	docSlug: async (_ws, doc) => (doc === "doc_1" ? "launch-plan" : null),
	prototypeSlug: async (_ws, block) => (block === "blk_1" ? "onboarding" : null),
	runAutomation: async (_ws, run) => (run === "run_1" ? "nightly" : null),
};

const covered = new Set<RedirectRowId>();

/** Expects `url` to go to `href` by `row`. */
async function goes(url: string, href: string, row: RedirectRowId) {
	const u = new URL(url, "https://yard.test");
	const found = await resolveRedirect("north", u.pathname, u.search, lookups);
	expect(found?.href).toBe(href);
	expect(found?.row).toBe(row);
	covered.add(row);
}

async function stays(url: string) {
	const u = new URL(url, "https://yard.test");
	expect(await resolveRedirect("north", u.pathname, u.search, lookups)).toBeNull();
}

describe("redirects (DM40)", () => {
	test("ws-home: a workspace is its project", () => goes("/north/w/main", "/north/ACME", "ws-home"));
	test("ws-chat: a workspace's chat is the org's", async () => {
		await goes("/north/w/main/chat?id=cht_1", "/north/chat/agent/cht_1", "ws-chat");
		await goes("/north/w/main/chat", "/north/chat?project=ACME", "ws-chat");
	});
	test("container: a project container is its item, its tab kept or folded", async () => {
		await goes("/north/w/main/c/fix-login", "/north/ACME/items/ACME-12", "container");
		await goes("/north/w/main/c/fix-login/overview", "/north/ACME/items/ACME-12", "container");
		await goes("/north/w/main/c/fix-login/git", "/north/ACME/items/ACME-12?tab=changes", "container");
		await goes("/north/w/main/c/fix-login/ports", "/north/ACME/items/ACME-12?tab=preview", "container");
		await goes("/north/w/main/c/fix-login/sheet", "/north/ACME/items/ACME-12", "container");
		await goes("/north/w/main/c/fix-login/talk", "/north/ACME/items/ACME-12", "container");
		await goes("/north/w/main/c/fix-login?tab=progress", "/north/ACME/items/ACME-12?tab=plan", "container");
		await goes("/north/w/main/c/fix-login/spec", "/north/ACME/items/ACME-12?tab=plan", "container");
		await goes("/north/w/main/c/fix-login/attached", "/north/ACME/items/ACME-12?tab=context", "container");
		await goes("/north/w/main/c/fix-login/mod:board", "/north/ACME/items/ACME-12?tab=mod%3Aboard", "container");
		// A container that has no item yet keeps its page.
		await stays("/north/w/main/c/not-moved");
		expect(itemTab("talk")).toBeNull();
		expect(itemTab("nonsense")).toBeUndefined();
	});
	test("plan: a task is its item, a cycle a milestone filter", async () => {
		await goes("/north/w/main/plan?task=tsk_1", "/north/ACME/items/ACME-7", "plan");
		await goes("/north/w/main/plan?cycle=cyc_1", "/north/ACME/items?milestone=cyc_1", "plan");
		await goes("/north/w/main/plan", "/north/ACME/items", "plan");
		// An old task number is the item's number, with no lookup.
		await goes("/north/w/main/plan?task=T-42", "/north/ACME/items/ACME-42", "plan");
	});
	test("T-42: an old task number is KEY-n", () => {
		expect(taskRefItem("T-42", "ACME")).toBe("ACME-42");
		expect(taskRefItem("t-007", "ACME")).toBe("ACME-7");
		expect(taskRefItem("tsk_1", "ACME")).toBeNull();
		expect(rewriteTaskRefs("Fixes T-42 and (T-7); not AT-3 or T-x", "ACME")).toBe("Fixes ACME-42 and (ACME-7); not AT-3 or T-x");
	});
	test("folded-mod: a folded mod's pages land on the app it folded into (O59)", async () => {
		await goes("/north/w/main/mods/plan", "/north/ACME/items", "folded-mod");
		await goes("/north/w/main/mods/everything/settings", "/north/ACME/files", "folded-mod");
		await goes("/north/w/main/health-checks", "/north/ACME/automations", "folded-mod");
		await goes("/north/ACME/mods/tickets", "/north/ACME/items", "folded-mod");
		await goes("/north/ACME/mods/hosting", "/north/ACME/apps", "folded-mod");
		await goes("/north/w/main/mods/docs", "/north/ACME/docs", "folded-mod");
	});

	test("every folded mod: its id, its mods page and its old nav page all land on the app it folded into (O35)", async () => {
		// Each folded mod's `mod.json` nav page, as the old sidebar linked it.
		const navPages: Record<FoldedMod, string | null> = { tickets: "tickets", plan: "plan", "health-checks": "monitors", actions: "actions", docs: "docs", prototypes: "prototypes", hosting: "apps", running: "running", everything: "everything" };
		for (const [id, fold] of Object.entries(FOLDED_MODS) as [FoldedMod, (typeof FOLDED_MODS)[FoldedMod]][]) {
			const app = `/north/ACME/${fold.into}`;
			for (const url of [`/north/w/main/mods/${id}`, `/north/ACME/mods/${id}`, `/north/w/main/${navPages[id] ?? id}`]) {
				const u = new URL(url, "https://yard.test");
				const found = await resolveRedirect("north", u.pathname, u.search, lookups);
				expect(found?.place).toBe(fold.into);
				expect(found?.href.startsWith(app)).toBe(true);
			}
		}
	});

	test("docs-mod: the folded Docs mod's page of one doc lands on that doc (A36)", async () => {
		await goes("/north/w/main/mods/docs/doc_1", "/north/ACME/docs/launch-plan", "docs-mod");
		await goes("/north/w/main/mods/docs?doc=doc_1&comment=th_1", "/north/ACME/docs/launch-plan?comment=th_1", "docs-mod");
		await goes("/north/ACME/mods/docs/launch-plan", "/north/ACME/docs/launch-plan", "docs-mod");
		// A mod that stays a mod keeps its page.
		await stays("/north/ACME/mods/jira");
		expect(foldedModRedirect("north", "ACME", "jira")).toBeNull();
	});
	test("tickets: the items list", () => goes("/north/w/main/tickets", "/north/ACME/items", "tickets"));
	test("projects: the items list, closed ones done", async () => {
		await goes("/north/w/main/projects", "/north/ACME/items", "projects");
		await goes("/north/w/main/projects?closed=1", "/north/ACME/items?status=done", "projects");
	});
	test("removed-app: Calendar, Studio and Canvas open the project's home, in every shape their addresses had", async () => {
		for (const old of ["calendar", "calendar/2026-10", "studio", "studio/ep_1", "canvas", "canvas/sht_1", "mods/calendar", "mods/studio/settings"]) {
			await goes(`/north/ACME/${old}`, "/north/ACME", "removed-app");
			await goes(`/north/all/${old}`, "/north/all", "removed-app");
			await goes(`/north/w/main/${old}`, "/north/ACME", "removed-app");
		}
		await goes("/north/w/main/canvases", "/north/ACME", "removed-app");
		await goes("/north/w/main/canvases/sht_1", "/north/ACME", "removed-app");
	});
	test("doc: a doc by its slug, the comment kept", () => goes("/north/w/main/docs/doc_1?sheet=sht_1&comment=c9", "/north/ACME/docs/launch-plan?comment=c9", "doc"));
	test("inbox: the org's inbox for the project, its params kept", () => goes("/north/w/main/inbox?t=th1&m=m2", "/north/inbox?project=ACME&t=th1&m=m2", "inbox"));
	test("pinned: the org's Pinned page", () => goes("/north/w/main/pinned", "/north/pinned", "pinned"));
	test("repos: under .yard/repos in Files", async () => {
		await goes("/north/w/main/repos", "/north/ACME/files/.yard/repos", "repos");
		await goes("/north/w/main/repos/web", "/north/ACME/files/.yard/repos/web", "repos");
		await goes("/north/w/main/repos/web?ref=dev", "/north/ACME/files/.yard/repos/web?ref=dev", "repos");
		await goes("/north/w/main/repos/web/file?path=src/app.ts&at=main&line=12", "/north/ACME/files/.yard/repos/web/src/app.ts?edit&ref=main#L12", "repos");
		await goes("/north/w/main/repos/web/file?path=src/app.ts", "/north/ACME/files/.yard/repos/web/src/app.ts?edit", "repos");
	});
	test("history: Files' history", async () => {
		await goes("/north/w/main/history", "/north/ACME/files/~history", "history");
		await goes("/north/w/main/git", "/north/ACME/files/~history", "history");
	});
	test("conflicts: Files' conflicts", () => goes("/north/w/main/conflicts?id=cf1", "/north/ACME/files/~conflicts?id=cf1", "conflicts"));
	test("computers: Settings › Machines", () => goes("/north/w/main/computers?computer=rn1", "/north/settings/machines?machine=rn1", "computers"));
	test("accounts: Settings › Agents", () => goes("/north/w/main/accounts", "/north/settings/agents", "accounts"));
	test("mods: under the project", () => goes("/north/w/main/mods/board/settings", "/north/ACME/mods/board/settings", "mods"));
	test("actions: automations", async () => {
		await goes("/north/w/main/actions", "/north/ACME/automations", "actions");
		await goes("/north/w/main/actions/deploy", "/north/ACME/automations/deploy", "actions");
		await goes("/north/w/main/actions/deploy/edit", "/north/ACME/automations/deploy?tab=steps", "actions");
		await goes("/north/w/main/actions/deploy/runs/r1", "/north/ACME/automations/deploy/runs/r1", "actions");
	});
	test("monitors: flows and crons are automations, incidents and status pages under them (A77)", async () => {
		await goes("/north/w/main/monitors/flows/nightly", "/north/ACME/automations/nightly", "monitors");
		await goes("/north/w/main/monitors/flows/nightly/edit", "/north/ACME/automations/nightly?tab=steps", "monitors");
		await goes("/north/w/main/monitors/cron/backup", "/north/ACME/automations/backup", "monitors");
		await goes("/north/w/main/monitors/incidents/inc1", "/north/ACME/automations/incidents/inc1", "monitors");
		await goes("/north/w/main/monitors/status/sp1", "/north/ACME/automations/status-pages/sp1", "monitors");
		await goes("/north/w/main/monitors/runs/run_1", "/north/ACME/automations/nightly/runs/run_1", "monitors");
		await stays("/north/w/main/monitors/runs/run_unknown");
		await goes("/north/w/main/monitors", "/north/ACME/automations/checks", "monitors");
	});
	test("insights: the insights mod's pages", async () => {
		await goes("/north/w/main/insights", "/north/ACME/insights", "insights");
		await goes("/north/w/main/monitors/insights/in1", "/north/ACME/insights/in1", "insights");
	});
	test("everything: Files, the folder in the path", async () => {
		await goes("/north/w/main/everything?kind=doc&q=plan&dir=src/app", "/north/ACME/files/src/app?kind=doc&q=plan", "everything");
		await goes("/north/w/main/everything?q=plan", "/north/ACME/files?q=plan", "everything");
	});
	test("apps: the project's apps", () => goes("/north/w/main/apps", "/north/ACME/apps", "apps"));
	test("prototypes: by slug, the screen kept", async () => {
		await goes("/north/w/main/prototypes/blk_1?screen=2&sheet=sht_1", "/north/ACME/prototypes/onboarding?screen=2", "prototypes");
		await goes("/north/w/main/prototypes", "/north/ACME/prototypes", "prototypes");
	});
	test("running: runs", () => goes("/north/w/main/running", "/north/ACME/runs/running", "running"));
	test("terminal: Files with the Terminal panel", () => goes("/north/w/main/terminal", "/north/ACME/files?terminal", "terminal"));
	test("files: Files, uploads a folder of it", async () => {
		await goes("/north/w/main/files", "/north/ACME/files", "files");
		await goes("/north/w/main/uploads", "/north/ACME/files/uploads", "files");
		await goes("/north/w/main/b/brd1/uploads/x", "/north/ACME/files/uploads", "files");
	});
	test("search: Files with the query", () => goes("/north/w/main/search?q=login", "/north/ACME/files?q=login", "search"));
	test("mod-page: a mod's page under the project", async () => {
		await goes("/north/w/main/crm/contacts", "/north/ACME/crm/contacts", "mod-page");
		await goes("/north/w/main/feedback/f1", "/north/ACME/feedback/f1", "mod-page");
		await goes("/north/w/main/settings/processes", "/north/ACME/settings/processes", "settings-project");
	});
	test("org-runners: Settings › Machines", () => goes("/north/runners", "/north/settings/machines", "org-runners"));
	test("org-hosters: Settings › Machines, hosting", () => goes("/north/hosters", "/north/settings/machines?tab=hosting", "org-hosters"));
	test("org-project: /p/<key> is the scope", () => goes("/north/p/acme/items", "/north/ACME/items", "org-project"));
	test("org-item: /i/<KEY-n> is the item", () => goes("/north/i/ACME-3", "/north/ACME/items/ACME-3", "org-item"));
	test("dialog-settings: a workspace's settings dialog", () => goes("/north/w/main?settings=members", "/north/settings/projects?project=ACME&tab=members", "dialog-settings"));
	test("dialog-org-settings: the org's settings dialog", async () => {
		await goes("/north/w/main/files?org-settings=members", "/north/settings/members", "dialog-org-settings");
		await goes("/north?org-settings=", "/north/settings/general", "dialog-org-settings");
	});
	test("dialog-github: connect repositories", async () => {
		// A workspace's dialog: its project's Repos (O's table, Project → Repos); with no project, the org's GitHub.
		await goes("/north/w/main?connect-repos=1", "/north/ACME/settings/repos", "dialog-github");
		await goes("/north/w/main/files?connect-repos=1", "/north/ACME/settings/repos", "dialog-github");
		await goes("/north/ACME/files?connect-repos=1", "/north/ACME/settings/repos", "dialog-github");
		await goes("/north?connect-repos=1", "/north/settings/github", "dialog-github");
		await goes("/north/w/unknown?connect-repos=1", "/north/settings/github", "dialog-github");
		await goes("/north?github=installed", "/north/settings/github", "dialog-github");
	});
	test("dialog-connect: connect a machine, the dialog asked for even with no workspace", async () => {
		await goes("/north?connect=ws1", "/north/settings/machines?connect=ws1", "dialog-connect");
		await goes("/north/w/main?connect", "/north/settings/machines?connect", "dialog-connect");
	});
	test("dialog-runners: the runners panel", () => goes("/north/w/main?runners", "/north/settings/machines", "dialog-runners"));
	test("dialog-runner: one runner's settings", async () => {
		await goes("/north?runner=rn1&runner-tab=logs", "/north/settings/machines?machine=rn1&tab=logs", "dialog-runner");
		await goes("/north/w/main?runner=rn1&runner-tab=hosting", "/north/settings/machines?machine=rn1&tab=hosting", "dialog-runner");
		await goes("/north?runner=rn1", "/north/settings/machines?machine=rn1", "dialog-runner");
	});
	test("a landing's own address is not old again", async () => {
		// The pages these rows land on read their query; resolving them again must not move them on.
		await goes("/north/settings/machines?connect", "/north/settings/machines?connect", "dialog-connect");
		await stays("/north/settings/machines?machine=rn1&tab=hosting");
		await stays("/north/ACME/files/~conflicts?id=cf1");
		await stays("/north/ACME/files?terminal");
		await stays("/north/ACME/files/src/app?kind=doc&q=plan");
		await stays("/north/pinned");
	});
	test("dialog-account: account settings, AI accounts under Agents", async () => {
		await goes("/north?account=agents", "/north/settings/agents", "dialog-account");
		await goes("/north?account=security", "/north/settings/account?tab=security", "dialog-account");
	});
	test("ref: ?ref=task:<id> resolves through the alias", () => goes("/north/w/main?ref=task:tsk_1", "/north/ACME/items/ACME-7", "ref"));

	test("settings-section: renamed settings sections", async () => {
		await goes("/north/settings/vault", "/north/settings/secrets", "settings-section");
		await goes("/north/settings/repositories?from=email", "/north/settings/github?from=email", "settings-section");
		await goes("/north/settings/email", "/north/settings/notifications", "settings-section");
		await goes("/north/settings/profile", "/north/settings/account", "settings-section");
		await goes("/north/settings/context", "/north/settings/agent-context", "settings-section");
	});
	test("settings-section: a topic that had a You and an Org section has one", async () => {
		for (const [old, now] of [["my-features", "features"], ["personal-mods", "mods"], ["github-accounts", "github"], ["logins", "integrations"], ["personal-api-keys", "api-keys"], ["models", "agents"]]) {
			await goes(`/north/settings/${old}`, `/north/settings/${now}`, "settings-section");
			await stays(`/north/settings/${now}`);
		}
	});
	test("settings-account: an account tab is its own section", async () => {
		await goes("/north/settings/account?tab=security", "/north/settings/security", "settings-account");
		await goes("/north/settings/account?tab=github", "/north/settings/github", "settings-account");
		await goes("/north/settings/account?tab=api-keys", "/north/settings/api-keys", "settings-account");
		await goes("/north/settings/account?tab=integrations", "/north/settings/integrations", "settings-account");
		await goes("/north/settings/account?tab=nonsense", "/north/settings/account", "settings-account");
		await stays("/north/settings/account");
	});
	test("settings-project: a workspace's settings are its project's, under the scope", async () => {
		await goes("/north/settings/projects?project=ACME&tab=runner", "/north/ACME/settings/access", "settings-project");
		await goes("/north/settings/projects?project=ACME&tab=access", "/north/ACME/settings/members", "settings-project");
		await goes("/north/settings/projects?project=ACME&tab=projects", "/north/ACME/settings/items", "settings-project");
		await goes("/north/settings/projects?project=ACME&tab=actions", "/north/ACME/settings/automations", "settings-project");
		await goes("/north/settings/projects?project=acme", "/north/ACME/settings/general", "settings-project");
		await stays("/north/settings/projects");
		await stays("/north/settings/projects?project=not-a-key");
	});
	test("the dialog rows and the settings rows chain to a section", async () => {
		const first = await resolveRedirect("north", "/north/w/main", "?settings=repositories", lookups);
		const url = new URL(first!.href, "https://yard.test");
		expect((await resolveRedirect("north", url.pathname, url.search, lookups))?.href).toBe("/north/ACME/settings/repos");
	});

	test("what is not an old address stays", async () => {
		await stays("/north/settings");
		await stays("/north/settings/general");
		await stays("/north/settings/billing");
		await stays("/north/settings/secrets");
		await stays("/north");
		await stays("/north/ACME/items");
		await stays("/north/settings/members");
		await stays("/other/w/main");
		// A workspace without a key yet keeps its pages.
		await stays("/north/w/nokey/files");
	});

	afterAll(() => {
		// Every row has a test.
		expect([...REDIRECT_ROWS].filter((r) => !covered.has(r))).toEqual([]);
	});
});
