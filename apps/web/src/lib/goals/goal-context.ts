/**
 * What a goal was given (its Context row): each item's kind in a word, as every context chip says it, and what adding
 * things (dropped, or picked with Add) makes of the list. Pure.
 */
import { contextEntityOf } from "@yard/shared/contract";
import type { EntityRef } from "@yard/shared/entity";
import type { GoalDto } from "#lib/state/goals.svelte.ts";

export type GoalContextItem = GoalDto["context"][number];
type ContextRef = GoalContextItem["ref"];

const KIND_WORD: Partial<Record<ContextRef["kind"], string>> = { doc: "doc", prototype: "prototype", project: "project", research: "research", canvas: "canvas", file: "file", upload: "upload", goal: "goal", chat: "chat", monitor: "monitor", stat: "stat", url: "link", repo: "repository" };

/** The word after a chip's name: "doc", "prototype", a repository's branch ("main"), "upload". */
export function contextKind(ref: ContextRef): string {
	if (ref.kind === "block") return ref.blockType === "prototype" ? "prototype" : (ref.blockType ?? "block");
	if (ref.kind === "repo" || ref.kind === "repo-branch") return ref.repo?.ref?.name ?? "repository";
	return KIND_WORD[ref.kind] ?? ref.kind.replace(/^repo-/, "");
}

/** The list with what is given added, kept live; null when nothing new is given. */
export function withContext(current: readonly GoalContextItem[], given: readonly EntityRef[]): GoalContextItem[] | null {
	const known = new Set(current.map((row) => `${row.ref.kind}:${row.ref.id}`));
	const fresh = given.map((ref) => contextEntityOf(ref)).filter((ref) => !known.has(`${ref.kind}:${ref.id}`) && known.add(`${ref.kind}:${ref.id}`));
	return fresh.length ? [...current, ...fresh.map((ref) => ({ ref, keptAs: "live" as const }))] : null;
}
