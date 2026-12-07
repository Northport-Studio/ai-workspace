import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { gotoProject, journey } from "./helpers.ts";

/**
 * A mod as its author ships it: the example in `docs/public/mods/examples/pulse/`, put in a project's repo under
 * `.yard/mods/pulse/`. It is on in that project only. Its read action runs a script on the workspace's computer; its
 * write action calls it, asks the person's agent (the stack's scripted one) for a mood against a schema, keeps it in
 * the mod's key–value cache and records a check; the run's log counts the tokens. The box's `yard mod run` runs it
 * too, and the project's Mods tab draws the mod's view (grid, stats, svg, canvas and the mod's own component).
 */
const T = { timeout: 30_000 };
const EXAMPLE = join(import.meta.dir, "../docs/public/mods/examples/pulse");
const SHOTS = process.env.YARD_MOD_SHOTS ?? join(import.meta.dir, "../test-results/screenshots/test-mod");
const NOTES = "Shipped the importer\nThe flaky test is fixed at last\nStill waiting on design review";
const MOOD = { mood: "hopeful", score: 7, why: "Two wins and one wait." };

interface RunResult {
	runId: string;
	status: string;
	result: Record<string, unknown> | null;
	error: string | null;
	steps: { type: string; id: string | null; ok: boolean; note: string | null }[];
	tokens: number;
	inputTokens?: number;
	outputTokens?: number;
}

let e2e: E2E;
let page: Page | undefined;
let ws = "";
let other = "";
const project = () => e2e.seeded.container!;

function filesOf(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? filesOf(join(dir, d.name)) : [join(dir, d.name)]));
}

/**
 * Runs an action as alex; an error response comes back as its status and body instead of throwing. `approved: true`
 * stands for alex's yes: an approval asked for with the same inputs, sent with the run.
 */
async function run(action: string, body: Record<string, unknown>): Promise<{ status: number; json: RunResult & { code?: string } }> {
	const headers = { origin: e2e.baseUrl, cookie: e2e.seeded.cookies.alex, "content-type": "application/json" };
	const { approved, ...rest } = body;
	if (approved) {
		const asked = await fetch(`${e2e.apiUrl}/v1/workspaces/${ws}/mod-actions/${action}/approvals`, { method: "POST", headers, body: JSON.stringify({ with: rest.with, project: rest.project }) });
		rest.approval = ((await asked.json()) as { id: string }).id;
	}
	const res = await fetch(`${e2e.apiUrl}/v1/workspaces/${ws}/mod-actions/${action}/run`, { method: "POST", headers, body: JSON.stringify(rest) });
	return { status: res.status, json: (await res.json()) as RunResult & { code?: string } };
}

beforeAll(async () => {
	e2e = await startE2E();
	ws = e2e.seeded.workspace!.id;
	// The mod's folder, written into the project's checkout of atlas before anything asks about the project's mods.
	for (const path of filesOf(EXAMPLE)) {
		const rel = relative(EXAMPLE, path);
		await e2e.api("alex", `/v1/workspaces/${ws}/fs/file?scope=worktree&container=${project().slug}&repo=atlas&path=${encodeURIComponent(`.yard/mods/pulse/${rel}`)}`, { method: "PUT", json: { content: readFileSync(path, "utf8") } });
	}
	// Another project on the same repo, without the folder.
	const made = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/containers`, { json: { title: "Elsewhere", instructions: "Nothing to do with pulses.", blockIds: [], repos: [{ repoId: e2e.seeded.repos!.atlas!.id, mode: "worktree" }] } });
	other = made.id;
	mkdirSync(SHOTS, { recursive: true });
}, 240_000);
afterAll(() => e2e?.stop());

describe("a project's own mod", () => {
	test("it is on in its project only", async () => {
		// Yard keeps a project's read of `.yard/mods` a while (and follows writes there); Reload (the Mods page's button,
		// `yard mod reload`) reads it again now, so a read from before the files were written does not stand.
		type Listed = { mods: { id: string; source: string; problems?: unknown[] }[] };
		const reloaded = await e2e.api<Listed>("alex", `/v1/workspaces/${ws}/mods/reload?project=${project().id}`, { method: "POST" });
		expect(reloaded.mods.some((m) => m.id === "pulse")).toBe(true);
		const listed = await e2e.api<Listed>("alex", `/v1/workspaces/${ws}/mods?project=${project().id}`);
		expect(listed.mods.find((m) => m.id === "pulse")).toMatchObject({ source: "project", problems: [] });
		const on = (place: string) => e2e.api<{ mods: { id: string; views: unknown[] }[] }>("alex", `/v1/workspaces/${ws}/active-mods${place}`);
		const here = (await on(`?project=${project().id}`)).mods.find((m) => m.id === "pulse");
		expect(here).toBeTruthy();
		expect((await on(`?project=${other}`)).mods.some((m) => m.id === "pulse")).toBe(false);
		expect((await on("")).mods.some((m) => m.id === "pulse")).toBe(false);
		// Its actions run in its project only.
		expect((await run("pulse.count", { with: { notes: "x" }, project: other })).status).toBe(404);
	}, 120_000);

	test("the script step counts on the workspace's computer", async () => {
		const { status, json } = await run("pulse.count", { with: { notes: NOTES }, project: project().id });
		expect(status).toBe(200);
		expect(json.error).toBeNull();
		expect(json.status).toBe("done");
		expect(json.result).toMatchObject({ lines: 3, words: 15, perLine: [3, 7, 5] });
		expect(String(json.result!.runtime)).toStartWith("bun ");
		expect(json.steps.map((s) => s.type)).toEqual(["script", "return"]);
		expect(json.tokens).toBe(0);
	}, 60_000);

	test("the write action waits for approval, then asks the agent, keeps the result and records the tokens", async () => {
		const asked = await run("pulse.measure", { with: { notes: NOTES }, project: project().id });
		expect(asked.json.status).not.toBe("done");

		// The scripted agent says what `@@say` lines in its prompt tell it to; the hint is the prompt's first line.
		const hint = `@@say ${JSON.stringify(MOOD)}`;
		const { status, json } = await run("pulse.measure", { with: { notes: NOTES, hint }, project: project().id, approved: true });
		expect(status).toBe(200);
		expect(json.error).toBeNull();
		expect(json.status).toBe("done");
		expect(json.result).toMatchObject({ mood: "hopeful", score: 7, lines: 3, words: 15 });
		expect(json.steps.map((s) => s.type)).toEqual(["script", "return", "call", "ai", "kv", "create", "query", "return"]);
		expect(json.tokens).toBeGreaterThan(0);
		expect(json.inputTokens! + json.outputTokens!).toBe(json.tokens);

		const kv = await e2e.api<{ value: Record<string, unknown> }>("alex", `/v1/workspaces/${ws}/mods/pulse/kv/last?project=${project().id}`);
		expect(kv.value).toMatchObject({ lines: 3, words: 15, perLine: [3, 7, 5], mood: "hopeful", score: 7 });

		const log = await e2e.api<{ components: Record<string, { data: Record<string, unknown> }> }>("alex", `/v1/workspaces/${ws}/entities/${encodeURIComponent(json.runId)}`);
		expect(log.components.RunLog!.data.tokens).toEqual({ input: json.inputTokens, output: json.outputTokens });
		expect(String(log.components.Text!.data.markdown)).toContain(`${json.tokens} tokens (${json.inputTokens} in, ${json.outputTokens} out)`);

		const check = await e2e.api<{ kind: string; components: Record<string, { data: Record<string, unknown> }> }>("alex", `/v1/workspaces/${ws}/entities/${encodeURIComponent(String(json.result!.check))}`);
		expect(check.kind).toBe("pulse.check");
		expect(check.components.Title!.data.text).toBe("Pulse: hopeful (7/10)");
	}, 120_000);

	test("the box's yard mod run runs it from the project's agent", async () => {
		const chat = await e2e.api<{ id: string }>("alex", `/v1/workspaces/${ws}/chat?container=${project().id}`);
		await e2e.api("alex", `/v1/chats/${chat.id}/messages`, { json: { text: "@@yard mod run pulse.count --param notes=alpha", provider: "fake" } });
		const talk = () => e2e.api<{ messages: { role: string; text: string }[] }>("alex", `/v1/workspaces/${ws}/chat?container=${project().id}`);
		const said = await until("the agent's yard mod run", talk, (c) => c.messages.some((m) => m.role !== "user" && m.text.includes("yard mod run pulse.count")), 90_000);
		const line = said.messages.find((m) => m.role !== "user" && m.text.includes("yard mod run pulse.count"))!.text;
		expect(line).toContain("exit 0");
		expect(line).toContain("DONE");
		expect(line).toContain('"lines": 1');
	}, 120_000);

	for (const [name, viewport] of [
		["1440", { width: 1440, height: 900 }],
		["390", { width: 390, height: 844 }],
	] as const) {
		test(
			`the mod's own project tab, named by the mod, draws its view at ${name}`,
			journey(`mod-runtime-${name}`, () => [page], async () => {
				page = await e2e.open("alex", "/:org/w/:workspace", viewport);
				await gotoProject(e2e, page, project().slug);
				// The tab is the view's title, on the row with Yard's own tabs; no "Mods" tab.
				const tabs = page.locator("[data-project-tabs]");
				await tabs.getByRole("tab", { name: "Team pulse" }).or(tabs.getByRole("link", { name: "Team pulse" })).first().click(T);
				expect(await tabs.getByText("Mods", { exact: true }).count()).toBe(0);
				const view = page.locator("[data-project-mod-tab='pulse/dashboard'] [data-slot='project.tab'][data-mod='pulse']");
				await view.waitFor(T);
				// The kept pulse (a `kv:` source): the mod's component, the stats, the svg bars and the canvas.
				await view.getByText("Two wins and one wait.").waitFor({ state: "attached", ...T });
				expect(await view.locator("svg rect").count()).toBe(3);
				expect(await view.locator("canvas").count()).toBe(1);
				// The checks it recorded (a `query` source).
				await view.getByText("Pulse: hopeful (7/10)").first().waitFor({ state: "attached", ...T });
				if (name === "1440") {
					// A kept value that changes redraws the view (`mod.kv.changed` on the person's channel), with no entity changed.
					const kvPath = `/v1/workspaces/${ws}/mods/pulse/kv/last?project=${project().id}`;
					const kept = (await e2e.api<{ value: Record<string, unknown> }>("alex", kvPath)).value;
					await e2e.api("alex", kvPath, { method: "PUT", json: { value: { ...kept, why: "Read live from the cache." } } });
					await view.getByText("Read live from the cache.").waitFor({ state: "attached", ...T });
					await e2e.api("alex", kvPath, { method: "PUT", json: { value: kept } });
					await view.getByText("Two wins and one wait.").waitFor({ state: "attached", ...T });
					// The form's action writes: the view asks first, and nothing runs when the person says no.
					await view.locator("summary", { hasText: "Take the pulse" }).click();
					await view.locator("textarea").first().fill("One more note");
					await view.getByRole("button", { name: "Take the pulse" }).last().click();
					const confirm = page.locator("[data-dialog='view-confirm']");
					await confirm.waitFor(T);
					await confirm.getByRole("button", { name: "Cancel" }).click();
					await confirm.waitFor({ state: "detached", ...T });
					await view.locator("summary", { hasText: "Take the pulse" }).click();
				}
				// The view's top (the mod's component and the stats) in sight, not wherever a tall view's middle lands.
				await view.evaluate((el) => el.scrollIntoView({ block: "start" }));
				await page.waitForTimeout(400);
				await page.screenshot({ path: join(SHOTS, `pulse-${name}.png`) });
				await view.screenshot({ path: join(SHOTS, `pulse-${name}-view.png`) });
				await page.close();
				page = undefined;
			}),
			90_000,
		);
	}
});
