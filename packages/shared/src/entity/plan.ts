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
	/** Written by a kind's `generate` into `GENERATED_DIR`. */
	generated?: boolean;
	mode: ContextFileMode;
}

export type LeftOutReason = "budget" | "depth" | "missing" | "no access";

export interface ContextPlan {
	/** What was given, as things. */
	entities: EntityRef[];
	/** Every thing visited, given or followed, in the order it was reached. */
	items: ContextItem[];
	/** The closure: every file once. */
	files: ContextFile[];
	/** What could not be given, and why. */
	leftOut: { ref: EntityRef; reason: LeftOutReason; via?: EntityRef }[];
	/** Files a kind writes because the thing has none of its own (`generate`): the host writes them where the plan is read. */
	generated: { path: string; text: string }[];
}

/**
 * Where generated context files go, from the root the plan is read from. Under `.yard/run/`, which no history
 * tracks: a stat's last result or a monitor's last failure is written for the turn, never committed.
 */
export const GENERATED_DIR = ".yard/run/context";

/** One thing the resolver visited: what it is, what pulled it in, and its own files. */
export interface ContextItem {
	ref: EntityRef;
	/** The kind's label ("Note", "Doc"), and what it is called. */
	kind: string;
	title: string;
	/** The thing that depends on it; absent when it was given. */
	via?: EntityRef;
	/** How many steps from what was given. */
	depth: number;
	files: ContextFile[];
	/** What the kind says the agent finds in its files (`about`). */
	about?: string;
}

/** A doc as the resolver reads it: where its file is, and what it references (the parts asked for, when narrowed). */
export interface HostDoc {
	title: string;
	/** From the workspace home: `docs/<slug>.md`, or under `sheets/<id>/` for a doc kept apart. */
	path: string;
	/** Every thing its text references or places, in order. */
	references: EntityRef[];
}

/**
 * What a kind's parts read. The resolver's host (the API, over the workspace's documents) supplies it, already
 * limited to what the person asking may open: a method returns null (or nothing) for what is gone or not theirs.
 * Every method may answer at once or with a promise.
 */
export interface KindHost {
	/** The block a block ref names, from the document of its sheet. */
	block(ref: EntityRef): Block | null | Promise<Block | null>;
	/** What a thing is called now (a note by its text), when the host knows better than the thing's own title. */
	title?(ref: EntityRef, block: Block | null): string | null | Promise<string | null>;
	/** Whether the sheet a ref is on may be opened at all: false makes it "no access" rather than "missing". */
	canOpen?(sheetId: string | null): boolean | Promise<boolean>;
	/** The things a note's text references or attaches (`![…](uploads/…)`, `[[block:…]]`), in order. */
	noteReferences?(ref: EntityRef): EntityRef[] | Promise<EntityRef[]>;
	/** What is attached to a thing (a task's Attach: links of relation `attached`), as the person may open it. Never what it mentions. */
	attached?(ref: EntityRef): EntityRef[] | Promise<EntityRef[]>;
	/** The blocks inside a group, and the blocks a spec's connectors lead to. */
	members?(ref: EntityRef): EntityRef[] | Promise<EntityRef[]>;
	specLinks?(ref: EntityRef): EntityRef[] | Promise<EntityRef[]>;
	/** The block a mirror shows, on its own sheet; null when it is turned off, gone or not the person's to open. */
	mirrorSource?(ref: EntityRef): EntityRef | null | Promise<EntityRef | null>;
	/** A doc, read from the document that keeps it. */
	doc?(ref: EntityRef): HostDoc | null | Promise<HostDoc | null>;
	/** The top-level blocks of a canvas or an investigation's sheet that are context. */
	sheetBlocks?(ref: EntityRef): EntityRef[] | Promise<EntityRef[]>;
	/** A repository's directory name under `repos/`. */
	repoSlug?(repoId: string): string | undefined;
	/** The file of an entity in the store, as the person asking may see it (`mod-kinds.ts`). */
	entity?(ref: EntityRef): { path: string; text: string } | null | Promise<{ path: string; text: string } | null>;
}

/** Where a sheet's files are, from the workspace home: "" for the workspace's own document. */
export const sheetPrefix = (sheetId: string | null | undefined): string => (sheetId ? `sheets/${sheetId}/` : "");

/** One key per file of a plan. */
export const contextFileKey = (file: Pick<ContextFile, "root" | "repo" | "ref" | "path">): string => `${file.root}:${file.repo ?? ""}:${file.ref ?? ""}:${file.path}`;
