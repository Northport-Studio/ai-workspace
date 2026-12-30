/**
 * Home's two lists. Needs you: everything that waits on the person in one place, a project asking a question, a
 * spec waiting for review, a project ready to review, each with its one action.
 * Recent files: what was opened or made lately, with its kind, who made it when that is known, and when.
 */
import type { HomeListRow, StatusTone } from "@yard/shared/ui";
import type { EntityRef } from "@yard/shared/entity";
import { AGENT_CATALOG } from "@yard/shared/contract";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";

import { projectGroup, projectStatus } from "./project-groups.ts";

const agentName = (provider: string | null | undefined): string | undefined => (provider ? (AGENT_CATALOG.find((agent) => agent.provider === provider)?.name ?? provider) : undefined);

type NeedsYou = { label: string; tone: StatusTone; action: string };

/** What a project needs from the person, and the button that does it; null when it needs nothing. */
export function projectNeed(container: Pick<ContainerDto, "status" | "agentState" | "flow" | "criteria" | "setup" | "unstarted"> & { repos?: ContainerDto["repos"] }): NeedsYou | null {
	const group = projectGroup(container);
	if (group === "needs_you") {
		const { kind } = projectStatus(container);
		if (kind === "setup_failed" || kind === "error") return { label: "Stopped with an error", tone: "danger", action: "Open" };
		return { label: "Asks a question", tone: "warn", action: "Answer" };
	}
	if (group === "review") return { label: "Ready to review", tone: "ok", action: "Review" };
	// A spec written and waiting: the project starts once it is reviewed.
	if (container.status === "draft" && container.flow === "spec" && !container.unstarted && container.agentState !== "running") return { label: "Spec waits for review", tone: "warn", action: "Review spec" };
	return null;
}

/** Questions first, then specs and mods to sign in to again, then what is ready to review; newest first within each. */
const ORDER: Record<string, number> = { "Asks a question": 0, "Stopped with an error": 0, "Spec waits for review": 1, "Sign in again": 1, "Ready to review": 2 };

/** A row of Needs you with when it last changed, to sort by; the organisation's page merges these from every workspace. */
export type NeedsYouEntry = HomeListRow & { at: string };

/** Questions first, then specs, then what is ready to review; newest first within each. */
export function sortNeedsYou<T extends { at: string }>(rows: T[], status: (row: T) => HomeListRow["status"]): T[] {
	const rank = (row: T) => ORDER[status(row)?.label ?? ""] ?? 3;
	return rows.sort((a, b) => rank(a) - rank(b) || b.at.localeCompare(a.at));
}

/** A row that waits for an answer or a decision, not one only ready to review. */
export const waitsOnYou = (row: Pick<HomeListRow, "status">): boolean => (ORDER[row.status?.label ?? ""] ?? 3) < 2;

/** A doc, prototype, research or sheet whose chat asks the person something (the sidebar's `asking`). */
export interface AskingItem {
	kind: "doc" | "prototype" | "research" | "canvas";
	id: string;
	title: string;
	href: string;
}

const ASKING: Record<AskingItem["kind"], { word: string; icon: NonNullable<HomeListRow["icon"]>; ref: EntityRef["kind"] }> = {
	doc: { word: "Doc", icon: "sticky-note", ref: "doc" },
	prototype: { word: "Prototype", icon: "monitor", ref: "prototype" },
	research: { word: "Research", icon: "search", ref: "canvas" },
	canvas: { word: "Sheet", icon: "sheet", ref: "canvas" },
};

/** A mod whose change asked the person to give a key or sign in again (`ModReauthList`). */
export interface ReauthItem {
	modId: string;
	name: string;
	asks: string[];
	since: string;
}

/** Needs you's rows of one workspace, unsorted (see `sortNeedsYou`). */
export function needsYouEntries(
	containers: readonly ContainerDto[],
	links: { project: (slug: string) => string; mod?: (id: string) => string },
	open: (href: string) => void,
	asking: readonly AskingItem[] = [],
	reauth: readonly ReauthItem[] = [],
): NeedsYouEntry[] {
	const rows: NeedsYouEntry[] = [];
	for (const container of containers) {
		if (container.closedAt) continue;
		const need = projectNeed(container);
		if (!need) continue;
		const href = links.project(container.slug);
		const ref: EntityRef = { kind: "project", id: container.slug, label: container.title };
		rows.push({ key: `project:${container.slug}`, ref, icon: "layers", label: container.title, href, status: { label: need.label, tone: need.tone }, who: agentName(container.agent?.provider), action: { label: need.action, onclick: () => open(href) }, data: { "data-home-row": container.slug }, at: container.updatedAt });
	}

	// Its chat's question has no time of its own here: these sort after the projects that ask.
	for (const item of asking) {
		const known = ASKING[item.kind];
		rows.push({ key: `${item.kind}:${item.id}`, ref: { kind: known.ref, id: item.id, label: item.title }, icon: known.icon, label: item.title, href: item.href, status: { label: "Asks a question", tone: "warn" }, who: known.word, action: { label: "Answer", onclick: () => open(item.href) }, data: { "data-home-row": item.id }, at: "" });
	}

	// A change of a mod asked for more access: its Keys tab has Re-authorise mine.
	if (links.mod) {
		for (const item of reauth) {
			const href = `${links.mod(item.modId)}?tab=keys`;
			rows.push({ key: `mod:${item.modId}`, icon: "key", label: item.name, href, status: { label: "Sign in again", tone: "warn" }, who: `Mod · ${item.asks.join(", ")}`, action: { label: "Re-authorise", onclick: () => open(href) }, data: { "data-home-row": `mod:${item.modId}` }, at: item.since });
		}
	}
	return rows;
}

export function needsYouRows(
	containers: readonly ContainerDto[],
	links: { project: (slug: string) => string; mod?: (id: string) => string },
	open: (href: string) => void,
	asking: readonly AskingItem[] = [],
	reauth: readonly ReauthItem[] = [],
): HomeListRow[] {
	return sortNeedsYou(needsYouEntries(containers, links, open, asking, reauth), (row) => row.status).map(({ at: _, ...row }) => row);
}
