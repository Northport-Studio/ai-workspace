/**
 * The Studio's outdated check: footage from a build older than the newest is outdated, and the outputs of unpublished
 * videos that show it need a look. Pure, on stored entities: the server runs it when a tag is pushed to a repository
 * of the workspace, and the Studio page runs it when the Library opens, for anything a tag did not reach.
 */
import type { StoredEntity } from "../contract/index.ts";

/** `v0.9.2` → [0, 9, 2]; null when it has no version. */
export function versionOf(build: string | null | undefined): number[] | null {
	const match = /(\d+(?:\.\d+)*)/.exec(build ?? "");
	return match ? match[1]!.split(".").map(Number) : null;
}

/** Below zero when `a` is older than `b`; builds without a version compare equal. */
export function compareBuilds(a: string, b: string): number {
	const x = versionOf(a);
	const y = versionOf(b);
	if (!x || !y) return 0;
	for (let i = 0; i < Math.max(x.length, y.length); i++) {
		const d = (x[i] ?? 0) - (y[i] ?? 0);
		if (d) return d;
	}
	return 0;
}

/** The newest of these builds, or null. */
export function newestBuild(builds: (string | null | undefined)[]): string | null {
	let best: string | null = null;
	for (const b of builds) if (b && versionOf(b) && (!best || compareBuilds(b, best) > 0)) best = b;
	return best;
}

/** The tag an outdated clip gets. */
export const outdatedTag = (newest: string): string => `older than ${newest}`.slice(0, 60);
/** A clip someone chose to keep on its old build (Keep as is): it is not outdated any more. */
export const KEPT = "kept as is";

const data = <T>(e: StoredEntity, type: string): T | undefined => e.components[type]?.data as T | undefined;
const tags = (e: StoredEntity): string[] => data<{ tags: string[] }>(e, "Tags")?.tags ?? [];
const buildOf = (e: StoredEntity): string | undefined => data<{ build?: string }>(e, "Source")?.build;

/** Is this clip outdated against the newest build: from an older version, and not kept as is. */
export function isOutdated(clip: StoredEntity, newest: string | null): boolean {
	const build = buildOf(clip);
	return !!newest && !!build && compareBuilds(build, newest) < 0 && !tags(clip).includes(KEPT);
}

/** The clips an output uses (tags `clip:<id>`); empty when it records none. */
export const clipsOfOutput = (output: StoredEntity): string[] => tags(output).filter((t) => t.startsWith("clip:")).map((t) => t.slice(5));

export interface OutdatedPlan {
	/** Clips to tag, with their tags after. */
	clips: { id: string; tags: string[] }[];
	/** Outputs of unpublished videos to set to Needs a look, with why. */
	outputs: { id: string; reason: string }[];
	/** The videos of those outputs, to set to Needs review. */
	videos: string[];
}

/**
 * What the outdated check changes: each outdated clip not yet tagged gets the tag; every output of an unpublished
 * video that shows one and does not need a look yet does, with a reason. An output that records its clips (`clip:`
 * tags) is flagged only by those; one that records none, by a clip whose `UsedIn` names it or its video. Published
 * videos are left alone. Run again, it changes nothing more.
 */
export function outdatedPlan(clips: StoredEntity[], videos: StoredEntity[], outputs: StoredEntity[], newest: string | null): OutdatedPlan {
	const plan: OutdatedPlan = { clips: [], outputs: [], videos: [] };
	if (!newest) return plan;
	const old = clips.filter((c) => isOutdated(c, newest));
	const tag = outdatedTag(newest);
	for (const clip of old) if (!tags(clip).includes(tag)) plan.clips.push({ id: clip.id, tags: [...tags(clip), tag] });
	const published = new Set(videos.filter((v) => data<{ state: string }>(v, "Status")?.state === "done").map((v) => v.id));
	const usedIn = (c: StoredEntity) => data<{ places: { key: string }[] }>(c, "UsedIn")?.places.map((p) => p.key) ?? [];
	for (const o of outputs) {
		const videoId = data<{ externalId: string }>(o, "Link")?.externalId ?? null;
		if (!videoId || published.has(videoId) || data<{ state: string }>(o, "Status")?.state === "needs a look") continue;
		const recorded = clipsOfOutput(o);
		const clip = recorded.length ? old.find((c) => recorded.includes(c.id)) : old.find((c) => usedIn(c).includes(o.id) || usedIn(c).includes(videoId));
		if (!clip || plan.outputs.some((p) => p.id === o.id)) continue;
		const title = data<{ text: string }>(clip, "Title")?.text ?? clip.id;
		plan.outputs.push({ id: o.id, reason: `“${title}” is ${buildOf(clip)}; the newest build is ${newest}` });
		if (!plan.videos.includes(videoId)) plan.videos.push(videoId);
	}
	return plan;
}
