/**
 * What context is: files. A kind names the files that are a thing (`files`) and the things it depends on
 * (`children`); the resolver follows them into a `ContextPlan`, the list of every file a turn or a project gets,
 * why each is there, and what was left out. Paths are relative to the workspace home (a sheet's files are under
 * `sheets/<id>/`), or to a repository's directory for a repository file.
 */
import type { Block } from "../canvas/model.ts";
import type { EntityRef } from "./ref.ts";

/** How a file reaches the agent: copied into a project, a repository checked out read-only, or named where it is. */
export type ContextFileMode = "copy" | "checkout" | "name";

export interface ContextFile {
	/** From the root: `docs/spec.md`, `prototypes/login/round-2/form.html`, a repository's `src/a.ts`. */
	path: string;
	root: "home" | "repo";
	/** A repository's directory name under `repos/`, for a repository file or checkout. */
	repo?: string;
	/** The branch, pull request head or commit a repository file is read at. */
	ref?: string;
	/** The lines of a repository file that matter, named in the manifest. */
	lines?: { from: number; to?: number };
	/** The thing it belongs to. */
	entity: EntityRef;
	/** The thing that depends on it; absent when it was given directly. */
	via?: EntityRef;
	/** Written by a kind's `generate` into `.yard/context/`. */
	generated?: boolean;
	mode: ContextFileMode;
}

export type LeftOutReason = "budget" | "depth" | "missing" | "no access";

export interface ContextPlan {
	/** What was given, as things. */
	entities: EntityRef[];
	/** The closure: every file once. */
	files: ContextFile[];
	leftOut: { ref: EntityRef; reason: LeftOutReason }[];
}

/**
 * What a kind's parts read. The resolver's host (the API) supplies it; a part that needs something a host does not
 * have gets null and gives nothing.
 */
export interface KindHost {
	/** The block a block ref names, from the document of its sheet; null when it is gone or may not be read. */
	block(ref: EntityRef): Block | null;
}

/** Where a sheet's files are, from the workspace home: "" for the workspace's own document. */
export const sheetPrefix = (sheetId: string | null | undefined): string => (sheetId ? `sheets/${sheetId}/` : "");

/** One key per file of a plan. */
export const contextFileKey = (file: Pick<ContextFile, "root" | "repo" | "ref" | "path">): string => `${file.root}:${file.repo ?? ""}:${file.ref ?? ""}:${file.path}`;
