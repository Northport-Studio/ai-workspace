/**
 * A prototype's page (`…/prototypes/<block>`): its rounds, the grid of screens with what each round did to
 * them, Kept / Not kept, the comments of a screen (numbered, with replies, and pins on its picture when it is shown
 * large with `?screen=`), where it is used, and Refine from the composer. Built on the canvas the prototype is a
 * block of, so everything here is live for everyone there.
 *
 * In three layers: the rounds and screens (`prototype-rounds.svelte.ts`), their comments
 * (`prototype-comments.svelte.ts`), and here the head, what it is used in, one screen large and the comparison.
 */
import { goto } from "$app/navigation";
import { type Block, type BlockOf, isKept, type PrototypeScreen, refinable, ROUND_COMMENTS, specLinks } from "@yard/shared/canvas";
import type { ProjectContextChip, PrototypeStage, PrototypeUsedIn, ScreenPin, ScreenThumb } from "@yard/shared/ui";
import { plural } from "@yard/shared";
import { blockContextChip } from "#lib/library/block-chip.ts";
import type { CanvasProject } from "#lib/canvas/host.ts";
import { contextEntityOf } from "@yard/shared/contract";
import { entityOfFlat } from "@yard/shared/entity";
import type { DocChoice } from "./doc-insert.svelte.ts";
import { PrototypeComments } from "./prototype-comments.svelte.ts";
import { prototypeProjects } from "./projects.ts";
import { prototypeStage } from "./stage.ts";

export type { PrototypePageNav } from "./prototype-rounds.svelte.ts";

/** "Launch, Pricing and 3 images". */
function listed(parts: string[]): string {
	if (parts.length <= 1) return parts[0] ?? "";
	return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

export class PrototypePageState extends PrototypeComments {
	// ── The head ──────────────────────────────────────────────────────────

	/** "Launch and 3 images": the blocks it was made from by name, the rest counted. */
	get madeFrom(): string {
		const block = this.block;
		if (!block) return "";
		const ids = new Set([...block.sources.filter((s) => s.startsWith("block:")).map((s) => s.slice(6)), ...specLinks(this.canvas.connectors, block.id)]);
		const blocks = [...ids].flatMap((id) => this.canvas.byId.get(id) ?? []).filter((b) => b.type !== "spec" && b.type !== "container" && b.type !== "prototype");
		const images = blocks.filter((b) => b.type === "image").length + block.sources.filter((s) => /\.(png|jpe?g|webp|gif|svg)$/i.test(s)).length;
		const named = blocks.filter((b) => b.type !== "image").map((b) => this.canvas.titleOf(b));
		const pages = block.sources.filter((s) => /^https?:/i.test(s)).length;
		const files = block.sources.filter((s) => !s.startsWith("block:") && !/^https?:/i.test(s) && !/\.(png|jpe?g|webp|gif|svg)$/i.test(s)).length;
		const parts = [...named.slice(0, 2), ...(named.length > 2 ? [plural(named.length - 2, "more block")] : []), ...(images ? [plural(images, "image")] : []), ...(pages ? [plural(pages, "page")] : []), ...(files ? [plural(files, "file")] : [])];
		return listed(parts);
	}

	/**
	 * The Context row under the head, as on a doc: what its rounds were made from (the manifest's sources: blocks,
	 * repository files, addresses) and the blocks linked to it. Read-only: the agent writes the sources with each round,
	 * and a prototype keeps no context list a person edits (that needs a field for it).
	 */
	/** A phone: the chips are open under "Context, N items". */
	contextOpen = $state(false);

	get contextChips(): ProjectContextChip[] {
		const block = this.block;
		if (!block) return [];
		const sheetId = this.sheet.id;
		const ids = [...new Set([...block.sources.filter((s) => s.startsWith("block:")).map((s) => s.slice(6)), ...specLinks(this.canvas.connectors, block.id)])];
		const blocks = ids.flatMap((id) => this.canvas.byId.get(id) ?? []).filter((b) => b.id !== block.id && b.type !== "container");
		const chips = blocks.map((b) => blockContextChip(b, this.canvas.titleOf(b), sheetId, false));
		for (const source of block.sources) {
			if (source.startsWith("block:")) continue;
			if (/^https?:/i.test(source)) {
				let label = source;
				try {
					const url = new URL(source);
					label = `${url.host}${url.pathname === "/" ? "" : url.pathname}`;
				} catch {
					// Not an address after all: its text is its name.
				}
				chips.push({ id: source, label, kind: "page", icon: "link", href: source });
				continue;
			}
			const repo = /^repos\/([^/]+)\//.exec(source)?.[1];
			const image = /\.(png|jpe?g|webp|gif|svg)$/i.test(source);
			chips.push({ id: source, label: source.split("/").pop() || source, kind: repo ?? (image ? "upload" : "file"), icon: repo ? "code" : image ? "image" : "file", href: repo ? undefined : this.canvas.host.fileUrl(source) });
		}
		return chips;
	}

	/** A chip of the Context row: a block opens on the canvas (a file or a page opens by its link). */
	openContext(id: string): void {
		if (this.canvas.byId.has(id)) this.canvas.activate(id);
	}

	get subtitle(): string {
		const block = this.block;
		if (!block) return "Prototype";
		const from = this.madeFrom;
		const tail = from ? ` · made from ${from}` : "";
		const progress = this.progress;
		if (block.round < 1) return `Prototype · ${progress?.kind === "asking" ? "waiting for your answers before the first round" : progress?.kind === "stopped" ? "the first round was not made" : "the first round is being made"}${tail}`;
		const making = this.making;
		if (making && this.shown === making) return `Prototype · round ${making} in the making${tail}`;
		if (this.shown !== block.round) return `Prototype · round ${this.shown} · ${plural(this.screensOf(this.shown).length, "screen")}${tail}`;
		const kept = block.screens.filter(isKept).length;
		return `Prototype · ${kept} of ${plural(block.screens.length, "screen")} kept${tail}`;
	}

	/** The comments the next Refine sends: open ones on kept screens and on the whole round. */
	get refineCount(): number {
		const block = this.block;
		if (!block) return 0;
		const kept = new Set([...block.screens.filter(isKept).map((s) => s.id), ROUND_COMMENTS]);
		return refinable(block.comments, !!this.making).filter((c) => kept.has(c.screen) && !c.agent && !c.replyTo).length;
	}

	/** The composer's chip: "Round 24 · 4 comments". */
	get roundChip(): string | undefined {
		const block = this.block;
		if (!block || block.round < 1) return undefined;
		return `Round ${block.round} · ${plural(this.refineCount, "comment")}`;
	}

	/** On a phone: "4 of 6 kept · 4 comments". */
	get short(): string {
		const block = this.block;
		if (!block) return "";
		if (this.making && this.shown === this.making) return `round ${this.making} in the making`;
		return `${block.screens.filter(isKept).length} of ${block.screens.length} kept · ${plural(this.refineCount, "comment")}`;
	}

	/** The projects it is in, open first, then done (`prototypeProjects`): the strip over its header, the breadcrumb, where it stands. */
	get projects(): CanvasProject[] {
		return this.block ? prototypeProjects(this.canvas, this.blockId) : [];
	}

	get usedIn(): PrototypeUsedIn[] {
		const block = this.block;
		if (!block) return [];
		const specs = specLinks(this.canvas.connectors, block.id).flatMap((id) => this.canvas.byId.get(id) ?? []).filter((b): b is BlockOf<"spec"> => b.type === "spec");
		// A project's chip is tinted in its tone (a neutral one, a draft, as info), so it reads apart from a doc.
		const projects = this.projects.map((p) => ({ id: `project:${p.slug}`, kind: "project" as const, label: p.title || "Project", tone: p.tone && p.tone !== "neutral" ? p.tone : ("info" as const) }));
		return [...specs.map((s) => ({ id: `spec:${s.id}`, kind: "spec" as const, label: this.canvas.titleOf(s as Block) || "Spec" })), ...projects];
	}

	/**
	 * Where it stands ("In review", "Making round 4", "Spec written", "In a project", "Done"): the projects that link it,
	 * or were made from a spec or project block linked to it, decide first.
	 */
	get stage(): PrototypeStage | null {
		const block = this.block;
		if (!block) return null;
		const specs = specLinks(this.canvas.connectors, block.id).flatMap((id) => this.canvas.byId.get(id) ?? []).filter((b): b is BlockOf<"spec"> => b.type === "spec");
		const projects = this.projects;
		const made = new Set(projects.map((p) => p.id));
		const progress = this.progress;
		return prototypeStage({ round: block.round, making: this.making, asking: progress?.kind === "asking" ? progress.questions.length : null, stopped: progress?.kind === "stopped", comments: this.refineCount, specs: specs.filter((s) => !s.containerId || !made.has(s.containerId)).length, projects });
	}

	openUsed(id: string): void {
		const at = id.indexOf(":");
		const kind = id.slice(0, at);
		const target = id.slice(at + 1);
		if (kind === "spec") this.canvas.specs.open(target);
		else if (kind === "project") void goto(`/${this.session.orgSlug}/w/${this.session.project!.slug}/c/${target}`);
	}

	/** The open projects it could be linked to: every one of the workspace it is not in yet. */
	get linkable(): { id: string; title: string }[] {
		const ids = new Set(this.projects.map((p) => p.id));
		return this.session.runs.filter((c) => !ids.has(c.id)).map((c) => ({ id: c.id, title: c.title || c.slug }));
	}

	/**
	 * "Link to a project": the prototype goes into the project's context with everything it depends on, as when it
	 * is dropped on the project's row; Undo takes exactly that out again.
	 */
	async linkTo(target: { id: string; title: string }): Promise<void> {
		const { session } = this;
		const state = session.runState;
		const project = session.runs.find((c) => c.id === target.id);
		if (!state || !project) return;
		const label = this.title || "Prototype";
		const entity = entityOfFlat({ kind: "block", blockType: "prototype", id: this.blockId, label, sheetId: this.sheet.id });
		if (!entity) return void session.toast(`${label} cannot be attached to a project`, "error");
		const before = new Set(project.links ?? []);
		const given = new Set((project.context ?? []).map((entry) => entry.key));
		if (!(await state.linkThings(project.id, [contextEntityOf(entity)]))) return void session.toast("Could not attach to the project", "error");
		await state.refresh(project.id);
		const now = session.runs.find((c) => c.id === project.id);
		const added = (now?.links ?? []).filter((id) => !before.has(id));
		const keys = (now?.context ?? []).map((entry) => entry.key).filter((key) => !given.has(key));
		const undo = async () => {
			for (const id of added) await state.unlink(project.id, id);
			if (keys.length) await state.forget(project.id, keys);
			await state.refresh(project.id);
		};
		session.toast(`${label} added to the context of ${target.title}.`, "default", added.length || keys.length ? { label: "Undo", run: () => void undo() } : undefined);
	}

	/** The doc "Insert into a doc" places it in without asking: the one last opened in the project, when known. */
	get insertDoc(): DocChoice | null {
		return this.docInsert?.last ?? null;
	}

	/** "Insert into a doc": at the end of the last doc opened, else of the one picked (`docInsert.picking`). */
	insert(): void {
		if (this.docInsert) void this.docInsert.start();
	}

	/** "Files": the folder of the round shown, in Files; null where Files cannot be opened. */
	get onfiles(): (() => void) | null {
		const block = this.block;
		if (!block?.dir || block.round < 1 || !this.canvas.host.fileHref) return null;
		return () => this.canvas.prototypes.openFolder(block, this.pictureRound);
	}

	/** A refine is being sent from the review's own button. */
	get refining(): boolean {
		return this.canvas.prototypes.busy.get(this.blockId) === "refine";
	}

	/** "Refine with N comments" in a review over a board or in a project: the next round from the open comments of the kept screens. */
	refineNow(): void {
		void this.refine("", []);
	}

	startWork(): void {
		const block = this.block;
		if (block) this.canvas.prototypes.startWork(block);
	}

	/** "Write spec": a new project that writes its spec from this prototype; the spec is made there, not in the library. */
	writeSpec(): void {
		const block = this.block;
		if (block) this.canvas.prototypes.createSpec(block);
	}

	/**
	 * The composer's Send in Refine mode: the open comments of the kept screens, the overall comment and the sketches
	 * attached go to the prototype's own chat, and round N+1 starts at once (the page shows it in the making).
	 */
	async refine(overall: string, attachments: string[]): Promise<boolean> {
		const block = this.block;
		if (!block) return false;
		if (block.round < 1) {
			this.session.toast("The first round is not in yet. Refine once its screens are here.");
			return false;
		}
		const ok = await this.canvas.prototypes.refineKept(block, { overall, attachments });
		if (!ok) return false;
		this.round = null;
		this.closePopovers();
		return true;
	}

	// ── One screen large ──────────────────────────────────────────────────

	get screenId(): string | null {
		const id = this.nav.screen();
		return id && this.screensOf(this.pictureRound).some((s) => s.id === id) ? id : null;
	}

	get screen(): PrototypeScreen | null {
		const id = this.screenId;
		return id ? (this.screensOf(this.pictureRound).find((s) => s.id === id) ?? null) : null;
	}

	get thumbs(): ScreenThumb[] {
		return this.screensOf(this.pictureRound).map((s) => ({ id: s.id, name: s.name, src: this.canvas.host.fileUrl(s.image), kept: isKept(s) }));
	}

	openScreen(screenId: string | null): void {
		this.closePopovers();
		this.clearScreenComment();
		// Back on the grid the comparison ends; from screen to screen it stays.
		if (!screenId) this.comparing = false;
		this.nav.show(screenId);
	}

	// ── Compare with today ────────────────────────────────────────────────

	/** The screen shown large is shown with the capture of the page as it is today (beside it; on a phone, instead of it). */
	comparing = $state(false);

	/** The capture of the page as it is today in the round on show (the agent captures it before it mocks). */
	get todayScreen(): PrototypeScreen | null {
		return this.screensOf(this.pictureRound).find((s) => s.capture) ?? null;
	}

	/** Its picture, while a screen other than the capture is shown and compared. */
	get todaySrc(): string | null {
		const today = this.todayScreen;
		return today ? this.canvas.host.fileUrl(today.image) : null;
	}

	/** "Compare with today": offered when the round has a capture and the screen on show (if one is) is not it. */
	get canCompare(): boolean {
		const today = this.todayScreen;
		return !!today && this.screen?.id !== today.id && this.screensOf(this.pictureRound).some((s) => !s.capture);
	}

	/** On a screen: turns the comparison on or off. On the grid: opens the first screen that is not the capture, compared. */
	toggleCompare(): void {
		if (this.screen) {
			this.comparing = !this.comparing;
			return;
		}
		const first = this.screensOf(this.pictureRound).find((s) => !s.capture);
		if (!first) return;
		this.openScreen(first.id);
		this.comparing = true;
	}

	/** The pin open, or the new one: where its popover goes. */
	get openPinView(): ScreenPin | null {
		const screen = this.screenId;
		if (!screen) return null;
		if (this.newPin) return { id: "new", n: this.threads(screen).length + 1, ...this.newPin };
		return this.pin ? (this.pins(screen).find((p) => p.id === this.pin) ?? null) : null;
	}

	/** The static page of a screen, from Files. */
	pageHref(screen: PrototypeScreen): string | undefined {
		return screen.page ? this.canvas.host.fileUrl(screen.page) : undefined;
	}
}
