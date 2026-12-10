/**
 * The context box above New project: the refs of the workspace's one draft (`WorkDraft.refs`), so the box and the
 * overview's composer always show the same things. What its menu does: start a project with them (the overview's
 * composer), attach them to a project or doc, pin them, clear them; its grip drags them out as one group.
 */
import { contextItem, refKey, setItemDrag, type ContextTrayItem, type IconName, type NavDoc, type WorkRef } from "@yard/shared/ui";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { SidebarState } from "./sidebar.svelte.ts";

const ICON: Record<WorkRef["kind"], IconName> = {
	action: "zap",
	conversation: "chat",
	goal: "target",
	doc: "file-text",
	prototype: "square-dashed",
	project: "layers",
	research: "search",
	canvas: "grid",
	block: "note",
	monitor: "activity",
	file: "file",
	repo: "repo",
	chat: "chat",
	entity: "puzzle",
};
const REPO_ICON = { pr: "pull-request", branch: "branch", commit: "commit", issue: "issue" } as const;

/** A ref as its chip and its row: a pull request is `#445`, a repository its name, a file its last part. */
export function contextItemOf(ref: WorkRef): ContextTrayItem {
	const at = ref.kind === "repo" ? ref.ref : undefined;
	if (at) {
		const number = at.number ?? (/^\d+$/.test(at.name) ? Number(at.name) : undefined);
		const short = number !== undefined && (at.type === "pr" || (at.type as string) === "issue") ? `#${number}` : at.type === "commit" ? at.name.slice(0, 7) : at.name;
		const title = ref.label && ref.label !== short ? (short.startsWith("#") && !ref.label.startsWith("#") ? `${short} ${ref.label}` : ref.label) : short;
		return { key: refKey(ref), label: short, title, icon: REPO_ICON[at.type as keyof typeof REPO_ICON] ?? "branch" };
	}
	const label = ref.label || "Untitled";
	const short = ref.kind === "repo" ? (label.split("/").pop() ?? label) : ref.kind === "file" ? (label.split("/").pop() ?? label) : label;
	return { key: refKey(ref), label: short, title: label, icon: ICON[ref.kind] ?? "file" };
}

export class ContextTrayState {
	/** Where "Attach to a project or doc…" hangs its menu. */
	attachAt = $state<HTMLElement | null>(null);

	constructor(
		private readonly session: () => WorkspaceSession,
		private readonly sidebar: () => SidebarState,
		private readonly overview: () => string,
		private readonly navigate: (href: string) => void,
	) {}

	get refs(): WorkRef[] {
		return this.session().work?.refs ?? [];
	}

	get items(): ContextTrayItem[] {
		return this.refs.map(contextItemOf);
	}

	/** The open projects and the docs, for "Attach to a project or doc…". */
	get targets(): NavDoc[] {
		const sidebar = this.sidebar();
		const projects = sidebar.projectRows.filter((row) => !row.archived);
		const docs = sidebar.sections.docs.filter((row) => !row.archived);
		return [...projects, ...docs];
	}

	remove(key: string): void {
		const work = this.session().work;
		if (work) work.setRefs(work.refs.filter((ref) => refKey(ref) !== key));
	}

	/** Start a project with it: the overview, its composer focused, the context already its chips. */
	start(): void {
		const work = this.session().work;
		if (!work) return;
		this.navigate(this.overview());
		work.open();
	}

	async attach(target: NavDoc): Promise<void> {
		this.attachAt = null;
		const sidebar = this.sidebar();
		for (const ref of this.refs) await sidebar.drop(target, ref);
		this.session().toast(`Attached ${this.refs.length === 1 ? "1 thing" : `${this.refs.length} things`} to ${target.title}`);
	}

	pinAll(): void {
		const session = this.session();
		const pinnable = this.refs.filter((ref) => session.pins.canPin(ref));
		for (const ref of pinnable) session.pins.pin(ref);
		const skipped = this.refs.length - pinnable.length;
		session.toast(skipped ? `Pinned ${pinnable.length}; ${skipped} cannot be pinned` : `Pinned ${pinnable.length}`);
	}

	clear(): void {
		this.session().work?.setRefs([]);
	}

	/** The grip: every ref at once, as one item (a snapshot of the box). */
	groupDrag(event: DragEvent): void {
		const refs = this.refs;
		const workspace = this.session().workspace?.id ?? "";
		if (!refs.length || !event.dataTransfer) return event.preventDefault();
		event.dataTransfer.effectAllowed = "copyLink";
		setItemDrag(event.dataTransfer, contextItem(refs, workspace));
	}
}
