// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { StoredEntity } from "@yard/shared/contract";
import { aspectOf, assetKindOf, briefParts, clipRows, compareBuilds, KEPT, lengthText, mediaOf, newestBuild, outdatedPlan, phraseGroups, phraseRow, planFromTemplate, sectionsOf, showcaseSetting, STUDIO_PROJECT_INSTRUCTIONS, suggestions, takeName, templateFromPlan, tintOf, totalOf, videoRows } from "./studio.ts";

const entity = (id: string, components: Record<string, unknown>): StoredEntity => ({
	id,
	kind: id.slice(0, id.indexOf(":")),
	workspaceId: "ws",
	ownerMod: "studio",
	source: "store",
	createdBy: null,
	createdAt: "2026-12-01T10:00:00Z",
	components: Object.fromEntries(Object.entries(components).map(([type, data]) => [type, { type, data, version: 1, visibleTo: null, updatedBy: null, updatedAt: "2026-12-01T10:00:00Z" }])),
});

const clip = (id: string, build: string, usedIn: string[] = []) => entity(`studio.clip:${id}`, { Title: { text: id }, Files: { paths: [`studio/clips/${id}.mp4`] }, Source: { build, commit: "abc1234" }, UsedIn: { places: usedIn.map((key) => ({ key, as: "live", at: "2026-12-01T10:00:00Z" })) } });
const video = (id: string, state: string) => entity(`studio.video:${id}`, { Title: { text: id }, Status: { state } });
const output = (id: string, videoId: string, state = "follows", clips: string[] = []) => entity(`studio.output:${id}`, { Title: { text: id }, Status: { state }, Tags: { tags: ["format:9:16", ...clips.map((c) => `clip:studio.clip:${c}`)] }, Link: { service: "studio", externalId: videoId } });

describe("builds", () => {
	test("versions compare by number, not text; the newest wins", () => {
		expect(compareBuilds("v0.8.2", "v0.10.0")).toBeLessThan(0);
		expect(compareBuilds("v1.0", "v1.0.0")).toBe(0);
		expect(compareBuilds("nightly", "v1.0.0")).toBe(0);
		expect(newestBuild(["v0.8.2", null, "v0.10.0", "v0.9.1"])).toBe("v0.10.0");
		expect(newestBuild([undefined, "nightly"])).toBeNull();
	});

	test("a clip older than the newest build is outdated", () => {
		const rows = clipRows([clip("caverns", "v0.8.2"), clip("boss", "v0.9.0")], "v0.9.0");
		expect(rows.map((r) => [r.id, r.outdated])).toEqual([["studio.clip:caverns", true], ["studio.clip:boss", false]]);
		expect(rows[0]!.source).toMatchObject({ build: "v0.8.2", commit: "abc1234" });
	});
});

describe("library filters", () => {
	test("a tag says what an item is; else its file does", () => {
		expect(assetKindOf(["music"], "studio/clips/x.mp4")).toBe("music");
		expect(assetKindOf(["graphics"], "studio/clips/title-card.mp4")).toBe("graphic");
		expect(assetKindOf([], "studio/music/loop.MP3")).toBe("music");
		expect(assetKindOf([], "studio/graphics/logo.png")).toBe("graphic");
		expect(assetKindOf(["ui"], "studio/clips/grid.mp4")).toBe("clip");
		expect(assetKindOf([], null)).toBe("clip");
	});
});

describe("outdated footage", () => {
	test("outputs of unpublished videos that use an outdated clip need a look; published ones are left alone", () => {
		const videos = [video("trailer", "drafting"), video("launch", "done")];
		const outputs = [output("reel", "studio.video:trailer"), output("square", "studio.video:trailer"), output("old", "studio.video:launch")];
		const clips = [clip("caverns", "v0.8.2", ["studio.output:reel", "studio.output:old"]), clip("boss", "v0.9.0", ["studio.output:square"])];
		const plan = outdatedPlan(clips, videos, outputs, "v0.9.0");
		expect(plan.clips).toEqual([{ id: "studio.clip:caverns", tags: ["older than v0.9.0"] }]);
		expect(plan.outputs).toEqual([{ id: "studio.output:reel", reason: "“caverns” is v0.8.2; the newest build is v0.9.0" }]);
	});

	test("a clip used by the whole video marks each of its outputs; run again, nothing more changes", () => {
		const videos = [video("trailer", "drafting")];
		const outputs = [output("reel", "studio.video:trailer"), output("square", "studio.video:trailer", "needs a look")];
		const tagged = entity("studio.clip:caverns", { Title: { text: "caverns" }, Source: { build: "v0.8.2" }, Tags: { tags: ["older than v0.9.0"] }, UsedIn: { places: [{ key: "studio.video:trailer", as: "live", at: "2026-12-01T10:00:00Z" }] } });
		const plan = outdatedPlan([tagged], videos, outputs, "v0.9.0");
		expect(plan.clips).toEqual([]);
		expect(plan.outputs.map((o) => o.id)).toEqual(["studio.output:reel"]);
		expect(plan.videos).toEqual(["studio.video:trailer"]);
		expect(outdatedPlan([tagged], videos, outputs, null)).toEqual({ clips: [], outputs: [], videos: [] });
	});

	test("an output that records its clips is flagged only by those, even when the whole video uses an old one", () => {
		const videos = [video("trailer", "drafting")];
		const outputs = [output("reel", "studio.video:trailer", "follows", ["boss"]), output("square", "studio.video:trailer", "follows", ["caverns"]), output("wide", "studio.video:trailer")];
		const caverns = entity("studio.clip:caverns", { Title: { text: "caverns" }, Source: { build: "v0.8.2" }, UsedIn: { places: [{ key: "studio.video:trailer", as: "live", at: "2026-12-01T10:00:00Z" }] } });
		const plan = outdatedPlan([caverns, clip("boss", "v0.9.0")], videos, outputs, "v0.9.0");
		expect(plan.outputs.map((o) => o.id)).toEqual(["studio.output:square", "studio.output:wide"]);
	});
});

describe("videos, phrases and templates", () => {
	test("a video lists its outputs and how many need a look", () => {
		const [row] = videoRows([video("trailer", "drafting")], [output("reel", "studio.video:trailer", "needs a look"), output("square", "studio.video:trailer"), output("other", "studio.video:x")]);
		expect(row!.outputs.map((o) => [o.id, o.format])).toEqual([["studio.output:reel", "9:16"], ["studio.output:square", "9:16"]]);
		expect(row!.needsLook).toBe(1);
	});

	test("a phrase shows its takes, used count and end date", () => {
		const phrase = entity("studio.phrase:p", { Title: { text: "Wishlist it now on Steam." }, Files: { paths: ["a.wav", "b.wav"] }, Tags: { tags: ["call to action", "project:p1"] }, Due: { on: "2027-02-28" }, UsedIn: { places: [{ key: "a", as: "live", at: "x" }, { key: "b", as: "live", at: "x" }] } });
		expect(phraseRow(phrase, "2026-12-09")).toMatchObject({ takes: ["a.wav", "b.wav"], tags: ["call to action"], used: 2, until: "2027-02-28", expired: false });
		expect(phraseRow(phrase, "2027-03-01").expired).toBe(true);
	});

	test("a template keeps the sections and drops the footage", () => {
		const plan = "## Cold open (0:05)\nShot: studio/clips/caverns.mp4\nMusic: low drums\n\n## Call to action (0:05)\nVoice: wishlist.wav";
		expect(templateFromPlan(plan)).toBe("## Cold open (0:05)\nMusic: low drums\n\n## Call to action (0:05)\nVoice: wishlist.wav");
		expect(planFromTemplate("Devlog", "## A\n")).toStartWith("## A\n\n_Made from the template “Devlog”.");
	});

	test("the Showcase setting reads what is kept and falls back on the default", () => {
		expect(showcaseSetting(null)).toEqual({ level: "notable", devlog: false, clip: true, digest: false });
		expect(showcaseSetting({ level: "off", devlog: true })).toEqual({ level: "off", devlog: true, clip: true, digest: false });
		expect(showcaseSetting({ level: "loud" }).level).toBe("notable");
	});

	test("suggestions follow what the Studio holds", () => {
		const ids = suggestions({ showcase: [{ id: "s", title: "Boss intro", pitch: "", kind: "visual", state: "new", clip: null, projectId: null, build: null, length: null, at: "" }], videos: [], clips: clipRows([clip("caverns", "v0.8.2")], "v0.9.0"), phrases: [] }).map((s) => s.id);
		expect(ids).toEqual(["reel", "recapture", "devlog", "trailer"]);
	});
});

describe("how the Studio page draws things", () => {
	test("a plan's sections, with their lengths and what is under them", () => {
		const sections = sectionsOf("Intro text\n## Hook (0:03)\nForty assets gone.\n\n## The feature (1:20)\n## Outro");
		expect(sections.map((s) => [s.name, s.seconds, s.body])).toEqual([["Hook", 3, "Forty assets gone."], ["The feature", 80, ""], ["Outro", null, ""]]);
		expect(totalOf(sections)).toBe(83);
		expect(lengthText(83)).toBe("1:23");
		expect(totalOf(sectionsOf("## A\n## B"))).toBeNull();
	});

	test("the brief: colours as swatches, a tone's words and its do's and don'ts", () => {
		const [colour, tone, sound] = briefParts("## Colour\n- Night #0D1B2A background\n- Gold #F7C548 · accent\n\n## Tone\n- Moody\n- Quiet\nDo: slow pushes\nDon't: memes\n\n## Sound\nOwn soundtrack only.");
		expect(colour!.swatches).toEqual([{ name: "Night", hex: "#0D1B2A", use: "background" }, { name: "Gold", hex: "#F7C548", use: "accent" }]);
		expect([tone!.words, tone!.dos, tone!.donts]).toEqual([["Moody", "Quiet"], ["slow pushes"], ["memes"]]);
		expect(sound!.text).toBe("Own soundtrack only.");
	});

	test("posters: picture or video by extension, a steady tint, the shape from the format", () => {
		expect([mediaOf("a/b.MP4"), mediaOf("x.png"), mediaOf("x.wav"), mediaOf(null)]).toEqual(["video", "image", null, null]);
		expect(tintOf("clip:1")).toBe(tintOf("clip:1"));
		expect(tintOf("clip:1")).toBeLessThan(360);
		expect([aspectOf("9:16"), aspectOf("")]).toEqual([9 / 16, 16 / 9]);
	});

	test("voice: takes by name, phrases by group", () => {
		expect(takeName("studio/voice/wishlist-calm.wav")).toBe("calm");
		const p = (id: string, tag: string) => phraseRow(entity(`studio.phrase:${id}`, { Title: { text: id }, Tags: { tags: [tag, "length:1.6 s"] } }), "2026-12-10");
		const groups = phraseGroups([p("a", "call to action"), p("b", "opener"), p("c", "sign-off"), p("d", "call to action")]);
		expect(groups.map((g) => [g.name, g.phrases.length])).toEqual([["Calls to action", 2], ["Openers and sign-offs", 2]]);
		expect(p("e", "opener").length).toBe("1.6 s");
		expect(p("e", "opener").tags).toEqual(["opener"]);
	});

	test("a project started from the Studio's chat is told it is the Studio agent and works in studio/", () => {
		expect(STUDIO_PROJECT_INSTRUCTIONS).toContain("you are the Studio agent");
		expect(STUDIO_PROJECT_INSTRUCTIONS).toContain("~/workspace/studio/");
		expect(STUDIO_PROJECT_INSTRUCTIONS).toContain("studio/videos/<slug>/");
		expect(STUDIO_PROJECT_INSTRUCTIONS).toContain("studio.showcase");
		// The devlog suggestion asks for a draft: the agent keeps it in the Studio, not only in the chat.
		expect(STUDIO_PROJECT_INSTRUCTIONS).toMatch(/draft.*studio\.video/s);
	});

	test("a clip kept as is is not outdated", () => {
		const kept = entity("studio.clip:k", { Title: { text: "Old" }, Source: { build: "v0.8.2" }, Tags: { tags: [KEPT] } });
		expect(clipRows([kept], "v0.9.0")[0]!.outdated).toBe(false);
	});
});
