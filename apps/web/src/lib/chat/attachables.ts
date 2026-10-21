/**
 * What the attach menu's search offers in a chat: the workspace's docs, blocks, prototypes, canvases, goals and
 * projects, each marked as part of the chat's place or as from elsewhere (attached as a link: it stays where it is).
 * Picking one does what dropping it on the composer does (`dropIntoChat`).
 */
import type { Block } from "@yard/shared/canvas";
import type { ComposerAttachItem, IconName, WorkRef } from "@yard/shared/ui";
import { inRoom, type ChatRoom } from "./chat-room.ts";

export interface AttachSources {
	docs: { id: string; title: string }[];
	/** The blocks of the canvas on screen (or the workspace canvas as last seen), and the tab they are on. */
	blocks: { entries: { block: Block; title: string }[]; sheetId: string | null; sheetName: string } | null;
	canvases: { id: string; name: string }[];
	goals: { id: string; title: string }[];
	projects: { id: string; title: string; links: string[]; repoIds: string[] }[];
}

export interface Attachables {
	items: ComposerAttachItem[];
	refOf: (id: string) => WorkRef | null;
}

/** Blocks that are no context of their own: the canvas's furniture. */
const SKIP = new Set(["container", "chatlog", "setup", "mirror"]);

const ICON: Record<string, IconName> = { note: "note", image: "image", file: "file", link: "link", repo: "repo", code: "code", spec: "file-text", stat: "table", report: "file-text", tree: "list", flow: "activity", cron: "clock", insight: "table", environment: "key", goal: "target", context: "sliders" };

/** The attach menu's items for a chat in `room`. */
export function attachables(room: Pick<ChatRoom, "kind" | "id">, sources: AttachSources): Attachables {
	const project = room.kind === "project" ? sources.projects.find((p) => p.id === room.id) : undefined;
	const has = { blocks: new Set(project?.links ?? []), repos: new Set(project?.repoIds ?? []) };
	const refs = new Map<string, WorkRef>();
	const items: ComposerAttachItem[] = [];
	const add = (ref: WorkRef, icon: IconName, badge: string) => {
		const key = `${ref.kind}:${ref.id}`;
		if (refs.has(key) || (ref.id === room.id && ref.kind !== "block")) return;
		refs.set(key, ref);
		const inPlace = room.kind !== "workspace" && inRoom(room, ref, has);
		items.push({ id: key, label: ref.label || "Untitled", icon, badge: inPlace ? badgeIn(room.kind) : badge, inPlace });
	};
	for (const doc of sources.docs) add({ kind: "doc", id: doc.id, label: doc.title || "Untitled" }, "file-text", "Doc");
	if (sources.blocks) {
		const { entries, sheetId, sheetName } = sources.blocks;
		for (const { block, title } of entries) {
			if (block.archived || SKIP.has(block.type)) continue;
			if (block.type === "prototype") add({ kind: "prototype", id: block.id, label: title || "Prototype", sheetId }, "monitor", "Prototype");
			else add({ kind: "block", id: block.id, label: title || "Untitled", sheetId, blockType: block.type }, ICON[block.type] ?? "square-dashed", sheetName);
		}
	}
	for (const canvas of sources.canvases) add({ kind: "canvas", id: canvas.id, label: canvas.name || "Canvas" }, "board", "Canvas");
	for (const goal of sources.goals) add({ kind: "goal", id: goal.id, label: goal.title || "Goal" }, "target", "Goal");
	for (const p of sources.projects) add({ kind: "project", id: p.id, label: p.title || "Project" }, "layers", "Project");
	return { items, refOf: (id) => refs.get(id) ?? null };
}

/** The badge of a thing that is part of the chat's place: "In this project". */
function badgeIn(kind: ChatRoom["kind"]): string {
	return kind === "project" ? "In this project" : kind === "canvas" ? "On this canvas" : kind === "doc" ? "In this doc" : "Here";
}
