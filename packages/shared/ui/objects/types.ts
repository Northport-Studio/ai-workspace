/** Pane's object, agent and run vocabulary (packages/pane/docs/component-api.md, "Objects and agents"). */
import type { IconName } from "../icons.ts";

/** What a reference points at; each has its colour (`--o-<type>`) and icon. */
export type ObjectType =
	| "issue"
	| "doc"
	| "file"
	| "message"
	| "prototype"
	| "person"
	| "run"
	| "test"
	| "canvas"
	| "flow"
	| "app"
	| "photo"
	| "folder"
	| "agent"
	| "channel"
	| "branch"
	/** A paragraph of a doc (`DOC-12¶3`). */
	| "paragraph"
	/** A screen of a prototype. */
	| "screen";
/** Whether the thing a chip points at can be opened: `ok`, gone (`missing`), not yours to see (`no-access`), `archived`, or still being looked up (`loading`). */
export type ObjectState = "ok" | "missing" | "no-access" | "archived" | "loading";
/** A Yard bundle's kind and its file suffix: `doc` .ydoc, `proto` .yproto, `item` .item, `flow` .flow. */
export type BundleType = "doc" | "proto" | "item" | "flow";
/** A label hue, 1 to 8 (`.p-hue<n>`: `--label-<n>`): a project's dot, a person's avatar. */
export type Hue = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
export type RunStatus = "running" | "done" | "failed" | "waiting";
export type StepStatus = "done" | "failed" | "running" | "pending";

/** An agent's mark as data (`AgentMark` of `@yard/pane/tokens`): a two-letter glyph or a sprite icon, on its own colour. */
export interface AgentMarkData {
	label: string;
	/** CSS colours: normally `var(--provider-*)` and `var(--on-accent)`. */
	bg: string;
	fg: string;
	icon?: IconName;
}

/** An agent account a person can start work with: the agent (a provider of the agent catalog), the account's name, and whose it is. */
export interface AgentAccountChoice {
	agent: string;
	account: string;
	/** "Yours", "Team", a person's name: shown at the end of the row. */
	owner?: string;
	/** The account's key no longer works: listed, but it cannot be chosen ("key expired"). */
	expired?: boolean;
}

export const OBJECT_ICONS: Record<ObjectType, IconName> = {
	issue: "circle-dot",
	doc: "file-text",
	file: "file",
	message: "message-square",
	prototype: "frame",
	person: "user",
	run: "activity",
	test: "flask-conical",
	canvas: "frame",
	flow: "workflow",
	app: "app-window",
	photo: "image",
	folder: "folder",
	agent: "bot",
	channel: "hash",
	branch: "git-branch",
	paragraph: "text-quote",
	screen: "monitor",
};

/** The icon that replaces the type's when the chip cannot be opened. */
export const STATE_ICONS: Partial<Record<ObjectState, IconName>> = { missing: "circle-slash", "no-access": "lock", archived: "archive" };

export const BUNDLE_KINDS: Record<BundleType, { icon: IconName; ext: string }> = {
	doc: { icon: "file-text", ext: ".ydoc" },
	proto: { icon: "frame", ext: ".yproto" },
	item: { icon: "circle-dot", ext: ".item" },
	flow: { icon: "workflow", ext: ".flow" },
};
