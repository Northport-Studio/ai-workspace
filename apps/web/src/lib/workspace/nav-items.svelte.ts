/**
 * The rows of the workspace sidebar, and what their ⋯ menu (`NavItemMenu`) and a drag do with them.
 *
 * - **Groups**: Docs, Prototypes, Projects, Research and Canvases, each the workspace's whole list. A doc or prototype
 *   is kept in a document of docs (`NavDoc.sheetId`): the workspace's own (null), or one kept apart.
 * - **What a row stands for** is a `WorkRef`: the chip it becomes in the work composer, and the dragged item.
 * - **The menu's commands** act through what is open: the work draft (`session.work`), the docs on screen and their
 *   chat column (`session.library`), the workspace chat (`session.chat`). A command that needs the chat column goes to
 *   the doc page of the item's document first. What changes that document (rename a prototype, duplicate or tick a
 *   doc, place a reference) is offered only while it is on screen.
 */
import { investigationHref, investigationOf } from "./investigations.ts";
import { tabHref } from "./places.ts";
import { tick } from "svelte";
import * as Y from "yjs";
import { addDoc, docsMap, pageFragment, updateBlock, type Block, type DocMeta } from "@yard/shared/canvas";
import type { Reference } from "@yard/shared/doc";
import { docNodeOf, itemOfWorkRef, setItemDrag, type NavDoc, type NavItemFact, type NavItemKind, type NavItemTarget, type StatusTone, type WorkRef } from "@yard/shared/ui";
import { api } from "#lib/api.ts";
import { queueCaption } from "#lib/container/merge-queue.ts";
import { planStep, projectPlan } from "#lib/container/progress.ts";
import { holdCanvas, KEEP_MS } from "#lib/library/canvas-hold.ts";
import { detachedCanvas, type CanvasState } from "#lib/canvas/canvas.svelte.ts";
import type { LibraryScreen } from "#lib/library/nav-props.svelte.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import { goalStatus, type GoalDto } from "#lib/state/goals.svelte.ts";
import { agentTime, goalCost, goalState } from "#lib/goals/goal-page.ts";
import { copyText } from "#lib/format/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { relativeTime } from "./time.ts";
import { refOfRow } from "#lib/chat/mentionables.ts";
import { dropIntoChat } from "#lib/chat/drop-context.ts";
import { when } from "#lib/state/when.svelte.ts";
import { projectStatus } from "./project-groups.ts";
import { projectState } from "./project-card.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import { tabName } from "#lib/state/sheets.svelte.ts";
import { attachTargetOf, routeDrop, targetLabel, type AttachTarget } from "./nav-attach.ts";
import { contextEntityOf } from "@yard/shared/contract";
import { entityOfFlat } from "@yard/shared/entity";

/** A prototype's own page; `home` is the document it is kept in when it is not the workspace's own. */
export const prototypeHref = (base: string, home: string | null, block: string): string => `${base}/prototypes/${encodeURIComponent(block)}${home ? `?sheet=${encodeURIComponent(home)}` : ""}`;

/** A project as a row: "needs you" in the warning colour while it waits for an answer, a dot while it runs. */
export function projectRow(session: WorkspaceSession, container: ContainerDto, current: boolean): NavDoc {
	return {
		id: container.id,
		title: container.title || container.slug,
		href: session.containerHref(container.slug),
		icon: "layers",
		kind: "project",
		current,
		running: container.agentState === "running",
		// Where the work stands, so what is left to do reads from the row: "step 3/5" while its agent works on a plan, else
		// "Needs input", "Spec ready", "Push", "Open PR", "Merged", "Done".
		note: queueNote(container) ?? stepNote(container) ?? workNote(container),
		card: { kind: "Work", title: container.title || container.slug, project: projectState(container) },
		menu: true,
	};
}

/** A goal's own page. */
export const goalHref = (base: string, goalId: string): string => `${base}/g/${encodeURIComponent(goalId)}`;

const GOAL_TONE = { warning: "warn", info: "info", neutral: "neutral", success: "ok", danger: "danger" } as const satisfies Record<ReturnType<typeof goalStatus>["tone"], StatusTone>;

const GOAL_HEALTH = { "on-track": "On track", "at-risk": "At risk", "off-track": "Off track" } as const;

/**
 * A goal as a row of the Goals section: its title and where it stands ("Needs you", "Paused", "Working", "Goal met"),
 * with a ⋯ menu and a card that previews it: its sentence, its state, projects and criteria, health and agent time.
 */
export function goalRow(base: string, goal: GoalDto, current: boolean): NavDoc {
	const status = goalStatus(goal);
	const title = goal.title || "Untitled goal";
	const facts = [
		{ label: "Now", value: goalState(goal).label },
		goal.projects.total > 0 && { label: "Projects", value: `${goal.projects.done} of ${goal.projects.total} done` },
		goal.criteria.total > 0 && { label: "Criteria", value: `${goal.criteria.met} of ${goal.criteria.total} met` },
		goal.health && { label: "Health", value: GOAL_HEALTH[goal.health] },
		goal.usage.turns > 0 && { label: "Agent time", value: `${agentTime(goal.usage.agentMs)}, ${goalCost(goal.usage.costUsd)}` },
		{ label: "Set", value: [goal.createdBy?.name, relativeTime(goal.createdAt)].filter(Boolean).join(", ") },
	].filter((fact): fact is { label: string; value: string } => !!fact && !!fact.value);
	return {
		id: goal.id,
		title,
		href: goalHref(base, goal.id),
		icon: "target",
		kind: "goal",
		current,
		note: { label: status.label, tone: GOAL_TONE[status.tone] },
		card: { kind: "Goal", title, text: goal.openQuestion ?? goal.statement, facts, links: [{ label: "Open the goal", href: goalHref(base, goal.id) }] },
		menu: true,
	};
}

/** The row's state in a few words: the project's status, with a drafted spec called "Spec ready". */
function workNote(container: ContainerDto): { label: string; tone: StatusTone } {
	const { label, tone, kind } = projectStatus(container);
	return kind === "draft" && container.criteria?.total ? { label: "Spec ready", tone: "info" } : { label, tone };
}

/** The step its agent is at, of how many ("step 3/5"), while the agent works on a plan. */
function stepNote(container: ContainerDto): NavDoc["note"] {
	if (container.agentState !== "running") return undefined;
	const step = planStep(projectPlan(container));
	return step ? { label: `step ${step.at}/${step.of}`, tone: "neutral" } : undefined;
}

const QUEUE_TONE = { accent: "neutral", amber: "warn", red: "danger" } as const;

/** Where a project is in the merge queue, in a few words at the right of its row. */
function queueNote(container: ContainerDto): NavDoc["note"] {
	const caption = queueCaption(container);
	return caption ? { label: caption.label, tone: QUEUE_TONE[caption.tone] } : undefined;
}

/** The prototypes of the docs on screen, as rows. */
export function prototypeRows(screen: LibraryScreen, base: string): NavDoc[] {
	const { library } = screen;
	const home = library.host.homeId();
	return library.canvas.blocks
		.filter((block) => block.type === "prototype" && !block.archived)
		// Newest first, the same order the server lists the prototypes in, so a row does not move when the list is read from the other source.
		.toSorted((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || a.id.localeCompare(b.id))
		.map((block) => ({ id: block.id, title: library.titleOf(block) || "Prototype", href: prototypeHref(base, home, block.id), icon: "monitor", kind: "prototype", current: screen.prototypeId === block.id, running: !!library.canvas.prototypes.working(block as Extract<Block, { type: "prototype" }>), menu: true, sheetId: home }));
}

const kindOf = (item: NavDoc): NavItemKind => item.kind ?? "doc";

/** The id of "Your context" among the targets of "Attach to…". */
const CONTEXT_TARGET = "context";

/** What the ⋯ menu shows and does for one row. Every command is left out where it cannot act. */
export interface NavItemMenuModel {
	kind: NavItemKind;
	/** The document it is kept in, by name, when it is not the workspace's own. */
	place?: string;
	edited?: string;
	references?: number;
	/** A line of its words: a doc's opening. */
	summary?: string;
	/** What the menu's head tells about it besides its kind (`detailsOf`). */
	facts?: NavItemFact[];
	targets: NavItemTarget[];
	/** "Attach to…": your context, the projects and the docs it can be attached to; the same action as dropping it on them. */
	attachTargets?: NavItemTarget[];
	onattach?: (target: NavItemTarget) => void;
	pinned?: boolean;
	onpin?: () => void;
	ticked?: boolean;
	/** A goal: paused now, and pausing or resuming it. */
	paused?: boolean;
	onpause?: () => void;
	archiveLabel?: string;
	onstartwork?: () => void;
	onnewchat?: () => void;
	onopenbeside?: () => void;
	onaddtocomposer?: () => void;
	onmention?: () => void;
	onreference?: (target: NavItemTarget) => void;
	oncopylink: () => void;
	onrename?: () => void;
	onduplicate?: () => void;
	ontick?: () => void;
	onarchive?: () => void;
	ondelete?: () => void;
}

export class NavItemActions {
	constructor(
		readonly session: WorkspaceSession,
		/** `/<org>/w/<workspace>`. */
		readonly base: string,
		/** Goes somewhere in the workspace (and closes a drawer). */
		readonly navigate: (href: string) => Promise<unknown> | void,
	) {}

	/** The docs on screen when they are those of `home` on the doc page (it has the chat column), else null. */
	#screen(home: string | null): LibraryScreen | null {
		const screen = this.session.library;
		return screen && !screen.away && screen.library.host.homeId() === home ? screen : null;
	}

	/** The docs on screen, on any of their pages, when they are those of `home`. */
	#loaded(home: string | null): LibraryScreen | null {
		const screen = this.session.library;
		return screen && screen.library.host.homeId() === home ? screen : null;
	}

	/** The doc page of `home` (on `docId`, when given), going there first when it is not on screen. */
	async #open(home: string | null, href: string, docId?: string): Promise<LibraryScreen | null> {
		const ready = () => {
			const screen = this.#screen(home);
			return screen && (!docId || screen.library.docId === docId) ? screen : null;
		};
		if (ready()) return ready();
		await this.navigate(href);
		const screen = await when(ready);
		// The column settles on the doc it landed on (its newest chat) before a command changes it.
		await tick();
		return screen;
	}

	/** The docs of `home` ready to change: those on screen, else `href` (a row's own page among them) opened first. Null if they never sync. */
	async editable(home: string | null, href: string): Promise<LibraryScreen | null> {
		const ready = () => {
			const screen = this.#loaded(home);
			return screen && !screen.library.readOnly ? screen : null;
		};
		if (ready()) return ready();
		await this.navigate(href);
		return when(ready);
	}

	/** The doc page of `home`, with these search params. */
	#libraryHref(home: string | null, params: Record<string, string> = {}): string {
		// The bare address is Home now: a doc has a page of its own, and the page of `home`'s docs is any doc of it.
		const { doc, ...rest } = params;
		const target = doc ?? this.session.sheets?.library?.docs.find((row) => (row.sheetId ?? null) === home)?.id;
		const url = new URL(target ? `${this.base}/docs/${encodeURIComponent(target)}` : this.base, "http://x");
		if (home) url.searchParams.set("sheet", home);
		for (const [key, value] of Object.entries(rest)) url.searchParams.set(key, value);
		return `${url.pathname}${url.search}`;
	}

	/** What a row stands for, as a chip of the work composer and on a drag. */
	ref(item: NavDoc): WorkRef {
		// Rows of no item (a chat, a monitor, a view) are never dragged: the sidebar refuses them before this.
		return refOfRow(item);
	}

	/** The row a registered drop target stands for, named by its own title: the drop hands over only its kind and id. */
	targetRef(kind: AttachTarget, id: string): WorkRef {
		const { session } = this;
		const sheets = session.sheets;
		const label = targetLabel(kind, id, {
			doc: (doc) => (session.library?.library.docs.find((row) => row.id === doc) ?? sheets?.library.docs.find((row) => row.id === doc))?.title,
			prototype: (proto) => sheets?.library.prototypes.find((row) => row.id === proto)?.title,
			project: (project) => {
				const container = session.containers.find((row) => row.id === project);
				return container ? container.title || container.slug : undefined;
			},
			sheet: (sheetId) => {
				const sheet = sheets?.byId(sheetId);
				return sheet ? (investigationOf(sheet, sheets)?.title ?? tabName(sheet)) : undefined;
			},
		});
		return { kind, id, label, ...(kind === "prototype" ? { sheetId: sheets?.homeOfPrototype(id) ?? null } : {}) };
	}

	/**
	 * The open chat composer, to attach a row to its next message as a chip (what dropping the row on it does): the doc
	 * chat column on a doc page (its new chat made first), else the workspace chat while it is open.
	 */
	#mentionTarget(): { add: (ref: WorkRef) => void } | null {
		const screen = this.session.library;
		if (screen && !screen.away) {
			const tab = screen.chats.activeTab;
			const room = screen.library.docId ? { kind: "doc" as const, id: screen.library.docId } : null;
			if (!tab) return { add: (ref) => void screen.chats.ensureChat().then((chat) => chat && dropIntoChat(chat, [ref], room)) };
			if (tab.kind === "chat") {
				const chat = this.session.chats.controller(tab.id, null);
				return { add: (ref) => void dropIntoChat(chat, [ref], room) };
			}
		}
		const chat = this.session.chat;
		if (!chat || this.session.layout.chat === "minimised") return null;
		return { add: (ref) => void dropIntoChat(chat, [ref], this.session.chatRoomOf(null)) };
	}

	/** Where "Reference in…" can put a row: the docs on screen (the open one first), not the row itself. */
	#targets(item: NavDoc): NavItemTarget[] {
		const screen = this.session.library;
		// Away from the doc page (the Files list, Home): every doc the library holds; picking one opens it to place the reference.
		if (!screen) return (this.session.sheets?.library.docs ?? []).filter((doc) => doc.id !== item.id && !doc.archived).map((doc): NavItemTarget => ({ id: doc.id, title: doc.title || "Untitled", kind: "doc", icon: "file-text", group: "Docs" }));
		if (screen.library.readOnly) return [];
		const { library } = screen;
		const name = library.host.homeName();
		return library.active
			.filter((doc) => doc.id !== item.id)
			.map((doc): NavItemTarget => ({ id: doc.id, title: doc.title || "Untitled", kind: "doc", icon: "file-text", group: doc.id === library.docId && !screen.away ? "Open now" : name }))
			.sort((a, b) => (a.group === "Open now" ? -1 : b.group === "Open now" ? 1 : 0));
	}

	/**
	 * Puts a reference to `item` at the end of the doc `target` on screen, as its kind becomes in a doc (`becomes.docNode`,
	 * the same as a drop in the doc): a block kept in the same document as an embed, a canvas as a canvas embed, a
	 * repository by its directory, anything kept elsewhere as a link card to its page. A prototype of the same document
	 * is placed by the library, and an investigation that answers in a doc kept there is referenced as that doc.
	 */
	#reference(home: string | null, item: NavDoc, target: string): void {
		const screen = this.session.library;
		if (!screen) return;
		const { library } = screen;
		const title = library.docs.find((doc) => doc.id === target)?.title || "Untitled";
		const sameHome = library.host.homeId() === home;
		const kind = kindOf(item);
		const answeredIn = kind === "research" ? (this.session.sheets?.byId(item.id)?.investigation?.docId ?? null) : null;
		let placed: boolean;
		if (sameHome && kind === "prototype") placed = library.place([item.id], "end", target);
		else if (answeredIn && sameHome) placed = this.#link(screen, item, target, { kind: "doc", target: answeredIn, title: item.title });
		else {
			const dragged = itemOfWorkRef(this.ref(item));
			const node = docNodeOf({ ...dragged, data: { ...dragged.data, href: new URL(item.href, window.location.origin).href } }, { sheetId: library.host.homeId(), slugOf: (repoId) => this.#repoOf(repoId)?.slug });
			const ref = node?.node === "reference" ? (node.attrs as unknown as Reference) : null;
			placed = ref ? this.#link(screen, item, target, { kind: ref.kind, target: ref.target, title: ref.title || item.title }) : false;
			if (!ref) this.session.toast(`${item.title} cannot be referenced in a doc.`, "error");
		}
		if (placed) this.session.toast(`Referenced "${item.title}" in "${title}"`);
	}

	/** "Reference in…" away from the doc page: the target doc's page opens, and the reference is placed there once it can be edited. */
	async #referenceThere(home: string | null, item: NavDoc, target: string): Promise<void> {
		const targetHome = this.session.sheets?.homeOfDoc(target) ?? null;
		await this.navigate(this.#libraryHref(targetHome, { doc: target }));
		const screen = await when(() => {
			const open = this.session.library;
			return open && !open.library.readOnly && open.library.docId === target ? open : null;
		});
		if (screen) this.#reference(home, item, target);
	}

	#link(screen: LibraryScreen, item: NavDoc, target: string, as?: { kind: string; target: string; title: string }): boolean {
		const url = as?.target ?? new URL(item.href, window.location.origin).href;
		return screen.library.canvas.editLibrary((doc, origin) => {
			const card = new Y.XmlElement("reference");
			card.setAttribute("kind", as?.kind ?? "link");
			card.setAttribute("target", url);
			card.setAttribute("title", as?.title ?? item.title);
			const page = pageFragment(doc, target);
			doc.transact(() => page.insert(page.length, [card]), origin);
		}, "reference");
	}

	/**
	 * Where "Attach to…" can attach `ref`: your context (the box above New project), the open projects, and the docs (those
	 * on screen, or every doc away from the doc page: picking one opens it to place the reference).
	 */
	#attachTargets(ref: WorkRef): NavItemTarget[] {
		const docs = !this.session.library?.library.readOnly ? this.#targets({ id: ref.id } as NavDoc) : [];
		const projects = this.session.containers
			.filter((c) => c.status !== "done")
			.map((c): NavItemTarget => ({ id: c.id, title: c.title || c.slug, kind: "project", icon: "layers", group: "Projects" }));
		const context: NavItemTarget[] = this.session.work ? [{ id: CONTEXT_TARGET, title: "Your context", kind: "view", icon: "paperclip", group: "", detail: "" }] : [];
		return [...context, ...[...projects, ...docs].filter((t) => routeDrop({ kind: t.kind as WorkRef["kind"], id: t.id }, ref) !== "rejected")];
	}

	/**
	 * What the menu's head tells about a row besides its kind: where a project stands, its plan, criteria, repositories,
	 * changes and who started it; a doc's opening words and when it was written; a prototype's round.
	 */
	details(item: NavDoc): { summary?: string; facts: NavItemFact[] } {
		const { session } = this;
		const kind = kindOf(item);
		const fact = (label: string, value: string | false | null | undefined): NavItemFact[] => (value ? [{ label, value }] : []);
		if (kind === "project") {
			const project = session.containers.find((c) => c.id === item.id);
			if (!project) return { facts: [] };
			const step = planStep(projectPlan(project));
			return {
				facts: [
					...fact("Status", (queueNote(project) ?? workNote(project)).label),
					...fact("Plan", step && `step ${step.at} of ${step.of}`),
					...fact("Criteria", project.criteria?.total ? `${project.criteria.done} of ${project.criteria.total} met` : null),
					...fact("Repositories", project.repos.map((repo) => repo.repoSlug).join(", ")),
					...fact("Changes", project.additions || project.deletions ? `+${project.additions} −${project.deletions}` : null),
					...fact("Started", [project.createdBy?.name, relativeTime(project.createdAt)].filter(Boolean).join(", ")),
				],
			};
		}
		if (kind === "doc") {
			const doc = session.sheets?.library.docs.find((row) => row.id === item.id);
			return { summary: doc?.excerpt.trim() || undefined, facts: fact("Created", doc?.createdAt && relativeTime(doc.createdAt)) };
		}
		if (kind === "prototype") {
			const proto = session.sheets?.library.prototypes.find((row) => row.id === item.id);
			return { facts: fact("Round", proto?.round ? String(proto.round) : null) };
		}
		if (kind === "research") {
			const research = investigationOf(session.sheets?.byId(item.id), session.sheets);
			const state = research ? { running: "Working", finished: "Answered", failed: "Failed" }[research.state] : null;
			return { summary: research?.answer?.trim() || undefined, facts: fact("Status", state) };
		}
		return { facts: [] };
	}

	/** The address a dropped ref stands for, for a link card. */
	#hrefOf(ref: WorkRef): string {
		if (ref.kind === "prototype") return prototypeHref(this.base, ref.sheetId ?? null, ref.id);
		if (ref.kind === "project") return this.session.containers.find((c) => c.id === ref.id) ? this.session.containerHref(this.session.containers.find((c) => c.id === ref.id)!.slug) : this.base;
		if (ref.kind === "file") return `${this.base}/files`;
		if (ref.kind === "canvas") return tabHref(this.base, ref.id);
		if (ref.kind === "research") {
			const item = investigationOf(this.session.sheets?.byId(ref.id), this.session.sheets);
			if (item) return investigationHref(this.base, item, this.session.sheets);
		}
		return `${this.base}`;
	}

	/**
	 * Attaches `source` to `target`: the one entry point of a drop on a row and of "Add to…". A doc gets a reference
	 * (an embed of a prototype kept with it, a link card for anything else), a project gets the item with everything it
	 * references (once each, cycles included), research a link card. Other pairs are refused with a toast.
	 */
	async attach(target: WorkRef, source: WorkRef): Promise<void> {
		const { session } = this;
		if (!session.canEdit) return;
		const route = routeDrop(target, source);
		if (route === "rejected" || !attachTargetOf(target)) return void session.toast(`${source.label} cannot be added to ${target.label}`, "error");
		if (route === "project") return this.#attachToProject(target, source);
		if (source.kind === "file" && target.kind !== "doc") return void this.#fileToSheet(target, source);
		const item: NavDoc = { id: source.id, title: source.label, href: this.#hrefOf(source), icon: "file-text", kind: source.kind === "doc" || source.kind === "prototype" || source.kind === "project" || source.kind === "research" || source.kind === "canvas" || source.kind === "repo" ? source.kind : "doc" };
		if (target.kind !== "doc") return void session.toast(`Open ${target.label} to place ${source.label} there`);
		const home = session.sheets?.homeOfDoc(target.id) ?? null;
		// Away from the doc page (Files, Home) it opens on the doc that takes the drop: the bare address is Home now.
		// Just opened, the docs are read-only until they have loaded: the reference waits for that.
		const screen = await this.#open(home, this.#libraryHref(home, { doc: target.id })).then((open) => (open ? when(() => (open.library.readOnly ? null : open)) : null));
		if (!screen) return;
		if (source.kind === "file") return this.#fileToDoc(screen, source, target.id);
		this.#reference(source.kind === "doc" ? (session.sheets?.homeOfDoc(source.id) ?? null) : (source.sheetId ?? home), item, target.id);
	}

	/**
	 * The context box dropped on a doc's row: one group of its references at the end of the doc, as they are now (a
	 * snapshot), the same group a drop into the doc makes.
	 */
	async attachGroup(target: WorkRef, refs: readonly WorkRef[]): Promise<void> {
		const { session } = this;
		if (!session.canEdit || target.kind !== "doc" || !refs.length) return;
		const home = session.sheets?.homeOfDoc(target.id) ?? null;
		const screen = await this.#open(home, this.#libraryHref(home, { doc: target.id })).then((open) => (open ? when(() => (open.library.readOnly ? null : open)) : null));
		if (!screen) return;
		const rows = refs.flatMap((ref) => {
			const dragged = itemOfWorkRef(ref);
			const node = docNodeOf({ ...dragged, data: { ...dragged.data, ...(ref.ref ? { ref: ref.ref } : {}) } }, { sheetId: screen.library.host.homeId(), slugOf: (repoId) => this.#repoOf(repoId)?.slug });
			return node?.node === "reference" ? [node.attrs as unknown as Reference] : [];
		});
		if (!rows.length) return void session.toast("Nothing in your context can be referenced in a doc.", "error");
		const title = screen.library.docs.find((doc) => doc.id === target.id)?.title || "Untitled";
		const placed = screen.library.canvas.editLibrary((doc, origin) => {
			const group = new Y.XmlElement("refgroup");
			group.setAttribute("title", "Context");
			group.insert(
				0,
				rows.map((ref) => {
					const card = new Y.XmlElement("reference");
					card.setAttribute("kind", ref.kind);
					card.setAttribute("target", ref.target);
					card.setAttribute("title", ref.title ?? "");
					return card;
				}),
			);
			const page = pageFragment(doc, target.id);
			doc.transact(() => page.insert(page.length, [group]), origin);
		}, "reference");
		if (placed) session.toast(`Referenced your context (${rows.length}) in "${title}"`);
	}

	/** The repository a dropped repository file is in, by its directory name; undefined for a workspace file or one that is not mounted. */
	#repoOf(repoId: string | undefined): { id: string; slug: string } | undefined {
		const repo = repoId ? sourcesOf(this.session.workspace!.id).repos.find((mounted) => mounted.repo.id === repoId)?.repo : undefined;
		return repo ? { id: repo.id, slug: repo.slug } : undefined;
	}

	/** A file dropped on a doc's row: a reference to the file itself (an image, a file of the workspace, the file of a repository), as a drop in the doc makes. */
	#fileToDoc(screen: LibraryScreen, source: WorkRef, docId: string): void {
		const node = docNodeOf(itemOfWorkRef(source), { slugOf: (repoId) => this.#repoOf(repoId)?.slug });
		const ref = node?.node === "reference" ? (node.attrs as unknown as Reference) : null;
		if (!ref) return void this.session.toast(`${source.label} cannot be referenced in a doc.`, "error");
		const title = screen.library.docs.find((doc) => doc.id === docId)?.title || "Untitled";
		const placed = screen.library.canvas.editLibrary((doc, origin) => {
			const card = new Y.XmlElement("reference");
			card.setAttribute("kind", ref.kind);
			card.setAttribute("target", ref.target);
			card.setAttribute("title", ref.title ?? source.label);
			const page = pageFragment(doc, docId);
			doc.transact(() => page.insert(page.length, [card]), origin);
		}, "reference");
		if (placed) this.session.toast(`Referenced "${source.label}" in "${title}"`);
	}

	/**
	 * A file dropped on a canvas's row goes on that canvas; on a prototype's row it goes beside the prototype, connected
	 * to it, so the prototype's agent reads it. Neither is opened.
	 */
	async #fileToSheet(target: WorkRef, source: WorkRef): Promise<void> {
		const { session } = this;
		const repo = this.#repoOf(source.repoId);
		if (source.repoId && !repo) return void session.toast(`${source.label} is in a repository that is not in the workspace any more`, "error");
		const path = source.path ?? source.id;
		// A drop may hand over only the row's id: its name is looked up for the toast.
		const name = this.targetRef(target.kind as AttachTarget, target.id).label;
		if (target.kind === "canvas") return void (await session.files.addToSheet({ path, repo }, target.id, { title: name }));
		const home = target.kind === "prototype" ? session.sheets?.homeOfPrototype(target.id) : undefined;
		if (home === undefined) return void session.toast(`Open ${name} to place ${source.label} there`);
		await session.files.addToSheet({ path, repo }, home, { title: name, linkTo: target.id });
	}

	async #attachToProject(target: WorkRef, source: WorkRef): Promise<void> {
		const { session } = this;
		const state = session.containerState;
		const project = session.containers.find((c) => c.id === target.id);
		if (!state || !project) return;
		if (source.kind === "file" && !source.repoId) {
			// A workspace file is kept live: copied again at turn start while its copy has no edits. A runner too old for
			// that takes it the old way, onto the project's canvas as a file block.
			const path = source.path ?? source.id;
			const kept = await api.POST("/v1/containers/{id}/attachments/from-origin", { params: { path: { id: project.id } }, body: { origin: path, name: source.label, keptAs: "live", addedBecause: "You dropped this" } });
			if (kept.data) {
				await state.refresh(project.id);
				return void session.toast(`Added ${source.label} to ${target.label}`);
			}
			const added = await session.files.addToCanvas({ root: { scope: "workspace" }, path }, { canvas: project.slug, quiet: true });
			return void session.toast(added ? `Added ${source.label} to ${target.label}` : `${source.label} could not be added to ${target.label}`, added ? "default" : "error");
		}
		// Anything else is linked as context is: the thing with everything it depends on (a doc, the blocks and docs it
		// references, a prototype's round, the repositories they read), resolved by the API, as the project was made.
		// A prototype is its block to the API: anything else it would not bring into the project.
		const entity = entityOfFlat({ ...source, ...(source.kind === "prototype" ? { kind: "block" as const, blockType: "prototype" } : {}), ...(source.kind === "doc" && source.sheetId === undefined ? { sheetId: session.sheets?.homeOfDoc(source.id) ?? null } : {}) });
		if (!entity) return void session.toast(`${source.label} cannot be attached to a project`, "error");
		const before = new Set(project.links ?? []);
		if (!(await state.linkThings(project.id, [contextEntityOf(entity)]))) return void session.toast("Could not attach to the project", "error");
		await state.refresh(project.id);
		// What the drop linked, so Undo takes exactly that out again; the project's Context shows it as a new chip.
		const added = (session.containers.find((c) => c.id === project.id)?.links ?? []).filter((id) => !before.has(id));
		const undo = async () => {
			for (const id of added) await state.unlink(project.id, id);
			await state.refresh(project.id);
		};
		session.toast(`${source.label} added to the context of ${target.label}.`, "default", added.length ? { label: "Undo", run: () => void undo() } : undefined);
	}

	/** A copy of a doc on screen, with its page, at the end of its docs. */
	#duplicate(screen: LibraryScreen, docId: string): void {
		const { library } = screen;
		const source = library.docs.find((doc) => doc.id === docId);
		if (!source) return;
		let made: string | null = null;
		library.canvas.editLibrary((doc, origin, author) => {
			const meta = addDoc(doc, { title: `${source.title || "Untitled"} (copy)`, ...author }, origin);
			const from = pageFragment(doc, docId);
			const to = pageFragment(doc, meta.id);
			doc.transact(() => to.insert(0, from.toArray().map((node) => node.clone() as Y.XmlElement | Y.XmlText)), origin);
			made = meta.id;
		}, "duplicate doc");
		if (made && docsMap(library.canvas.doc).has(made)) library.open(made);
	}

	/**
	 * Deletes a prototype whose docs are not on screen where the person is (the Prototypes list, Home), without going to
	 * them: its document is opened in the background, the block deleted, and the document let go. On a page that shows
	 * a canvas the document on screen cannot be swapped: the doc page is opened there.
	 */
	async #deletePrototypeAway(home: string | null, item: NavDoc): Promise<void> {
		const session = this.session;
		const sheets = session.sheets;
		if (!this.#canEditAway() || !sheets) {
			const screen = await this.#open(home, this.#libraryHref(home)).then((open) => (open ? when(() => (open.library.readOnly ? null : open)) : null));
			if (!screen) return void session.toast("The prototype could not be deleted", "error");
			screen.library.deletingPrototype = { id: item.id, title: item.title };
			screen.library.removePrototype(item.id);
			return sheets?.forgetPrototype(item.id);
		}
		if (!(await this.#editPrototypeAway(home, item, (state) => state.deleteBlocks([item.id]), "The prototype could not be deleted"))) return;
		sheets.forgetPrototype(item.id);
		session.toast(`Deleted "${item.title}"`);
	}

	/** A prototype's document can be opened in the background here: no canvas or doc page holds a document on screen. */
	#canEditAway(): boolean {
		return this.session.view !== "canvas" && !this.session.library && !!this.session.sheets;
	}

	/**
	 * Changes a prototype's block in its document, opened in the background (`#canEditAway`) and let go after. False, with
	 * `failed` as a toast, when the change could not be made.
	 */
	async #editPrototypeAway(home: string | null, item: NavDoc, change: (state: CanvasState) => boolean, failed: string): Promise<boolean> {
		const session = this.session;
		const before = session.sheetId;
		// The document opened here announces its own selection to the chat: the page's comes back once it is let go.
		const selection = [...session.selection];
		const view = session.view;
		const sheetId = home;
		if (before !== sheetId) session.sheetId = sheetId;
		const docId = session.canvasHost.docId;
		const held = holdCanvas(session.canvasHost, false, () => detachedCanvas(session.canvasHost));
		const state = held.state;
		// The index of blocks hears this document's edits from this copy only: a second copy on the connection would miss them.
		const unlive = session.blockIndex.setLive({ docId, blocks: () => state.blocks, titleOf: (block) => state.titleOf(block), synced: () => state.sync === "synced" });
		try {
			const ready = await when(() => (state.sync === "synced" && !state.readOnly && state.byId.has(item.id) ? state : null));
			if (!ready || !change(ready)) {
				session.toast(failed, "error");
				return false;
			}
			return true;
		} finally {
			unlive();
			held.release();
			session.setSelection([...selection]);
			// The tab the page had comes back once the document is let go, so its pins are the context again.
			if (before !== sheetId)
				setTimeout(() => {
					if (session.sheetId !== sheetId || session.view !== view) return;
					session.sheetId = before;
					session.setSelection([...selection]);
				}, KEEP_MS + 100);
		}
	}

	/** A row's new name, typed in it after "Rename". */
	rename(item: NavDoc, title: string): void {
		const kind = kindOf(item);
		if (kind === "project") {
			void this.session.containerState?.rename(item.id, title);
			return;
		}
		if (kind === "goal") {
			const goals = this.session.goals;
			if (goals) void goals.update(item.id, { title }).catch((err) => this.session.toast(err instanceof Error ? err.message : "The goal could not be renamed", "error"));
			return;
		}
		// Research is an investigation's tab: its name is the tab's.
		if (kind === "research" || kind === "canvas") {
			void this.session.sheets?.rename(item.id, title);
			return;
		}
		const apply = (screen: LibraryScreen | null) => {
			if (!screen || screen.library.readOnly) return;
			if (kind === "doc") screen.library.rename(item.id, title);
			else if (kind === "prototype") screen.library.canvas.editLibrary((doc, origin) => void updateBlock(doc, item.id, { title } as Partial<Block>, origin), "rename");
		};
		const home = item.sheetId ?? null;
		const screen = this.#loaded(home);
		if (screen) return apply(screen);
		// A prototype renamed from the Prototypes list or Home: its document is changed in the background, the page stays.
		if (kind === "prototype" && this.#canEditAway()) {
			const rename = (state: CanvasState) => state.editLibrary((doc, origin) => void updateBlock(doc, item.id, { title } as Partial<Block>, origin), "rename");
			void this.#editPrototypeAway(home, item, rename, "The prototype could not be renamed").then((done) => done && this.session.sheets?.retitlePrototype(item.id, title));
			return;
		}
		// Renamed from another page: the doc page is opened for it first.
		void this.#open(home, this.#libraryHref(home)).then(apply);
	}

	/** Puts what rows stand for on a drag, with their addresses: a composer takes each as a chip, a canvas as the block its kind becomes. */
	drag(items: readonly NavDoc[], event: DragEvent): void {
		setItemDrag(
			event.dataTransfer,
			items.map((item) => {
				const dragged = itemOfWorkRef(this.ref(item));
				return { ...dragged, data: { ...dragged.data, href: new URL(item.href, window.location.origin).href } };
			}),
		);
	}

	/** The menu of one row, with `rename` from the sidebar (it types the name in the row). */
	menu(item: NavDoc, rename?: () => void): NavItemMenuModel {
		const session = this.session;
		const kind = kindOf(item);
		if (kind === "goal") return this.#goalMenu(item, rename);
		const ref = this.ref(item);
		// The document it is kept in: named when it is not the workspace's own.
		const home = item.sheetId ?? null;
		const place = home ? session.sheets?.byId(home)?.name : undefined;
		const loaded = this.#loaded(home);
		const canEdit = !!loaded && !loaded.library.readOnly;
		const work = session.work;
		const mention = this.#mentionTarget();
		const project = kind === "project" ? session.containers.find((c) => c.id === item.id) : undefined;
		const research = kind === "research" ? (session.sheets?.byId(item.id)?.investigation ?? null) : null;
		const doc = kind === "doc" ? loaded?.library.docs.find((d) => d.id === item.id) : undefined;
		// Away from the item's docs (on Home, say) its own commands open the doc page first, then act there.
		const away = !loaded && session.canEdit && (kind === "doc" || kind === "prototype");
		const there = (act: (screen: LibraryScreen) => void) => () =>
			void this.#open(home, this.#libraryHref(home, kind === "doc" ? { doc: item.id } : {}))
				// A doc page just opened is read-only until its document has synced: wait for it instead of dropping the action.
				.then((screen) => (screen ? when(() => (screen.library.readOnly ? null : screen)) : null))
				.then((screen) => {
					if (screen) act(screen);
				});
		const docThere = (act: (screen: LibraryScreen, doc: DocMeta) => void) =>
			there((screen) => {
				const found = screen.library.docs.find((d) => d.id === item.id);
				if (found) act(screen, found);
			});
		const targets = session.canEdit ? this.#targets(item) : [];
		const attachTargets = session.canEdit ? this.#attachTargets(ref) : [];
		const pinnable = session.pins.canPin(ref);

		/** The chat column of the item's docs: on the doc itself for a doc, else on the doc page as it is. */
		const column = () => (kind === "doc" ? this.#open(home, this.#libraryHref(home, { doc: item.id }), item.id) : this.#open(home, this.#libraryHref(home)));
		/** The row as a chip of the doc page's new chat. */
		const mentionIn = (screen: LibraryScreen) => void screen.chats.ensureChat().then((chat) => chat && dropIntoChat(chat, [ref], screen.library.docId ? { kind: "doc", id: screen.library.docId } : null));

		return {
			kind,
			place,
			edited: project ? relativeTime(project.updatedAt) || undefined : undefined,
			references: kind === "doc" && loaded ? loaded.library.referenced(item.id).length : kind === "prototype" && loaded ? loaded.library.placedIn(item.id).length : undefined,
			...this.details(item),
			targets,
			attachTargets,
			onattach: attachTargets.length
				? (target) => (target.id === CONTEXT_TARGET ? session.work?.gather([ref]) : void this.attach({ kind: target.kind as WorkRef["kind"], id: target.id, label: target.title }, ref))
				: undefined,
			pinned: session.pins.isPinned(ref),
			onpin: pinnable ? () => session.pins.toggle(ref) : undefined,
			ticked: item.ticked,
			archiveLabel: kind === "project" ? "Close project" : item.archived ? "Restore" : "Archive",
			onstartwork: work ? () => session.work?.open([ref]) : undefined,
			// A doc's chats are its own: a new one on it. Anything else: a new chat on the doc page, mentioning it.
			onnewchat: () =>
				void column().then((screen) => {
					if (!screen) return;
					screen.chats.newChat();
					if (kind !== "doc") mentionIn(screen);
				}),
			onopenbeside:
				kind === "repo" || (kind === "research" && !research?.chatId)
					? undefined
					: () =>
							void (kind === "doc" ? this.#open(home, this.#libraryHref(home)) : column()).then((screen) => {
								if (!screen) return;
								if (kind === "project") return screen.chats.show({ kind: "project", id: item.id });
								if (kind === "prototype") return screen.chats.show({ kind: "block", id: item.id, chatId: null });
								if (kind === "research") return research?.chatId && screen.chats.show({ kind: "chat", id: research.chatId });
								// A doc: its newest chat as a tab beside the doc on screen; with none yet, the doc with a new chat.
								const newest = screen.chats.chatsOn(item.id)[0];
								if (newest) return screen.chats.show({ kind: "chat", id: newest.id });
								void this.#open(home, this.#libraryHref(home, { doc: item.id }), item.id).then((open) => open?.chats.newChat());
							}),
			onaddtocomposer: work?.showing ? () => session.work?.add(ref) : undefined,
			onmention: mention ? () => mention.add(ref) : undefined,
			onreference: targets.length ? (target) => (session.library ? this.#reference(home, item, target.id) : void this.#referenceThere(home, item, target.id)) : undefined,
			oncopylink: () => void copyText(new URL(item.href, window.location.origin).href).then((ok) => session.toast(ok ? "Link copied" : "Could not copy the link", ok ? "default" : "error")),
			onrename: kind === "block" || kind === "file" || kind === "repo" ? undefined : (kind === "project" || kind === "research" || kind === "canvas" ? !session.canEdit : !canEdit && !away) ? undefined : rename,
			onduplicate: kind === "doc" && canEdit && doc ? () => this.#duplicate(loaded!, item.id) : kind === "doc" && away ? docThere((screen) => this.#duplicate(screen, item.id)) : undefined,
			ontick: kind === "doc" && !item.archived ? (loaded ? () => loaded.library.picked.toggleDoc(item.id) : away ? docThere((screen) => screen.library.picked.toggleDoc(item.id)) : undefined) : undefined,
			onarchive:
				kind === "doc" && canEdit
					? () => loaded!.library.archive(item.id, !item.archived)
					: kind === "doc" && away
						? docThere((screen) => screen.library.archive(item.id, !item.archived))
						: project && session.canEdit
							? () => session.closeContainer(project.id, project.slug)
							: undefined,
			ondelete:
				project && session.canEdit
					? () => session.deleteContainer(project.id, project.slug)
					: kind === "canvas" && session.canEdit
					? () => (session.canvasDelete = { id: item.id, title: item.title })
					: kind === "prototype" && canEdit
						? () => {
								loaded!.library.deletingPrototype = { id: item.id, title: item.title };
							}
						: kind === "prototype" && away
							? () => {
									session.awayPrototypeDelete = { title: item.title, confirm: () => void this.#deletePrototypeAway(home, item) };
								}
							: kind === "doc" && canEdit && doc
					? () => {
							loaded!.library.deleting = doc;
						}
					: kind === "doc" && away
						? docThere((screen, found) => (screen.library.deleting = found))
						: undefined,
		};
	}

	/**
	 * A goal's menu: copy its link, rename it, pause or resume it. Closing and deleting ask first, so the host gives
	 * them with the sidebar's confirm (`NavBulk`). A goal is not a chip of the composer, nor pinned.
	 */
	#goalMenu(item: NavDoc, rename?: () => void): NavItemMenuModel {
		const session = this.session;
		const goal = session.goals?.byId(item.id);
		const paused = goal?.state === "paused";
		const toggle = async () => {
			const goals = session.goals;
			if (!goals) return;
			try {
				await (paused ? goals.resume(item.id) : goals.pause(item.id));
				session.toast(paused ? `Resumed “${item.title}”` : `Paused “${item.title}”`);
			} catch (err) {
				session.toast(err instanceof Error ? err.message : "The goal could not be changed", "error");
			}
		};
		return {
			kind: "goal",
			edited: goal ? relativeTime(goal.updatedAt) || undefined : undefined,
			...(goal ? { summary: goal.openQuestion ?? goal.statement ?? undefined, facts: goalRow(this.base, goal, false).card?.facts ?? [] } : {}),
			targets: [],
			oncopylink: () => void copyText(new URL(item.href, window.location.origin).href).then((ok) => session.toast(ok ? "Link copied" : "Could not copy the link", ok ? "default" : "error")),
			onrename: session.canEdit ? rename : undefined,
			paused,
			onpause: session.canEdit && goal && goal.state !== "done" ? () => void toggle() : undefined,
			archiveLabel: "Close goal",
		};
	}
}
