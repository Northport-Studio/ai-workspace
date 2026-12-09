/**
 * Studio (feature mod `studio`): its actions write without asking, flag follows the org's Showcase setting, link
 * tags the asset with the project for Uses from Studio, a phrase keeps its takes and end date, the devlog draft
 * runs on project.done, and nothing Studio keeps goes when a project closes.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ModRunResult, StoredEntityList } from "@yard/shared/contract";
import { container } from "../db/schema/index.ts";
import { runProjectEvent } from "../lib/mods/project-events.ts";
import { createTestApp, okJson, type TestApp, type TestUser } from "../testing/harness.ts";

describe("studio", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let orgId: string;
	let wsId: string;
	let projectId: string;
	let base: string;
	const json = okJson;
	const run = (who: TestUser, action: string, args: Record<string, unknown>, project?: string) => who.post(`${base}/mod-actions/${action}/run`, { with: args, ...(project ? { project } : {}) });
	const setShowcase = (value: Record<string, unknown>) => json(alex.put(`${base}/mods/studio/kv/showcase?scope=org`, { value }));
	const list = async (kind: string) => (await json<StoredEntityList>(mia.get(`${base}/entities?kind=${kind}`))).entities;

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		orgId = await t.createOrg(alex, "Northport");
		mia = await t.addMember(alex, orgId, "mia@northport.dev", "Mia Chen");
		wsId = await t.addWorkspace(orgId, alex, { slug: "games", name: "Games", runnerId: await t.addRunner(orgId, { name: "northport-01" }) });
		base = `/v1/workspaces/${wsId}`;
		const [project] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "boss-phase-2", title: "Boss phase 2", instructions: "", status: "draft", agentState: "idle", createdBy: mia.id }).returning();
		projectId = project!.id;
	});
	afterAll(() => t.close());

	test("with Showcase on Notable, flag adds a Worth showing item with its pitch, clip and Source, without asking", async () => {
		await setShowcase({ level: "notable", devlog: false, clip: true, digest: false });
		const flagged = await json<ModRunResult>(run(mia, "studio.flag", { title: "Boss phase 2 intro", kind: "visual", pitch: "The new intro lands hard.", clip: "studio/clips/boss-intro.mp4", build: "v0.9.0", commit: "a1b2c3d" }, projectId));
		expect(flagged.status).toBe("done");
		const [item] = await list("studio.showcase");
		expect(item!.components.Title?.data).toEqual({ text: "Boss phase 2 intro" });
		expect(item!.components.Text?.data).toEqual({ markdown: "The new intro lands hard." });
		expect(item!.components.Files?.data).toMatchObject({ paths: ["studio/clips/boss-intro.mp4"] });
		expect(item!.components.Tags?.data).toEqual({ tags: ["kind:visual", `project:${projectId}`] });
		expect(item!.components.Source?.data).toMatchObject({ project_id: projectId, build: "v0.9.0", commit: "a1b2c3d" });
		expect(item!.components.Status?.data).toMatchObject({ state: "new" });
	});

	test("with Showcase off, flag is refused and adds nothing", async () => {
		await setShowcase({ level: "off", devlog: false, clip: false, digest: false });
		const refused = await json<ModRunResult>(run(mia, "studio.flag", { title: "A typo fix", kind: "feature", pitch: "Small." }, projectId));
		expect(refused.status).toBe("failed");
		expect(refused.error).toContain("Showcase is off");
		expect((await list("studio.showcase")).length).toBe(1);
		await setShowcase({ level: "notable", devlog: true, clip: true, digest: false });
	});

	test("a clip keeps its Source; link tags it with the project and keeps its tags", async () => {
		const added = await json<ModRunResult>(run(mia, "studio.add-clip", { title: "Caverns flythrough", path: "studio/clips/caverns.mp4", build: "v0.8.2", commit: "9f8e7d6", repo: "Northport-Studio/lanternfall", recipe: "studio/capture/caverns.ts seed 7" }));
		const clipId = (added.result as { id: string }).id;
		const linked = await json<ModRunResult>(run(mia, "studio.link", { asset: clipId }, projectId));
		expect(linked.status).toBe("done");
		const again = await json<ModRunResult>(run(mia, "studio.link", { asset: clipId }, projectId));
		expect(again.status).toBe("done");
		const clip = (await list("studio.clip")).find((c) => c.id === clipId)!;
		expect(clip.components.Tags?.data).toEqual({ tags: [`project:${projectId}`] });
		expect(clip.components.Source?.data).toMatchObject({ build: "v0.8.2", commit: "9f8e7d6", repo: "Northport-Studio/lanternfall", recipe: "studio/capture/caverns.ts seed 7" });
		const tagged = await json<StoredEntityList>(mia.get(`${base}/entities?kind=studio.clip&where=${encodeURIComponent(`Tags.tags:project:${projectId}`)}`));
		expect(tagged.entities.map((e) => e.id)).toEqual([clipId]);
	});

	test("a phrase keeps its takes, tags and end date", async () => {
		await json(run(mia, "studio.save-phrase", { text: "Wishlist it now on Steam.", takes: "studio/voice/wishlist/take-1.wav, studio/voice/wishlist/take-2.wav", tags: "call to action", until: "2027-02-28" }));
		await json(run(mia, "studio.save-phrase", { text: "Hi, I'm Mia from Northport.", takes: "studio/voice/hi/take-1.wav" }));
		const phrases = await list("studio.phrase");
		const wishlist = phrases.find((p) => (p.components.Title?.data as { text: string }).text.startsWith("Wishlist"))!;
		expect(wishlist.components.Files?.data).toMatchObject({ paths: ["studio/voice/wishlist/take-1.wav", "studio/voice/wishlist/take-2.wav"] });
		expect(wishlist.components.Due?.data).toEqual({ on: "2027-02-28" });
		const hi = phrases.find((p) => p !== wishlist)!;
		expect(hi.components.Due).toBeUndefined();
	});

	test("a video saved as a template keeps where it came from", async () => {
		const video = await json<{ id: string }>(mia.post(`${base}/entities`, { kind: "studio.video", components: { Title: { text: "Devlog #3" }, Status: { state: "done" } } }));
		const saved = await json<ModRunResult>(run(mia, "studio.save-template", { video: video.id, title: "Devlog", sections: "## Cold open (0:05)\n\n## What changed (1:30)" }));
		expect(saved.status).toBe("done");
		const [template] = await list("studio.template");
		expect(template!.components.Tags?.data).toEqual({ tags: [`from:${video.id}`] });
	});

	test("when the project is done, a devlog draft is made; closing it leaves every Studio item in place", async () => {
		const before = { showcase: (await list("studio.showcase")).length, clips: (await list("studio.clip")).length };
		const [row] = await t.deps.db.update(container).set({ status: "done" }).returning();
		expect(await runProjectEvent(t.deps, row!, orgId)).toContain("studio.draft-from-tag");
		const drafts = (await list("studio.video")).filter((v) => (v.components.Tags?.data as { tags: string[] } | undefined)?.tags.includes("devlog"));
		expect(drafts.map((d) => d.components.Title?.data)).toEqual([{ text: "Devlog: Boss phase 2" }]);
		expect((await list("studio.showcase")).length).toBe(before.showcase);
		expect((await list("studio.clip")).length).toBe(before.clips);
	});
});
