/**
 * Fixtures of the research library (wave 17) for the catalog: Northport's projects Lantern, Driftwood and Tidepool,
 * their research by layer and category, one research doc in full, and the org's view.
 */
import type { OrgResearch, ResearchCounts, ResearchDetail, ResearchProjectTag } from "@yard/shared/contract";
import type { ResearchIO } from "#lib/research/research.svelte.ts";
import type { ResearchRow } from "#lib/research/research.ts";

export const NOW = Date.parse("2026-12-31T12:00:00Z");
const DAY = 86_400_000;
export const ago = (days: number) => new Date(NOW - days * DAY).toISOString();

export const LTN: ResearchProjectTag = { id: "prj_ltn", key: "LTN", name: "Lantern" };
export const DRW: ResearchProjectTag = { id: "prj_drw", key: "DRW", name: "Driftwood" };
export const TDP: ResearchProjectTag = { id: "prj_tdp", key: "TDP", name: "Tidepool" };
export const LIBRARY = "prj_lib";
/** The projects' label colours (hue numbers of Pane's labels). */
export const HUES: Record<string, number> = { prj_ltn: 3, prj_drw: 1, prj_tdp: 8 };

let seq = 0;
function r(over: Partial<ResearchRow> & Pick<ResearchRow, "title" | "layer" | "category">): ResearchRow {
	const n = ++seq;
	return {
		id: `rsr_${n}`,
		orgId: "org_np",
		homeProjectId: LTN.id,
		madeIn: LTN,
		docId: `doc_r${n}`,
		objectId: null,
		summary: null,
		tags: [],
		scope: "project",
		version: 1,
		confidence: "high",
		lastCheckedAt: ago(10),
		refreshDays: 90,
		stale: false,
		reviewerId: null,
		agentsCanCite: true,
		madeBy: "claude",
		createdAt: ago(200),
		updatedAt: ago(10),
		via: "own",
		canEdit: true,
		uses: 4,
		examples: 0,
		sourceCount: 0,
		sharedWith: [],
		...over,
	};
}

const org = { homeProjectId: LIBRARY, scope: "org" as const, via: "org" as const };
const fromDrw = { homeProjectId: DRW.id, madeIn: DRW, scope: "projects" as const, via: "shared" as const, canEdit: false };

/** Lantern's library: its own, Driftwood's shared with it, and Northport's. */
export const ROWS: ResearchRow[] = [
	r({ title: "How a frame is rendered", layer: "foundation", category: "Rendering pipeline", ...org, sourceCount: 9, lastCheckedAt: ago(21), uses: 30 }),
	r({ title: "Lighting models, from Lambert to PBR", layer: "foundation", category: "Lighting & GI", ...fromDrw, sourceCount: 12, lastCheckedAt: ago(31), uses: 12 }),
	r({ title: "Shader stages and how the GPU runs them", layer: "foundation", category: "Shaders", ...org, sourceCount: 7, lastCheckedAt: ago(62), refreshDays: 90, uses: 9 }),
	r({ title: "Frame budgets on mobile", layer: "foundation", category: "Performance & profiling", sourceCount: 5, lastCheckedAt: ago(40) }),
	r({ title: "Deferred vs forward+ rendering", layer: "topic", category: "Rendering pipeline", scope: "projects", sharedWith: [{ project: DRW, versionMode: "latest", pinnedVersion: null }, { project: TDP, versionMode: "latest", pinnedVersion: null }], sourceCount: 14, lastCheckedAt: ago(4), uses: 22, examples: 4, version: 3 }),
	r({ title: "Cascaded shadow maps for open levels", layer: "topic", category: "Lighting & GI/Shadows", sourceCount: 11, lastCheckedAt: ago(14), uses: 8 }),
	r({ title: "Texture streaming and mip budgets", layer: "topic", category: "Memory", ...org, sourceCount: 9, lastCheckedAt: ago(32), uses: 6 }),
	r({ title: "Toon outlines with MSAA", layer: "topic", category: "Visual style", sourceCount: 6, lastCheckedAt: ago(20), uses: 2 }),
	r({ title: "Clustered light culling on mobile GPUs", layer: "deep", category: "Rendering pipeline", scope: "projects", sharedWith: [{ project: TDP, versionMode: "pinned", pinnedVersion: 1 }], sourceCount: 21, lastCheckedAt: ago(7), uses: 14, version: 2 }),
	r({ title: "Probe-based GI with DDGI", layer: "deep", category: "Lighting & GI", sourceCount: 18, lastCheckedAt: ago(150), stale: true, uses: 5 }),
	r({ title: "G-buffer layouts and bandwidth cost", layer: "deep", category: "Performance & profiling", ...fromDrw, sourceCount: 16, lastCheckedAt: ago(100), stale: true, uses: 3 }),
	r({ title: "Animation compression with ACL", layer: "deep", category: "Animation", ...org, sourceCount: 10, lastCheckedAt: ago(70), uses: 1 }),
];

export const COUNTS: ResearchCounts = {
	total: 38,
	stale: 3,
	layers: { foundation: 9, topic: 18, deep: 11 },
	categories: { "Rendering pipeline": 9, "Lighting & GI": 5, "Lighting & GI/Shadows": 2, Shaders: 6, "Performance & profiling": 6, Memory: 3, Animation: 3, "Visual style": 3, Tools: 1 },
	via: { own: 27, shared: 11, org: 16 },
};

const MD = `Deferred shading renders surface data once into a G-buffer, then lights each pixel from that buffer. Forward+ keeps a single forward pass but first sorts lights into screen tiles or clusters, so each pixel only evaluates the lights that touch it [1, 2].

## Details

| | Deferred | Forward+ (clustered) |
|---|---|---|
| Bandwidth on tile GPUs | High: 4 to 5 render targets [4] | Low: one colour and depth target |
| MSAA for outlines | Costly, needs per-sample lighting | Native |
| Transparent lanterns | Separate forward pass | Same path |
| Many small lights | Very good | Good with clusters [3] |

Measured on the harbour test scene (180 lights): forward+ 11.2 ms, deferred 14.8 ms on the Adreno 740 reference phone [6].

## In depth

### Cluster sizes

16×9 tiles with 24 depth slices kept the light lists under 32 entries in every night level [5].

## Sources

1. Real-Time Rendering, 4th ed.
`;

export const DETAIL: ResearchDetail = {
	...ROWS[4]!,
	summary:
		"For Lantern's night levels (60 to 200 small lights, toon shading, mobile and Switch-class GPUs) forward+ with clustered culling wins: it keeps MSAA for ink outlines, avoids a fat G-buffer on tile-based GPUs, and supports our transparent lanterns. Deferred stays worth it only for dense static lighting on desktop.",
	reviewerId: "usr_mira",
	updatedAt: ago(4),
	markdown: MD,
	sources: [
		{ n: 1, title: "Real-Time Rendering, 4th edition, ch. 20", url: "https://www.realtimerendering.com/", kind: "paper", accessedAt: ago(4) },
		{ n: 2, title: "Olsson et al., Clustered deferred and forward shading", url: "https://www.cse.chalmers.se/~uffe/clustered_shading_preprint.pdf", kind: "paper", accessedAt: ago(4) },
		{ n: 3, title: "Doom (2016) graphics study", url: "https://www.adriancourreges.com/blog/2016/09/09/doom-2016-graphics-study/", kind: "web", accessedAt: ago(4) },
		{ n: 4, title: "Arm Mali best practices: G-buffer size", url: "https://developer.arm.com/documentation/101897/latest/", kind: "doc", accessedAt: ago(4) },
		{ n: 5, title: "lantern-engine: cluster builder", url: null, kind: "repo", accessedAt: ago(4) },
		{ n: 6, title: "Profiling run #2291, harbour scene", url: null, kind: "file", accessedAt: ago(5) },
	],
	shares: [
		{ project: DRW, versionMode: "latest", pinnedVersion: null, canEdit: false, addedAt: ago(3) },
		{ project: TDP, versionMode: "latest", pinnedVersion: null, canEdit: false, addedAt: ago(2) },
	],
	recentUses: [
		{ id: "use_1", project: LTN, runId: "run_2291", objectId: "itm_12", objectTitle: "LTN-12 Light the night market", objectKind: "item", version: 3, at: ago(1) },
		{ id: "use_2", project: DRW, runId: "run_2240", objectId: "itm_d31", objectTitle: "DRF-31 Harbour lights", objectKind: "item", version: 3, at: ago(3) },
		{ id: "use_3", project: LTN, runId: null, objectId: "fil_1", objectTitle: "engine/render/clusters.rs", objectKind: "file", version: 2, at: ago(9) },
	],
	exampleList: [
		{ id: "exm_lights", researchId: "rsr_5", objectId: null, projectId: LTN.id, kind: "scene", title: "Night market, 180 lights", path: ".yard/research/examples/night-market.yexample", status: "ready", madeBy: "claude", createdAt: ago(4) },
		{ id: "exm_bands", researchId: "rsr_5", objectId: null, projectId: LTN.id, kind: "shader", title: "Cluster heat map", path: ".yard/research/examples/cluster-heat.yexample", status: "ready", madeBy: "claude", createdAt: ago(4) },
		{ id: "exm_paint", researchId: "rsr_5", objectId: null, projectId: LTN.id, kind: "material", title: "Lantern glass", path: ".yard/research/examples/lantern-glass.yexample", status: "ready", madeBy: "claude", createdAt: ago(4) },
		{ id: "exm_bench", researchId: "rsr_5", objectId: null, projectId: LTN.id, kind: "test", title: "Frame times", path: ".yard/research/examples/frame-times.yexample", status: "building", madeBy: "claude", createdAt: ago(4) },
	],
	related: [
		{ id: "rsr_9", title: "Clustered light culling on mobile GPUs", layer: "deep", category: "Rendering pipeline", version: 2, stale: false },
		{ id: "rsr_1", title: "How a frame is rendered", layer: "foundation", category: "Rendering pipeline", version: 1, stale: false },
		{ id: "rsr_11", title: "G-buffer layouts and bandwidth cost", layer: "deep", category: "Performance & profiling", version: 1, stale: true },
	],
};

export const NAMES: Record<string, string> = { usr_mira: "Mira Okafor", claude: "Claude" };

/** Northport's view of its research. */
export const ORG: OrgResearch = {
	org: ROWS.filter((x) => x.scope === "org").map((x) => ({ ...x, madeIn: null })),
	shared: ([
		{ ...ROWS[4]!, updatedAt: ago(3) },
		{ ...ROWS[1]!, sharedWith: [{ project: LTN, versionMode: "latest", pinnedVersion: null }, { project: TDP, versionMode: "latest", pinnedVersion: null }] },
		{ ...ROWS[10]!, updatedAt: ago(5), sharedWith: [{ project: LTN, versionMode: "pinned", pinnedVersion: 2 }] },
		{ ...ROWS[8]! },
	] as ResearchRow[]).map((x) => ({ ...x, sharedWith: x.sharedWith.length ? x.sharedWith : [{ project: DRW, versionMode: "latest" as const, pinnedVersion: null }] })),
	projects: [
		{ project: LTN, made: 27, shared: 9, uses: 11 },
		{ project: DRW, made: 9, shared: 5, uses: 25 },
		{ project: TDP, made: 4, shared: 2, uses: 17 },
	],
	sharedThisWeek: 6,
	counts: { total: 54, stale: 4, layers: { foundation: 14, topic: 26, deep: 14 }, categories: { "Rendering pipeline": 12, "Lighting & GI": 10, Shaders: 9, "Performance & profiling": 9, Memory: 6, Animation: 6, "Visual style": 6, Tools: 4 }, via: { own: 0, shared: 40, org: 14 } },
	libraryProjectId: LIBRARY,
};

const never = <T>(): Promise<T> => new Promise<T>(() => {});
/** An API that never answers: the dialogs stay as they are drawn. */
export const STILL_IO: ResearchIO = { list: never, org: never, get: never, patch: never, share: never, moveToOrg: never, request: never, refresh: never };
