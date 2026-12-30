/**
 * Prototype manifest v2 (A43): `.yard/prototypes/<slug>.yproto/prototype.json` (`yard/proto@2`). A round is a timeline
 * of tracks, each a row of clips: the Screen track has the mocked pages (`html`) and pictures (`image`), others carry
 * `video` and `audio` (a voice-over, music). Every clip has a duration, so a round plays like a video and comments can
 * be pinned to a time.
 *
 * Manifest v1 (`prototypes/<slug>/prototype.json`, `../canvas/prototype.ts`) is still read: `readProtoManifest` takes
 * either and answers v2, each v1 round a Screen track of 5-second clips, one per screen, with its paths unchanged.
 */
import { z } from "zod";
import { BlockId, BlockPath, PrototypeChanges } from "../canvas/model.ts";
import { PrototypeManifest as PrototypeManifestV1, PROTOTYPE_MANIFEST } from "../canvas/prototype.ts";
import { ObjectOrigin } from "./bundle.ts";

export const PROTO_SCHEMA = "yard/proto@2";
/** How long a v1 screen plays for in v2. */
export const V1_SCREEN_MS = 5000;
export { PROTOTYPE_MANIFEST };

const Inside = BlockPath.refine((p) => p !== "", "a path is required").refine((p) => p.length <= 300, "too long");

export const ClipKind = z.enum(["html", "image", "video", "audio"]);
export type ClipKind = z.infer<typeof ClipKind>;

const EXTENSIONS: Record<ClipKind, RegExp> = {
	html: /\.html?$/i,
	image: /\.(png|jpe?g|webp|gif|svg)$/i,
	video: /\.(mp4|webm|mov)$/i,
	audio: /\.(mp3|m4a|aac|wav|ogg|opus)$/i,
};

export const ProtoClip = z
	.object({
		/** Kept from round to round for screens: comments follow a screen by it. */
		id: BlockId,
		kind: ClipKind,
		/** The file, relative to the bundle. */
		src: Inside,
		name: z.string().trim().max(120).optional(),
		/** Where on the track it starts; clips of a track do not overlap. */
		startMs: z.number().int().min(0).max(6 * 3600_000),
		durationMs: z.number().int().min(1).max(6 * 3600_000),
		/** `html`: a picture of the page (its poster), and one at phone size (390×844). */
		image: Inside.optional(),
		phone: Inside.optional(),
		/** A capture of the page as it is today, not a mock. */
		capture: z.boolean().optional(),
		/** `audio` on the Voice track: what is said. */
		transcript: z.string().max(20_000).optional(),
	})
	.superRefine((clip, ctx) => {
		if (!EXTENSIONS[clip.kind].test(clip.src)) ctx.addIssue({ code: "custom", path: ["src"], message: `${clip.src} is not a ${clip.kind} file` });
	})
	.meta({ id: "ProtoClip" });
export type ProtoClip = z.infer<typeof ProtoClip>;

export const TrackKind = z.enum(["screen", "video", "voice", "music"]);
export type TrackKind = z.infer<typeof TrackKind>;

export const ProtoTrack = z
	.object({
		id: BlockId,
		kind: TrackKind,
		name: z.string().trim().min(1).max(80).optional(),
		muted: z.boolean().optional(),
		clips: z.array(ProtoClip).max(200),
	})
	.superRefine((track, ctx) => {
		const allowed: Record<TrackKind, ClipKind[]> = { screen: ["html", "image"], video: ["video", "image"], voice: ["audio"], music: ["audio"] };
		const sorted = track.clips.map((c, i) => ({ c, i })).sort((a, b) => a.c.startMs - b.c.startMs);
		sorted.forEach(({ c, i }, k) => {
			if (!allowed[track.kind].includes(c.kind)) ctx.addIssue({ code: "custom", path: ["clips", i, "kind"], message: `a ${track.kind} track has no ${c.kind} clips` });
			const prev = sorted[k - 1]?.c;
			if (prev && prev.startMs + prev.durationMs > c.startMs) ctx.addIssue({ code: "custom", path: ["clips", i, "startMs"], message: `${c.id} starts before ${prev.id} ends` });
		});
	})
	.meta({ id: "ProtoTrack" });
export type ProtoTrack = z.infer<typeof ProtoTrack>;

export const ProtoRound = z
	.object({
		round: z.number().int().min(1).max(50),
		tracks: z.array(ProtoTrack).min(1).max(8),
		changes: PrototypeChanges.optional(),
		createdAt: z.iso.datetime({ offset: true }).optional(),
	})
	.meta({ id: "ProtoRound" });
export type ProtoRound = z.infer<typeof ProtoRound>;

export const PrototypeManifestV2 = z
	.object({
		schema: z.literal(PROTO_SCHEMA),
		title: z.string().trim().min(1).max(200),
		rounds: z.array(ProtoRound).min(1).max(50),
		sources: z
			.object({
				files: z.array(z.string().trim().min(1).max(400)).max(60).default([]),
				urls: z.array(z.string().trim().min(1).max(400)).max(20).default([]),
				blocks: z.array(BlockId).max(20).default([]),
			})
			.default({ files: [], urls: [], blocks: [] }),
		madeBy: ObjectOrigin.optional(),
		/** The canvas block it was before it was a bundle (A76), so `?block=` links still find it. */
		legacyBlockId: BlockId.optional(),
	})
	.superRefine((m, ctx) => {
		const seen = new Set<number>();
		m.rounds.forEach((r, i) => {
			if (seen.has(r.round)) ctx.addIssue({ code: "custom", path: ["rounds", i, "round"], message: `round ${r.round} is listed twice` });
			seen.add(r.round);
			const tracks = new Set<string>();
			const clips = new Set<string>();
			r.tracks.forEach((t, j) => {
				if (tracks.has(t.id)) ctx.addIssue({ code: "custom", path: ["rounds", i, "tracks", j, "id"], message: `track ${t.id} is listed twice` });
				tracks.add(t.id);
				t.clips.forEach((c, k) => {
					if (clips.has(c.id)) ctx.addIssue({ code: "custom", path: ["rounds", i, "tracks", j, "clips", k, "id"], message: `clip ${c.id} is listed twice in round ${r.round}` });
					clips.add(c.id);
				});
			});
		});
	})
	.meta({ id: "yard/proto@2" });
export type PrototypeManifestV2 = z.infer<typeof PrototypeManifestV2>;

/** A v1 manifest as v2: each round's screens become one Screen track of `V1_SCREEN_MS` clips, in order. */
export function protoFromV1(v1: PrototypeManifestV1): PrototypeManifestV2 {
	const rounds = [...v1.rounds]
		.sort((a, b) => a.round - b.round)
		.map((r) => ({
			round: r.round,
			...(r.changes ? { changes: r.changes } : {}),
			tracks: [
				{
					id: "screen",
					kind: "screen" as const,
					name: "Screens",
					clips: r.screens.map((s, i) => ({
						id: s.id,
						kind: s.page ? ("html" as const) : ("image" as const),
						src: s.page ?? s.image,
						name: s.name,
						startMs: i * V1_SCREEN_MS,
						durationMs: V1_SCREEN_MS,
						...(s.page ? { image: s.image } : {}),
						...(s.phone ? { phone: s.phone } : {}),
						...(s.capture ? { capture: true } : {}),
					})),
				},
			],
		}));
	return PrototypeManifestV2.parse({ schema: PROTO_SCHEMA, title: v1.title, rounds, sources: v1.sources });
}

export type ProtoReadResult = { ok: true; manifest: PrototypeManifestV2; from: 1 | 2 } | { ok: false; error: string };

/** Reads `prototype.json` of either version (parsed JSON); a v1 manifest comes back as v2. */
export function readProtoManifest(data: unknown): ProtoReadResult {
	const fail = (issues: readonly z.core.$ZodIssue[]) => {
		const issue = issues[0];
		return { ok: false as const, error: `${PROTOTYPE_MANIFEST}: ${issue?.path.length ? `${issue.path.join(".")}: ` : ""}${issue?.message ?? "not a manifest"}` };
	};
	if (data && typeof data === "object" && (data as { schema?: unknown }).schema === PROTO_SCHEMA) {
		const v2 = PrototypeManifestV2.safeParse(data);
		return v2.success ? { ok: true, manifest: v2.data, from: 2 } : fail(v2.error.issues);
	}
	const v1 = PrototypeManifestV1.safeParse(data);
	return v1.success ? { ok: true, manifest: protoFromV1(v1.data), from: 1 } : fail(v1.error.issues);
}

/** A round's length: where its last clip ends. */
export const roundDurationMs = (round: ProtoRound): number => Math.max(0, ...round.tracks.flatMap((t) => t.clips.map((c) => c.startMs + c.durationMs)));

/** What a prototype's index row (`prototype_meta`) is made from. */
export function protoSummary(m: PrototypeManifestV2): { rounds: number; screens: number; durationMs: number; mediaKinds: ClipKind[] } {
	const current = [...m.rounds].sort((a, b) => a.round - b.round).at(-1)!;
	const screens = current.tracks.filter((t) => t.kind === "screen").reduce((n, t) => n + t.clips.length, 0);
	const kinds = new Set<ClipKind>(m.rounds.flatMap((r) => r.tracks.flatMap((t) => t.clips.map((c) => c.kind))));
	return { rounds: m.rounds.length, screens, durationMs: roundDurationMs(current), mediaKinds: ClipKind.options.filter((k) => kinds.has(k)) };
}
