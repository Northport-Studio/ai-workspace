/**
 * The Studio's fixtures for its catalog story: a game studio's showcase, videos with their outputs, templates,
 * clips from two builds and a voice library, and a design brief. Plain entities, as the API sends them.
 */
import type { StoredEntity } from "@yard/shared/contract";

const AT = "2026-12-28T10:00:00.000Z";
/** Updated today, so a drafting video shows as new. */
const NOW = new Date().toISOString();

type Parts = Partial<{ title: string; text: string; state: string; tags: string[]; files: string[]; source: Record<string, string>; link: string; due: string; used: string[] }>;

function entity(kind: string, id: string, p: Parts, updatedAt = AT): StoredEntity {
	const c = (data: unknown) => ({ data, version: 1, visibleTo: null, updatedBy: null, updatedAt });
	const components: StoredEntity["components"] = {};
	if (p.title !== undefined) components.Title = c({ text: p.title });
	if (p.text !== undefined) components.Text = c({ markdown: p.text });
	if (p.state !== undefined) components.Status = c({ state: p.state });
	if (p.tags) components.Tags = c({ tags: p.tags });
	if (p.files) components.Files = c({ paths: p.files });
	if (p.source) components.Source = c(p.source);
	if (p.link) components.Link = c({ externalId: p.link });
	if (p.due) components.Due = c({ on: p.due });
	if (p.used) components.UsedIn = c({ places: p.used.map((key) => ({ key })) });
	return { id, kind: `studio.${kind}`, workspaceId: "ws_demo", ownerMod: "studio", source: "store", createdBy: null, createdAt: AT, components };
}

export const PROJECTS = [
	{ id: "p_boss", title: "Boss phase 2", slug: "boss-phase-2" },
	{ id: "p_hud", title: "New HUD", slug: "new-hud" },
];

const PLAN = "## Hook (0:04)\nThe boss wakes, the camera pulls back.\n## Fight (0:12)\nThree hits, the second phase.\n- slow push in\n## Card (0:04)\n_Wishlist it now on Steam_";

export const ENTITIES: Record<"showcase" | "video" | "output" | "template" | "clip" | "phrase", StoredEntity[]> = {
	showcase: [
		entity("showcase", "studio.showcase:s1", { title: "The boss's second phase", text: "It splits in two and the arena floods: the best thing to show this month.", state: "new", tags: ["kind:feature", "project:p_boss", "length:0:08"], files: ["studio/clips/boss-split.mp4"], source: { build: "v0.9.2" } }),
		entity("showcase", "studio.showcase:s2", { title: "Rain on the new HUD", text: "Drops slide off the health bar; a short loop for the store page.", state: "new", tags: ["kind:polish", "project:p_hud", "length:0:05"], files: ["studio/clips/hud-rain.mp4"], source: { build: "v0.9.2" } }),
	],
	video: [
		entity("video", "studio.video:v1", { title: "Boss reveal teaser", text: PLAN, state: "needs review", tags: ["project:p_boss"] }),
		entity("video", "studio.video:v2", { title: "Devlog #4", text: "## Intro (0:10)\nWhat changed since #3.\n## HUD (0:30)\n## Outro (0:08)", state: "drafting", tags: [] }, NOW),
		entity("video", "studio.video:v3", { title: "Launch trailer", text: PLAN, state: "done", tags: ["length:1:02"] }),
	],
	output: [
		entity("output", "studio.output:o1", { title: "Master 16:9", state: "follows", tags: ["master", "format:16:9", "length:0:20"], link: "studio.video:v1" }),
		entity("output", "studio.output:o2", { title: "Reel", state: "follows", tags: ["format:9:16", "family:Reels and shorts", "length:0:20"], link: "studio.video:v1" }),
		entity("output", "studio.output:o3", { title: "Square", state: "needs a look", text: "The boss's head is cut off at the top in the square crop.", tags: ["format:1:1", "family:Reels and shorts", "length:0:20"], link: "studio.video:v1" }),
		entity("output", "studio.output:o4", { title: "Store page", state: "adjusted", tags: ["format:16:9", "family:Store page", "length:0:15"], link: "studio.video:v1" }),
		entity("output", "studio.output:o5", { title: "Thumbnail", state: "follows", tags: ["format:16:9", "family:Thumbnails"], link: "studio.video:v1" }),
	],
	template: [
		entity("template", "studio.template:t1", { title: "Boss teaser", text: "## Hook (0:04)\n- slow push in\n## Fight (0:12)\n- three hits\n## Card (0:04)\n- end card", tags: ["from:studio.video:v3"] }),
		entity("template", "studio.template:t2", { title: "Devlog", text: "## Intro (0:10)\n- face cam\n## Changes (0:40)\n## Outro (0:08)\n- music swell" }),
	],
	clip: [
		entity("clip", "studio.clip:c1", { title: "Boss splits", text: "Captured with the arena camera.", tags: ["length:0:08"], files: ["studio/clips/boss-split.mp4"], source: { build: "v0.9.2", commit: "4f2a9c1e88", project_id: "p_boss", captured_by: "Capture agent", recipe: "arena-wide" }, used: ["studio.video:v1"] }),
		entity("clip", "studio.clip:c2", { title: "Old HUD walk", text: "", tags: ["length:0:06"], files: ["studio/clips/hud-walk.mp4"], source: { build: "v0.8.0", commit: "9b1d0aa7f2", project_id: "p_hud", captured_by: "Capture agent", recipe: "follow-cam" }, used: ["studio.output:o2", "studio.video:v3"] }),
		entity("clip", "studio.clip:c3", { title: "Main theme", tags: ["music", "length:1:40"], files: ["studio/music/theme.mp3"], source: {} }),
		entity("clip", "studio.clip:c4", { title: "Logo card", tags: ["graphic"], files: ["studio/graphics/logo.png"], source: {} }),
	],
	phrase: [
		entity("phrase", "studio.phrase:f1", { title: "Wishlist it now on Steam", text: "From Devlog #3", tags: ["call to action", "length:0:02"], files: ["studio/voice/wishlist-calm.wav", "studio/voice/wishlist-loud.wav"], used: ["a", "b", "c"] }),
		entity("phrase", "studio.phrase:f2", { title: "Out now, on PC", tags: ["launch", "length:0:02"], files: ["studio/voice/out-now-warm.wav"], due: "2026-06-01" }),
		entity("phrase", "studio.phrase:f3", { title: "Thanks for watching", tags: ["sign-off", "length:0:01"], files: ["studio/voice/thanks-soft.wav"], used: ["a"] }),
	],
};

// tokens-allow: the brief's own swatches, colours of the game it describes, not the page's
export const BRIEF = "## Colour\n- Night #0D1B2A background\n- Ember #F2A541 highlights\n- Bone #E9E6DF text\n\n## Tone\n- Moody\n- Patient\n- Warm\nDo: slow pushes, real footage\nDon't: memes, fake gameplay\n\n## Sound\nThe main theme under everything, ducked for the voice.";
