/**
 * What holding a sidebar row on a touch screen opens (`ActionSheet`): the thing lifted, and its actions in one order
 * for every kind — Copy, Copy link, Add to context of…, Use in a project…, Open beside, Comment, Share to… — then
 * Select where rows of its section can be picked. An action a kind does not have is shown disabled; Copy is always
 * first. The two "…" rows open a list of places, from the same targets as the row's ⋯ menu ("Attach to…").
 */
import type { ActionSheetItem, NavDoc, NavItemTarget } from "@yard/shared/ui";
import type { NavItemActions, NavItemMenuModel } from "./nav-items.svelte.ts";

type Section = string | null;

/** The kinds whose page has comments (the Linked panel): "Comment" opens it there. */
const COMMENTED = new Set(["doc", "project", "task", "cycle", "file", "calendar"]);

export class HoldSheet {
	/** The row held, and the section it was held in; null with the sheet closed. */
	held = $state<{ item: NavDoc; section: Section } | null>(null);
	/** Which list the sheet shows: the actions, or the places of one of its "…" rows. */
	level = $state<"actions" | "context" | "project">("actions");

	constructor(
		/** The rows' commands (the sidebar's, which can change with the workspace). */
		readonly actions: () => NavItemActions,
		readonly host: {
			navigate: (href: string) => void;
			/** Selects the row (the selection by touch), where its section can be picked; null where it cannot. */
			select: (item: NavDoc, section: Section) => (() => void) | null;
		},
	) {}

	open(item: NavDoc, section: Section): void {
		this.held = { item, section };
		this.level = "actions";
	}

	close = (): void => {
		this.held = null;
		this.level = "actions";
	};

	/** Runs an action and closes the sheet. */
	#then = (run: (() => void) | undefined) => (run ? () => (this.close(), run()) : undefined);

	/** The sheet's title and rows for the row held (its menu model is built once per open). */
	view(model: NavItemMenuModel): { title: string; items: ActionSheetItem[]; back?: () => void; empty?: string } | null {
		const held = this.held;
		if (!held) return null;
		const { item, section } = held;
		const places = (targets: NavItemTarget[], extra: ActionSheetItem[] = []): ActionSheetItem[] => [
			...extra,
			...targets.map((target) => ({ id: `${target.kind}:${target.id}`, label: target.title, icon: target.icon, hint: target.detail || undefined, onselect: this.#then(model.onattach && (() => model.onattach!(target))) })),
		];
		const attach = model.attachTargets ?? [];
		const back = () => (this.level = "actions");
		if (this.level === "context") return { title: "Add to context of…", items: places(attach.filter((target) => target.kind !== "project")), back, empty: "Nowhere to add it" };
		if (this.level === "project")
			return {
				title: "Use in a project…",
				items: places(
					attach.filter((target) => target.kind === "project"),
					model.onstartwork ? [{ id: "new-project", label: "New project", icon: "plus", onselect: this.#then(model.onstartwork) }] : [],
				),
				back,
				empty: "No open projects",
			};
		const share = typeof navigator !== "undefined" && typeof navigator.share === "function";
		const url = new URL(item.href, window.location.origin).href;
		const select = this.host.select(item, section);
		const items: ActionSheetItem[] = [
			{ id: "copy", label: "Copy", icon: "copy", onselect: this.#then(() => this.actions().copy([item])) },
			{ id: "copy-link", label: "Copy link", icon: "link", onselect: this.#then(model.oncopylink) },
			{ id: "context", label: "Add to context of…", icon: "paperclip", more: true, onselect: attach.some((target) => target.kind !== "project") ? () => (this.level = "context") : undefined },
			{ id: "project", label: "Use in a project…", icon: "play", more: true, onselect: attach.some((target) => target.kind === "project") || model.onstartwork ? () => (this.level = "project") : undefined },
			{ id: "open-beside", label: "Open beside", icon: "panel-right", onselect: this.#then(model.onopenbeside) },
			{ id: "comment", label: "Comment", icon: "message-circle", onselect: this.#then(COMMENTED.has(model.kind) ? () => this.host.navigate(item.href) : undefined) },
			{ id: "share", label: "Share to…", icon: "upload", hint: share ? undefined : "Not offered by this browser", onselect: this.#then(share ? () => void navigator.share({ title: item.title, url }).catch(() => undefined) : undefined) },
			...(select ? [{ id: "select", label: item.selected ? "Deselect" : "Select", icon: "check" as const, onselect: this.#then(select) }] : []),
		];
		return { title: item.title, items };
	}
}
