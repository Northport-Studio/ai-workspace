/**
 * What the repository, branch and reference lists say, as rows for `Picker`: the sites that list them share one wording
 * and one set of row attributes.
 */
import type { IconName } from "../icons.ts";
import type { PickerItem } from "./Picker.svelte";

/** What a reference points at, for its icon. */
export type ReferenceKind = "image" | "file" | "link" | "note" | "context" | "code" | "repo" | "block" | "doc" | "project" | "prototype" | "canvas" | "research" | "branch" | "pr" | "issue" | "task" | "cycle" | "calendar-entry" | "conversation" | "conversation-message" | "person" | "date";

export const REFERENCE_ICON: Record<ReferenceKind, IconName> = { image: "image", file: "file", link: "link", note: "note", context: "folder", code: "code", repo: "repo", block: "note", doc: "file-text", project: "folder", prototype: "square-dashed", canvas: "grid", research: "search", branch: "branch", pr: "pull-request", issue: "issue", task: "check-circle", cycle: "refresh", "calendar-entry": "clock", conversation: "chat", "conversation-message": "chat", person: "user", date: "clock" };

export interface ReferenceOptionRow {
	id: string;
	kind: ReferenceKind;
	title: string;
	/** One fact beside the title: `Note`, a branch, a file size. */
	meta?: string;
	/** Rows with the same group stand under one heading, in the order the groups first appear. */
	group?: string;
}

export function referenceRows(rows: readonly ReferenceOptionRow[]): PickerItem[] {
	return rows.map((row) => ({ value: row.id, label: row.title, icon: REFERENCE_ICON[row.kind], ...(row.meta ? { meta: row.meta } : {}), ...(row.group ? { group: row.group } : {}), data: { "data-reference-option": row.title } }));
}

export interface RepoOptionRow {
	id: string;
	/** `owner/name`. */
	name: string;
	private?: boolean;
	/** The repository's description, when it has one. */
	description?: string;
	/** Default branch; shown when there is no description. */
	branch?: string;
	/** It already has a block on this canvas: picking it shows that block. */
	onCanvas?: boolean;
}

/** The "Create repository" row, as a value. */
export const REPO_CREATE = "+create";
/** The "Connect a repository" row, as a value. */
export const REPO_CONNECT = "+connect";

export function repoRows(rows: readonly RepoOptionRow[]): PickerItem[] {
	return rows.map((row) => ({
		value: row.id,
		label: row.name,
		mono: true,
		wrap: true,
		mark: true,
		icon: row.private ? "lock" : "github",
		facts: [...(row.onCanvas ? [{ text: "On the board", icon: "check" as const }] : []), ...(row.private !== undefined ? [{ text: row.private ? "Private" : "Public", tag: true }] : []), ...(row.description && row.branch ? [{ text: row.branch, icon: "git-branch" as const, mono: true }] : [])],
		hint: row.description || (row.branch ? `Default branch ${row.branch}` : "No description"),
		data: { "data-repo-option": row.name },
	}));
}

/** The rows after a repository list: creating one (not while its name is typed), and connecting one. */
export function repoActions(options: { canCreate?: boolean; creating?: boolean; canConnect?: boolean; query?: string; none?: boolean }): PickerItem[] {
	const asked = options.none ? options.query?.trim() : "";
	return [
		...(options.canCreate && !options.creating ? [{ value: REPO_CREATE, label: asked ? `Create repository “${asked}”` : "Create repository", icon: "plus" as const, data: { "data-repo-create": "" } }] : []),
		...(options.canConnect && !options.creating ? [{ value: REPO_CONNECT, label: "Connect a repository…", icon: "github" as const, data: { "data-repo-connect": "" } }] : []),
	];
}

export interface BranchRowOptions {
	/** A line under a branch's name: its last commit. */
	details?: Record<string, string> | undefined;
	/** Small tags after a branch's name: `default`, `PR #176`, `in a project`. */
	tags?: Record<string, string[]> | undefined;
	/** A branch icon before each name, for a list with no checks before them. */
	icon?: boolean;
}

export function branchRows(branches: readonly string[], options: BranchRowOptions = {}): PickerItem[] {
	return branches.map((branch) => ({
		value: branch,
		label: branch,
		mono: true,
		...(options.icon ? { icon: "git-branch" as const } : {}),
		...(options.details?.[branch] ? { hint: options.details[branch] } : {}),
		...(options.tags?.[branch]?.length ? { tags: options.tags[branch] } : {}),
		data: { "data-branch": branch },
	}));
}

export interface PickerModel {
	id: string;
	label: string;
	/** Short note on the right: `Fast`, `Default`. */
	hint?: string;
}

export interface PickerAgent {
	id: string;
	/** Agent product name: Claude Code, Codex, Cursor. */
	label: string;
	/** The user has linked an account for this agent. */
	connected: boolean;
	models: PickerModel[];
}

/** A model's value in the list: agent and model together. */
export const modelValue = (agent: string, model: string) => `${agent}\u0000${model}`;

export function modelRows(agents: readonly PickerAgent[]): PickerItem[] {
	return agents.flatMap((agent) => agent.models.map((model) => ({ value: modelValue(agent.id, model.id), label: model.label, group: agent.label, disabled: !agent.connected, ...(model.hint ? { meta: model.hint } : {}), data: { "data-model-row": "", "data-model-agent": agent.label } })));
}

/** Somewhere a file can be moved to: a folder, a kind's group, a doc. */
export interface MoveToOption {
	id: string;
	icon: IconName;
	label: string;
	/** At the right: "where the other 5 are", "14", "3 folders". */
	note?: string;
}

export function moveRows(group: string, options: readonly MoveToOption[]): PickerItem[] {
	return options.map((option) => ({ value: option.id, label: option.label, icon: option.icon, group, ...(option.note ? { meta: option.note } : {}), data: { "data-move-option": option.id } }));
}
