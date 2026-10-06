/**
 * Requests the in-box `yard-canvas` tool (`docker/box/yard-canvas.ts`) leaves
 * in `.yard/run/canvas/` for the runner to apply to the canvas of that
 * directory (the workspace, or a project). The box writes them, so they are
 * untrusted: checked here before any field becomes part of a path or names a
 * block. The runner answers each with `<name>.result.json`.
 */
import { BlockId, BlockPath, NoteFile } from "@yard/shared/canvas";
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

/** Moves a block on the canvas itself to `x`,`y`, or the free place nearest it. */
const Move = z.object({
	op: z.literal("move"),
	target: RequestTarget,
	x: z.number().int().min(-100_000).max(100_000),
	y: z.number().int().min(-100_000).max(100_000),
});

/** Draws an arrow from one block to another (or relabels it); `remove` takes it away. */
const Connect = z.object({
	op: z.literal("connect"),
	from: RequestTarget,
	to: RequestTarget,
	label: z.string().trim().min(1).max(80).optional(),
	remove: z.boolean().optional(),
});

/** Arranges `root` and the blocks its arrows reach as a tree growing to the right (`treeLayout`). */
const Layout = z.object({
	op: z.literal("layout"),
	kind: z.literal("tree"),
	root: RequestTarget,
});

export const CanvasRequest = z.union([Extract, Size, Group, Move, Connect, Layout]);
export type CanvasRequest = z.infer<typeof CanvasRequest>;

/** Answers say where the block ended up; `relocated` when it was moved off the place it had or was asked for, to cover nothing. */
export type CanvasResult = { ok: true; blockId: string; existing?: boolean; moved?: number; x?: number; y?: number; w?: number; h?: number; relocated?: true; to?: string; removed?: true } | { ok: false; error: string };
