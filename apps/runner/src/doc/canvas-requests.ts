/**
 * Requests the in-box `yard-canvas` tool (`docker/box/yard-canvas.ts`) leaves
 * in `.yard/run/canvas/` for the runner to apply to the canvas of that
 * directory (the workspace, or a project). The box writes them, so they are
 * untrusted: checked here before any field becomes part of a path or names a
 * block. The runner answers each with `<name>.result.json`.
 */
import { BlockId, BlockPath, CanvasLayout, DocId, FolderPath, GoalId, NoteFile, PrototypeDir } from "@yard/shared/canvas";
import { z } from "zod";

export const CANVAS_REQUEST_DIR = ".yard/run/canvas";
export const RequestName = /^[A-Za-z0-9_-]{1,64}\.json$/;

/** A block, by its id, by its note's file (`canvas/<name>.md`) or by the file it shows (`uploads/…`). */
export const RequestTarget = z.union([BlockId, NoteFile, BlockPath.refine((p) => p !== "", "a path is required")]);

const Extract = z
	.object({
		op: z.literal("extract"),
		/** The repository's directory: under `repos/` in the workspace, in the project directory in a project. */
		repo: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/).refine((r) => r !== "." && r !== "..", "not a repository"),
		path: BlockPath.refine((p) => p !== "", "a path is required"),
		from: z.number().int().positive().optional(),
		to: z.number().int().positive().optional(),
	})
	.refine((r) => r.from === undefined || r.to === undefined || r.to >= r.from, "to must not be before from");

/** Gives a block a size; without `h` it is as tall as its content again. */
const Size = z.object({
	op: z.literal("size"),
	target: RequestTarget,
	w: z.number().int().min(120).max(1600),
	h: z.number().int().min(80).max(1600).optional(),
});

/** Gathers blocks into a new titled group, or `into` an existing one. */
const Group = z.object({
	op: z.literal("group"),
	title: z.string().trim().min(1).max(80),
	targets: z.array(RequestTarget).min(1).max(40),
	into: BlockId.optional(),
});

/** Puts a block at a place on the canvas (taking it out of its group); it moves clear when that would cover another. */
const Move = z.object({
	op: z.literal("move"),
	target: RequestTarget,
	x: z.number().int().min(-100_000).max(100_000),
	y: z.number().int().min(-100_000).max(100_000),
});

/** A connector between two blocks, with an optional label. */
const Connect = z.object({
	op: z.literal("connect"),
	from: RequestTarget,
	to: RequestTarget,
	label: z.string().trim().max(80).optional(),
});

/** Lays the canvas out, and places new blocks that way from now on. `tree` may start from a block (`root`). */
const Layout = z.object({
	op: z.literal("layout"),
	layout: CanvasLayout,
	root: RequestTarget.optional(),
});

/** Makes a tree block from an outline or JSON file of this directory, or updates the one made from it before. */
const Tree = z.object({
	op: z.literal("tree"),
	source: BlockPath.refine((p) => p !== "", "a path is required"),
	title: z.string().trim().min(1).max(200).optional(),
});

/**
 * Puts one of the workspace's monitors on the canvas: a flow (`flw_…`), a cron monitor (`cmon_…`), an insight board
 * (`ibrd_…`) or an environment (`menv_…`), or answers the block that already shows it. Only the id's shape is checked:
 * the runner cannot ask the API, and a block whose monitor is gone shows as missing.
 */
const Monitor = z.object({
	op: z.literal("monitor"),
	id: z.string().regex(/^(flw|cmon|ibrd|menv)_[0-9a-z]{6,40}$/, "not a monitor id"),
	title: z.string().trim().min(1).max(200).optional(),
});

/**
 * Puts one of the workspace's goals on the canvas (`gol_…`), or answers the block that already shows it. As for a
 * monitor, only the id's shape is checked: a block whose goal is gone says so.
 */
const Goal = z.object({
	op: z.literal("goal"),
	id: GoalId,
	title: z.string().trim().min(1).max(200).optional(),
});

/**
 * Puts a spec block on the canvas from a Markdown file of this directory, connected to the blocks it is about. A file
 * in `canvas/` stays the block's own file (a note block already showing it becomes the spec); any other file is copied.
 */
const Spec = z.object({
	op: z.literal("spec"),
	source: BlockPath.refine((p) => p !== "", "a path is required"),
	links: z.array(RequestTarget).max(40).default([]),
});

/**
 * Makes or updates a prototype block from the manifest in `dir` (`prototypes/<slug>/prototype.json`, read from the
 * workspace directory, or from the project's in a project). `block`: the block to fill (the one "Prototype" put in the
 * library); without it, the block that already shows `dir`, else the one block still without a prototype, else a new one. `links`: blocks it was made from.
 */
const Prototype = z.object({
	op: z.literal("prototype"),
	dir: PrototypeDir,
	block: BlockId.optional(),
	links: z.array(RequestTarget).max(40).default([]),
});

/**
 * A document that keeps docs: files a block into a folder of its library (and out of Uploads). A path that is no block yet
 * (a file the agent wrote) becomes one first: a note for `canvas/<name>.md`, an image for a picture, a file otherwise.
 */
const File = z.object({
	op: z.literal("file"),
	target: RequestTarget,
	folder: FolderPath,
});

/** A document that keeps docs: shows a block in a doc (by id or title), at the end or at the end of the section under a heading. */
const Place = z.object({
	op: z.literal("place"),
	target: RequestTarget,
	doc: z.union([DocId, z.string().trim().min(1).max(200)]),
	after: z.string().trim().min(1).max(200).optional(),
});

/** A document that keeps docs: its docs and its folders. */
const Docs = z.object({ op: z.literal("docs") });

export const CanvasRequest = z.union([Extract, Size, Group, Move, Connect, Layout, Tree, Monitor, Goal, Spec, Prototype, File, Place, Docs]);
export type CanvasRequest = z.infer<typeof CanvasRequest>;

/** Answers say where the block ended up; `relocated` when it was moved off the place it had or was asked for, to cover nothing. */
export type CanvasResult =
	| {
			ok: true;
			blockId: string;
			existing?: boolean;
			moved?: number;
			x?: number;
			y?: number;
			w?: number;
			h?: number;
			relocated?: true;
			edgeId?: string;
			connected?: number;
			layout?: string;
			nodes?: number;
			round?: number;
			screens?: number;
			used?: number;
			/** `file`: the folder it is filed in. `place`: the doc it was placed in. */
			folder?: string;
			docId?: string;
			/** `docs`: the docs and their files, and its folders with how many blocks each. */
			docs?: { id: string; title: string; file: string }[];
			folders?: { folder: string; count: number }[];
	  }
	| { ok: false; error: string };
