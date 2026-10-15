import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Page } from "@playwright/test";
import { type E2E, startE2E, until } from "./harness.ts";
import { journey, openCanvas, showProjects } from "./helpers.ts";

/**
 * Ticks the agent makes with `yard criteria tick` are kept on the API with the commit they were verified on. A
 * runner that comes back with spec.md rebuilt from an older state (its saved document gone, the file from before the
 * ticks) gets them back: nothing that was verified reads as open again.
 */
interface Ctr {
	id: string;
	slug: string;
	status: string;
	agentState: string;
	criteria: { done: number; total: number; ticks: { text: string; tickedAt: string; commits: Record<string, string> }[] };
}
let e2e: E2E;
let alex: Page;

beforeAll(async () => {
	e2e = await startE2E();
	alex = await openCanvas(e2e, "alex");
	// Projects are listed on the Projects page: its rows are what this journey reads.
	await showProjects(alex);
}, 120_000);
afterAll(() => e2e?.stop());

const containerOf = (id: string) => e2e.api<Ctr>("alex", `/v1/containers/${id}`);
const row = (slug: string) => alex.locator(`[data-view='projects'] [data-container-row='${slug}']`);

describe("criteria ticks kept on the API", () => {
	test(
		"ticks made through yard criteria tick survive the runner rebuilding spec.md from an older state, with their commits",
		journey("criteria-ticks", () => [alex], async () => {
			const workspaceId = e2e.seeded.workspace!.id;
			const made = await e2e.api<Ctr>("alex", `/v1/workspaces/${workspaceId}/containers`, { json: { title: "Tick keeper", instructions: "Tidy the copy. Keep the layout.", blockIds: [], repos: [{ repoId: e2e.seeded.repos!.atlas!.id, mode: "worktree" }] } });
			await until("the draft", () => containerOf(made.id), (c) => c.status === "draft" && c.agentState !== "running", 60_000);
			await e2e.api("alex", `/v1/containers/${made.id}/start`, { method: "POST", json: {} });
			// The scripted agent ticks each criterion as it goes, through the CLI: each tick is kept with the worktree's commit.
			const done = await until("done, every criterion ticked through the CLI", () => containerOf(made.id), (c) => c.status === "done" && c.agentState !== "running" && c.criteria.total > 0 && c.criteria.ticks.length === c.criteria.total, 90_000);
			expect(done.criteria.done).toBe(done.criteria.total);
			const commits = done.criteria.ticks.map((tick) => tick.commits.atlas);
			for (const sha of commits) expect(sha).toMatch(/^[0-9a-f]{40}$/);
			// Done, with its commits not pushed yet: the row says where the branch stands.
			await until("the row says Ready to push", () => row(made.slug).locator("[data-status-label]").innerText(), (t) => t === "Ready to push", 20_000);

			const spec = [...new Glob(`**/${made.slug}/spec.md`).scanSync({ cwd: e2e.stack.dataDir, absolute: true, dot: true })][0]!;
			await until("spec.md on disk has the ticks", () => Bun.file(spec).text(), (t) => (t.match(/- \[x\]/g)?.length ?? 0) === done.criteria.total, 20_000);

			// The runner goes away, and comes back having lost its saved document: spec.md is from before the ticks.
			await e2e.stack.runner.stop();
			e2e.stack.forgetDoc(`ctr:${workspaceId}:${made.slug}`);
			writeFileSync(spec, readFileSync(spec, "utf8").replaceAll("- [x] ", "- [ ] "));
			rmSync(join(dirname(spec), ".yard", "docs", "canvas.ybin"), { force: true });
			await e2e.stack.runner.start();

			// Yard ticks them again, with the commits they were verified on, in the document and on disk.
			const back = await until("ticked again", () => containerOf(made.id), (c) => c.criteria.total === done.criteria.total && c.criteria.done === c.criteria.total, 60_000);
			expect(back.criteria.ticks.map((tick) => tick.commits.atlas)).toEqual(commits);
			await until("spec.md on disk ticked again", () => Bun.file(spec).text(), (t) => (t.match(/- \[x\]/g)?.length ?? 0) === done.criteria.total, 20_000);
			await until("the row still says Ready to push", () => row(made.slug).locator("[data-status-label]").innerText(), (t) => t === "Ready to push", 20_000);

			await e2e.api("alex", `/v1/containers/${made.id}?force=true`, { method: "DELETE" });
		}),
		240_000,
	);
});
