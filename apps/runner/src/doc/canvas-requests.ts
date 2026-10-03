/**
 * Requests the in-box `yard-canvas` tool (`docker/box/yard-canvas.ts`) leaves
 * in `.yard/run/canvas/` for the runner to apply to the workspace canvas. The
 * box writes them, so they are untrusted: checked here before any field
 * becomes part of a path. The runner answers each with `<name>.result.json`.
 */
import { BlockPath } from "@yard/shared/canvas";
import { z } from "zod";

export const CANVAS_REQUEST_DIR = ".yard/run/canvas";
export const RequestName = /^[A-Za-z0-9_-]{1,64}\.json$/;

export const CanvasRequest = z
	.object({
		op: z.literal("extract"),
		/** The repository's directory under `repos/`, as the prompt lists it. */
		repo: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/).refine((r) => r !== "." && r !== "..", "not a repository"),
		path: BlockPath.refine((p) => p !== "", "a path is required"),
		from: z.number().int().positive().optional(),
		to: z.number().int().positive().optional(),
	})
	.refine((r) => r.from === undefined || r.to === undefined || r.to >= r.from, "to must not be before from");
export type CanvasRequest = z.infer<typeof CanvasRequest>;

export type CanvasResult = { ok: true; blockId: string; existing: boolean } | { ok: false; error: string };
