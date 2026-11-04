/**
 * The card a mention chip in the chat shows while the pointer rests on it, or while it has keyboard focus: when it
 * opens and closes (the same waits as a file link's card, `file-peek.svelte.ts`), and what it says, read from what the
 * app already holds (the canvas, the library, the repositories, the monitors). Nothing is fetched for it: a file's
 * chip is a file link and shows the file card instead. Drawn by `MentionPeek` from `@yard/shared/ui`.
 */
import { goto } from "$app/navigation";
import type { EntityRef } from "@yard/shared/entity";
import { mentionChipOf, type MentionChipProps, type MentionPeekView } from "@yard/shared/ui";
import { libraryHref } from "#lib/library/screen.svelte.ts";
import { monitorsOf } from "#lib/monitors/store.svelte.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { projectViewHref } from "#lib/workspace/view-tabs.ts";

/** Resting this long on a chip opens the card; passing over it does not. As for a file link. */
const OPEN_MS = 500;
/** Time to move from the chip onto the card. */
const CLOSE_MS = 150;

/** What a chip names: a thing of the workspace, or a person. */
export type MentionTarget = { ref: EntityRef } | { person: { id: string; name: string } };

/** What the card and a click need from the page the chat is on. */
export interface MentionHost {
	/** What the card says. Read reactively: it fills in as the lists it reads arrive. */
	describe(target: MentionTarget): MentionPeekView;
	/** Where the chip's link goes; null: a click asks `open`. */
	href(ref: EntityRef): string | null;
	open(ref: EntityRef): void;
	/** A block's type when the reference does not say it (a reply's `[[block:…]]`), so its chip says what it is. */
	blockType?(id: string): string | null;
}

let seq = 0;

/** The `data-mention-ref` a chip carries: what it names, enough to look it up again. */
export function targetOf(anchor: HTMLElement): MentionTarget | null {
	const key = anchor.dataset.mentionKey ?? "";
	if (key.startsWith("person:")) return { person: { id: key.slice(7), name: anchor.querySelector(".mention-chip-text")?.textContent?.replace(/^@/, "") ?? "" } };
	try {
		const ref = JSON.parse(anchor.dataset.mentionRef ?? "null") as EntityRef | null;
		return ref && typeof ref.kind === "string" && typeof ref.id === "string" ? { ref } : null;
	} catch {
		return null;
	}
}

export class MentionPeeks {
	/** The chip the card is open for. */
	anchor = $state<HTMLElement | null>(null);
	target = $state.raw<MentionTarget | null>(null);
	/** The card's element id, which the chip names with `aria-describedby` while it is open. */
	readonly id = `mention-peek-${++seq}`;
	#pending: HTMLElement | null = null;
	#openTimer: ReturnType<typeof setTimeout> | undefined;
	#closeTimer: ReturnType<typeof setTimeout> | undefined;

	constructor(readonly host: MentionHost) {}

	/** The chip's props for a reference: its link, and the reference itself for the card. */
	chip(given: EntityRef, extra: Partial<MentionChipProps> = {}): MentionChipProps {
		const type = given.kind === "block" && !given.blockType ? this.host.blockType?.(given.id) : null;
		const ref = type ? { ...given, blockType: type } : given;
		return mentionChipOf(ref, { href: this.host.href(ref), ref, ...extra });
	}

	/** What it names is known to be gone (a block deleted from the canvas). */
	missing(ref: EntityRef): boolean {
		return this.host.describe({ ref }).state === "missing";
	}

	/** The pointer came onto a chip. */
	hover(anchor: HTMLElement): void {
		clearTimeout(this.#closeTimer);
		if (anchor === this.anchor || anchor === this.#pending) return;
		clearTimeout(this.#openTimer);
		this.#pending = anchor;
		this.#openTimer = setTimeout(() => this.#show(anchor), OPEN_MS);
	}

	/** A chip got keyboard focus, or was tapped: no wait. */
	focus(anchor: HTMLElement): void {
		clearTimeout(this.#openTimer);
		clearTimeout(this.#closeTimer);
		this.#show(anchor);
	}

	/** The pointer left the chip or the card. */
	leave(): void {
		clearTimeout(this.#openTimer);
		this.#pending = null;
		clearTimeout(this.#closeTimer);
		if (this.anchor) this.#closeTimer = setTimeout(() => this.hide(), CLOSE_MS);
	}

	/** The pointer is on the card: it stays. */
	keep(): void {
		clearTimeout(this.#closeTimer);
	}

	hide(): void {
		clearTimeout(this.#openTimer);
		clearTimeout(this.#closeTimer);
		this.#pending = null;
		this.anchor?.removeAttribute("aria-describedby");
		this.anchor = null;
		this.target = null;
	}

	/** Opens what the open card is about. */
	open(): void {
		const target = this.target;
		this.hide();
		if (target && "ref" in target) this.host.open(target.ref);
	}

	#show(anchor: HTMLElement): void {
		this.#pending = null;
		const target = anchor.isConnected ? targetOf(anchor) : null;
		if (!target) return this.hide();
		this.anchor?.removeAttribute("aria-describedby");
		this.target = target;
		this.anchor = anchor;
		anchor.setAttribute("aria-describedby", this.id);
	}

	/** What the card shows, or null while it is closed. */
	get view(): MentionPeekView | null {
		const target = this.target;
		return target && this.anchor ? this.host.describe(target) : null;
	}
}

const FLOW_STATUS: Record<string, { tone: "ok" | "warn" | "danger" | "info" | "neutral"; label: string }> = {
	running: { tone: "info", label: "Running" },
	passed: { tone: "ok", label: "Passing" },
	failed: { tone: "danger", label: "Failing" },
	timeout: { tone: "danger", label: "Timed out" },
	error: { tone: "danger", label: "Error" },
	inconclusive: { tone: "neutral", label: "Inconclusive" },
};
const CRON_STATUS: Record<string, { tone: "ok" | "warn" | "danger" | "info" | "neutral"; label: string }> = {
	new: { tone: "neutral", label: "New" },
	healthy: { tone: "ok", label: "Healthy" },
	late: { tone: "warn", label: "Late" },
	stuck: { tone: "warn", label: "Stuck" },
	failed: { tone: "danger", label: "Failing" },
	paused: { tone: "neutral", label: "Paused" },
};

/** A block's one line of facts: a code excerpt's path, a link's address. */
function blockPreview(block: Record<string, unknown>): string | undefined {
	for (const key of ["url", "path", "file", "slug"]) if (typeof block[key] === "string" && block[key]) return block[key] as string;
	return undefined;
}

export interface MentionHostOptions {
	session: WorkspaceSession;
	workspaceId: string;
	/** `/<org>/w/<workspace>`. */
	base: string;
	/** The project the chat is in (its slug), or null for the workspace's chat: its blocks are on its own canvas. */
	project: () => string | null;
}

/** The mention host of a chat: what the app knows about a mentioned thing, and where it opens. */
export function mentionHost(options: MentionHostOptions): MentionHost {
	const { session, workspaceId, base } = options;
	const docHref = (id: string) => libraryHref(base, session.sheets?.homeOfDoc(id) ?? null, { doc: id });
	return {
		describe(target) {
			if ("person" in target) return { kindLabel: "Person", icon: "user", heading: target.person.name, location: "In this chat", state: "ready" };
			const ref = target.ref;
			const chip = mentionChipOf(ref);
			const own = { kindLabel: chip.kindLabel, icon: chip.icon, heading: ref.label ?? ref.id };
			switch (ref.kind) {
				case "block": {
					const project = options.project();
					const entries = project ? null : session.canvasBlocks;
					const entry = entries?.find((one) => one.block.id === ref.id);
					if (entry) return { ...own, heading: entry.title || own.heading, location: session.sheet?.name ? `Canvas · ${session.sheet.name}` : "Workspace canvas", preview: blockPreview(entry.block as unknown as Record<string, unknown>), state: "ready" };
					// The workspace canvas is read and it is not there: deleted. A project's own canvas is not held here.
					if (entries && !ref.scope?.sheetId) return { ...own, location: "Workspace canvas", state: "missing" };
					return { ...own, location: project ? "This project's canvas" : "Canvas", state: entries === null && !project ? "loading" : "ready" };
				}
				case "doc": {
					const docs = session.sheets?.library.docs;
					const doc = docs?.find((one) => one.id === ref.id);
					if (!doc) return { ...own, location: "Docs", state: docs ? "ready" : "loading" };
					return { ...own, heading: doc.untitled ? "Untitled" : doc.title, location: "Docs", preview: doc.excerpt || undefined, details: doc.createdAt ? [`Created ${new Date(doc.createdAt).toLocaleDateString()}`] : [], state: "ready" };
				}
				case "prototype": {
					const one = session.sheets?.library.prototypes.find((p) => p.id === ref.id);
					return { ...own, heading: one?.title ?? own.heading, location: "Prototypes", details: one ? [`Round ${one.round}`] : [], state: "ready" };
				}
				case "repo": {
					const sources = sourcesOf(workspaceId);
					const mounted = sources.repos.find((one) => one.repo.id === ref.id || one.repo.slug === ref.id);
					if (!mounted) return { ...own, location: "Repository", state: sources.loaded ? "ready" : "loading" };
					return { ...own, heading: mounted.repo.fullName, location: mounted.repo.slug, preview: mounted.repo.description ?? undefined, details: [`Default branch ${mounted.repo.defaultBranch}`, mounted.repo.private ? "Private" : "Public"], state: "ready" };
				}
				case "monitor": {
					const monitors = monitorsOf(workspaceId);
					const flow = monitors.flows.find((one) => one.id === ref.id);
					if (flow) return { ...own, heading: flow.name, location: "Monitors", status: flow.lastRun ? (FLOW_STATUS[flow.lastRun.status] ?? null) : { tone: "neutral", label: "Not run yet" }, details: [`${flow.stepCount} step${flow.stepCount === 1 ? "" : "s"}`], state: "ready" };
					const cron = monitors.cron.find((one) => one.id === ref.id);
					if (cron) return { ...own, heading: cron.name, location: "Monitors", status: CRON_STATUS[cron.status] ?? null, state: "ready" };
					const env = monitors.environments.find((one) => one.id === ref.id);
					if (env) return { ...own, heading: env.name, location: "Monitors", state: "ready" };
					return { ...own, location: "Monitors", state: "ready" };
				}
				case "url":
					return { ...own, location: "Link", preview: ref.id, state: "ready" };
				default:
					return { ...own, state: "ready" };
			}
		},
		blockType(id) {
			return options.project() ? null : (session.canvasBlocks?.find((one) => one.block.id === id)?.block.type ?? null);
		},
		href(ref) {
			if (ref.kind === "doc") return docHref(ref.id);
			if (ref.kind === "monitor") return `${base}/monitors`;
			if (ref.kind === "url") return /^https?:\/\//i.test(ref.id) ? ref.id : null;
			return null;
		},
		open(ref) {
			if (ref.kind === "block") {
				const project = options.project();
				if (project) void goto(projectViewHref(base, project, "sheet"));
				else session.showOnCanvas(ref.id);
				return;
			}
			if (ref.kind === "url") {
				if (/^https?:\/\//i.test(ref.id)) window.open(ref.id, "_blank", "noopener,noreferrer");
				return;
			}
			const href = this.href(ref);
			if (href) void goto(href);
		},
	};
}
