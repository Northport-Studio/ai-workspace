/**
 * A goal's board: its cards in their columns with what the projects behind them show (the latest screenshot, a report,
 * who works on it), what each button and drop does, the steer box, and the card open beside the board. The only place the
 * board acts on the API; its components only draw what this says.
 */
import { untrack } from "svelte";
import { goto } from "$app/navigation";
import type { BoardCardItem, ReportPanelPicture, ReportPanelTab } from "@yard/shared/ui";
import { reportParts } from "@yard/shared";
import { agentName } from "#lib/chat/agent-choice.svelte.ts";
import { DocEdits } from "#lib/chat/doc-edits.svelte.ts";
import { chatFilesOf, type ChatFiles } from "#lib/chat/file-links.svelte.ts";
import { renderMarkdown } from "#lib/chat/markdown.ts";
import { projectScreenshots } from "#lib/container/project-screenshots.ts";
import { ProjectReport } from "#lib/container/project-report.svelte.ts";
import { reportSrc } from "#lib/container/report-reader.svelte.ts";
import { ChangesSystem } from "#lib/project/changes.svelte.ts";
import { hub } from "#lib/realtime/hub.ts";
import type { ContainerDto } from "#lib/state/containers.svelte.ts";
import type { GoalDto } from "#lib/state/goals.svelte.ts";
import { errorText } from "#lib/format/nav.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import type { IconName, StatusTone } from "@yard/shared/ui";
import { dropAction, dropRefusal, otherCard, projectCard, reviewNote, waitingCards, BOARD_COLUMNS, PAUSED_COLUMN, type BoardActionId, type BoardColumnId, type GoalBoardCardDto, type GoalProjectCardDto } from "./board-cards.ts";
import { GoalAppsState } from "./goal-apps.svelte.ts";
import { isStalled } from "./goal-page.ts";
import { GoalSteer } from "./steer.svelte.ts";

const DAY = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

export interface BoardColumnView {
	id: BoardColumnId;
	title: string;
	/** The phone's column switch: "Next". */
	short: string;
	icon: IconName;
	tone: StatusTone;
	note?: string;
	count: number;
	cards: BoardCardItem[];
	empty?: string;
}

const EMPTY: Record<BoardColumnId, string> = { forYou: "Nothing waits for you.", nextUp: "Nothing is planned yet.", working: "Nothing is at work.", done: "Nothing is done yet." };

export class GoalBoardSystem {
	private session!: WorkspaceSession;
	private goal!: () => GoalDto;
	/** The goal's agent is shown beside the page. */
	private openChat!: () => void;
	private goToSettings!: () => void;

	/** The card open beside the board: a project's id. */
	selected = $state<string | null>(null);
	panelTab = $state<ReportPanelTab>("report");
	/** The column a phone shows: one at a time, picked by the switch over them. */
	phoneColumn = $state<BoardColumnId>("forYou");
	/** The clock the goal's times read (how long it ran, since when it is stalled), a tick a minute. */
	now = $state(Date.now());
	/** The Steer box: the goal chat's composer. */
	readonly steer: GoalSteer;
	/** `<card>:<action>` on its way. */
	busy = $state<string | null>(null);
	/** Send back, waiting for what to change. */
	sendingBack = $state<string | null>(null);
	sendBackText = $state("");
	#report = new ProjectReport();
	#files = new Map<string, ChatFiles>();
	readonly #edits: DocEdits;
	readonly #apps: GoalAppsState;

	constructor(session: WorkspaceSession, goal: () => GoalDto, openChat: () => void, goToSettings: () => void) {
		this.session = session;
		this.goal = goal;
		this.openChat = openChat;
		this.goToSettings = goToSettings;
		this.#edits = new DocEdits(session.workspace!.id, (text, tone) => session.toast(text, tone));
		this.#apps = new GoalAppsState(goal().id);
		this.steer = new GoalSteer(session, goal);
		// A met goal opens on what shipped.
		if (goal().state === "done" || goal().waitingFor === "met") this.phoneColumn = "done";
	}

	/** Waits on a person with nothing moving: its decision stands out, and what works is paused. */
	readonly stalled = $derived(isStalled(this.goal(), this.now));
	/** Nothing is at work: Working reads Paused. */
	readonly held = $derived(this.goal().state === "paused" || this.stalled);

	readonly board = $derived(this.session.goals?.boards[this.goal().id] ?? null);
	readonly error = $derived(this.session.goals?.boardErrors[this.goal().id] ?? null);
	readonly loading = $derived(!this.board && !this.error);

	readonly #goalId = $derived(this.goal().id);
	/** What the projects on the board are doing, in one string: it changes only when one of them moves on. */
	readonly #projectsKey = $derived(
		Object.values(this.board?.columns ?? {})
			.flat()
			.map((card) => {
				const container = this.#container(card.id);
				return container ? `${card.id}/${container.status}/${container.agentState}/${container.closedAt ?? ""}` : card.id;
			})
			.join("|"),
	);

	#container(id: string): ContainerDto | null {
		return this.session.containerState?.byId(id) ?? null;
	}

	#filesOf(card: GoalProjectCardDto): ChatFiles | null {
		const workspace = this.session.workspace;
		if (!workspace || card.status === "draft" || card.status === "creating" || !this.#container(card.id)) return null;
		let files = this.#files.get(card.slug);
		if (!files) {
			files = chatFilesOf(workspace.id, card.slug);
			this.#files.set(card.slug, files);
		}
		return files;
	}

	#picture(card: GoalProjectCardDto): string | null {
		if (card.latestScreenshot) return card.latestScreenshot;
		const latest = projectScreenshots(this.#filesOf(card)?.paths ?? [])[0];
		return latest ? this.session.fileUrl(latest, card.slug) : null;
	}

	#working(container: ContainerDto | null): string | null {
		if (!container) return null;
		const repos = container.repos.map((repo) => repo.slug).join(", ");
		const agent = container.agentState === "running" ? `${agentName(container.agent.provider ?? "agent")} working` : null;
		return [repos, agent].filter(Boolean).join(", ") || null;
	}

	#into(container: ContainerDto | null): string | null {
		const goal = this.goal();
		const repos = container?.repos ?? [];
		const branch = goal.repos.find((repo) => repo.branch && repos.some((own) => own.repoId === repo.repoId))?.branch ?? goal.repos.find((repo) => repo.branch)?.branch;
		return branch ?? null;
	}

	#view(card: GoalBoardCardDto, column: BoardColumnId): BoardCardItem {
		const goal = this.goal();
		if (card.kind !== "project") return otherCard(card, goal.docId);
		const container = this.#container(card.id);
		return projectCard(card, column, {
			picture: column === "forYou" && card.reason === "plan" ? null : this.#picture(card),
			report: !!container?.reportAt,
			working: this.#working(container),
			into: this.#into(container),
			plan: container?.criteria.open.map((row) => row.text),
			agent: container?.agentState === "running" ? container.agent.provider : null,
			at: column === "done" && container?.closedAt ? DAY.format(new Date(container.closedAt)) : null,
			held: column === "working" && this.held,
		});
	}

	readonly columns = $derived.by((): BoardColumnView[] => {
		const board = this.board;
		const goal = this.goal();
		return BOARD_COLUMNS.map((column) => {
			const { id } = column;
			const cards = (board?.columns[id] ?? []).map((card) => this.#view(card, id));
			let all = id === "forYou" ? [...cards, ...waitingCards(goal)] : cards;
			// A stalled goal: the card that unblocks it (its question or decision) stands out.
			if (id === "forYou" && this.stalled) {
				const first = all.findIndex((card) => card.label === "Question" || card.label === "Decision");
				if (first >= 0) all = all.map((card, index) => (index === first ? { ...card, tone: "urgent" } : card));
			}
			const named = id === "working" && this.held ? { ...column, ...PAUSED_COLUMN } : column;
			return { id, title: named.title, short: named.short, icon: named.icon, tone: named.tone, note: id === "forYou" && board ? reviewNote(board) : undefined, count: all.length, cards: all, empty: all.length ? undefined : EMPTY[id] };
		});
	});

	/** The card a stalled goal waits on, to scroll to from its band. */
	readonly urgentCard = $derived(this.columns.find((column) => column.id === "forYou")?.cards.find((card) => card.tone === "urgent")?.id ?? null);

	/** How a column reads when the panel is open: only the ones that fit. */
	readonly shownColumns = $derived(this.selected ? this.columns.filter((column) => column.id === "forYou" || column.id === (this.#columnOf(this.selected!) ?? "done")) : this.columns);

	#columnOf(id: string): BoardColumnId | null {
		const columns = this.board?.columns;
		if (!columns) return null;
		return (Object.keys(columns) as BoardColumnId[]).find((column) => columns[column].some((card) => card.id === id)) ?? null;
	}

	#card(id: string): GoalBoardCardDto | null {
		const column = this.#columnOf(id);
		return column ? (this.board!.columns[column].find((card) => card.id === id) ?? null) : null;
	}

	/** Reads the screenshots of what is on the board, and follows what changes the board but is not a goal's own event. */
	follow(): void {
		$effect(() => {
			const tick = setInterval(() => (this.now = Date.now()), 30_000);
			return () => clearInterval(tick);
		});
		$effect(() => untrack(() => this.steer.start()));
		$effect(() => {
			const goalId = this.#goalId;
			return hub.subscribe(`ws:${this.session.workspace!.id}`, (event) => {
				if (event.name === "doc_edit.changed") void this.session.goals?.readBoard(goalId);
			});
		});
		// A project moved on: its card may belong in another column. On the key alone, or each read would ask for another.
		$effect(() => {
			const goalId = this.#goalId;
			void this.#projectsKey;
			untrack(() => {
				void this.session.goals?.readBoard(goalId);
				void this.session.goals?.read(goalId);
			});
		});
		$effect(() => {
			void this.#projectsKey;
			const offs = untrack(() =>
				Object.values(this.board?.columns ?? {})
					.flat()
					.flatMap((card) => (card.kind === "project" ? [this.#filesOf(card)] : []))
					.flatMap((files) => (files ? [files.use()] : [])),
			);
			return () => offs.forEach((off) => off());
		});
		$effect(() => {
			const container = this.selectedContainer;
			if (container) void this.#report.load(container.id, container.reportAt);
		});
		this.changes.follow();
	}

	// ── The panel ───────────────────────────────────────────────────

	readonly selectedCard = $derived.by((): GoalProjectCardDto | null => {
		const card = this.selected ? this.#card(this.selected) : null;
		return card?.kind === "project" ? card : null;
	});
	readonly selectedContainer = $derived(this.selected ? this.#container(this.selected) : null);
	readonly changes = new ChangesSystem({ containers: () => this.session.containerState!, container: () => this.selectedContainer, toast: (text, tone) => this.session.toast(text, tone) });
	readonly selectedChat = $derived(this.selectedContainer ? this.session.chats.controller(this.selectedContainer.chatId, this.selectedContainer.id) : null);
	/** What is typed in the panel's chat. */
	chatText = $state("");

	readonly reportState = $derived.by((): "loading" | "read" | "none" | "error" => {
		if (!this.selectedContainer?.reportAt) return "none";
		if (this.#report.text !== null) return "read";
		return this.#report.failed ? "error" : "loading";
	});
	readonly reportHtml = $derived.by((): string | null => {
		const container = this.selectedContainer;
		const text = this.#report.text;
		if (!container || !text) return null;
		return renderMarkdown(reportParts(text).body, { workspaceUrl: reportSrc((path, slug) => this.session.fileUrl(path, slug), container) });
	});
	readonly pictures = $derived.by((): ReportPanelPicture[] => {
		const card = this.selectedCard;
		if (!card) return [];
		return projectScreenshots(this.#filesOf(card)?.paths ?? []).map((path) => ({ src: this.session.fileUrl(path, card.slug), name: path.split("/").pop() ?? path }));
	});
	readonly criteriaLine = $derived(this.selectedCard?.criteria.total ? `${this.selectedCard.criteria.done} of ${this.selectedCard.criteria.total} criteria` : undefined);
	readonly projectHref = $derived(this.selectedCard ? this.session.containerHref(this.selectedCard.slug) : undefined);
	readonly panelStatus = $derived.by((): { label: string; tone: "ok" | "info" | "warn" | "neutral" } | undefined => {
		const card = this.selectedCard;
		if (!card) return undefined;
		const column = this.#columnOf(card.id);
		if (column === "done") return { label: card.status === "done" ? "Merged" : "Closed", tone: "ok" };
		if (card.reason === "ready") return { label: "Ready to merge", tone: "warn" };
		if (card.reason === "plan") return { label: "Plan to approve", tone: "warn" };
		if (card.reason === "no_account") return { label: "No account", tone: "warn" };
		if (column === "working") return { label: card.agentState === "awaiting_input" ? "Asks for help" : "Working", tone: card.agentState === "awaiting_input" ? "warn" : "info" };
		return { label: "Next up", tone: "neutral" };
	});

	open(id: string, tab: ReportPanelTab = "report"): void {
		this.selected = id;
		this.panelTab = tab;
		if (this.selectedChat) void this.selectedChat.load();
	}

	close(): void {
		this.selected = null;
	}

	async sendInPanel(): Promise<void> {
		const text = this.chatText.trim();
		const chat = this.selectedChat;
		if (!text || !chat) return;
		if (await chat.send(text)) this.chatText = "";
	}

	// ── What a person does ──────────────────────────────────────────

	async #goalChat(text: string): Promise<boolean> {
		const goal = this.goal();
		if (!goal.chatId) {
			this.session.toast("This goal's chat is gone.", "error");
			return false;
		}
		return this.session.chats.controller(goal.chatId, null).send(text);
	}


	async #run(key: string, work: () => Promise<unknown>): Promise<void> {
		if (this.busy) return;
		this.busy = key;
		try {
			await work();
		} catch (err) {
			this.session.toast(errorText(err), "error");
		} finally {
			this.busy = null;
		}
	}

	busyOf(cardId: string): string | null {
		return this.busy?.startsWith(`${cardId}\n`) ? this.busy.slice(cardId.length + 1) : null;
	}

	action(cardId: string, action: string): Promise<void> | void {
		const goal = this.goal();
		const goals = this.session.goals!;
		const id = action as BoardActionId;
		const card = this.#card(cardId);
		const key = `${cardId}\n${id}`;
		switch (id) {
			case "approve-plan":
				return this.#run(key, () => goals.approve(goal.id, cardId));
			case "not-now":
				return this.#run(key, () => goals.notNow(goal.id, cardId));
			case "bring-back":
				return this.#run(key, () => goals.move(goal.id, cardId, 0, "forYou"));
			case "merge":
				return this.#run(key, () => goals.move(goal.id, cardId, 0, "done"));
			case "edit-plan":
				return void goto(`${this.session.containerHref((card as GoalProjectCardDto).slug)}?tab=plan`);
			case "open":
				return void goto(this.session.containerHref((card as GoalProjectCardDto).slug));
			case "see-report":
				return this.open(cardId);
			case "send-back":
				this.sendBackText = "";
				this.sendingBack = cardId;
				return;
			case "connect":
				return void goto("/account?tab=agents");
			case "yes":
			case "no":
				if (card?.kind === "decision") return this.#run(key, () => this.#goalChat(`About ${card.section}, ${card.key}: ${id === "yes" ? `yes, ${card.value || "go ahead"}` : "no"}.`));
				return;
			case "talk":
			case "answer":
				return this.openChat();
			case "keep":
				return this.#run(key, () => this.#edits.accept(cardId));
			case "undo":
				return this.#run(key, () => this.#edits.undo(cardId));
			case "apply":
				return this.#run(key, async () => {
					await this.#apps.load();
					await this.#apps.apply(cardId, (text) => this.session.toast(text, "error"));
				});
			case "reject":
				return this.#run(key, async () => {
					await this.#apps.load();
					await this.#apps.reject(cardId, (text) => this.session.toast(text, "error"));
				});
			case "set-secret":
				return this.goToSettings();
		}
	}

	async sendBack(): Promise<void> {
		const id = this.sendingBack;
		const text = this.sendBackText.trim();
		const container = id ? this.#container(id) : null;
		if (!id || !text || !container) return;
		await this.#run(`${id}\nsend-back`, async () => {
			if (await this.session.chats.controller(container.chatId, container.id).send(text)) this.sendingBack = null;
		});
	}

	/** A card dropped on a column: the same as its button, or said why not. */
	drop(cardId: string, to: BoardColumnId, position: number): Promise<void> | void {
		const card = this.#card(cardId);
		const from = this.#columnOf(cardId);
		if (!card || !from) return;
		const action = dropAction(card, from, to);
		if (action === "move") return this.#run(`${cardId}\nmove`, () => this.session.goals!.move(this.goal().id, cardId, position));
		if (!action) {
			if (from !== to) this.session.toast(dropRefusal(card, to), "error");
			return;
		}
		return this.action(cardId, action);
	}

	/** Keep and Undo beside a doc: the edits to this doc that wait. */
	readonly docEdits = $derived.by(() => {
		const docId = this.goal().docId;
		return (this.board?.columns.forYou ?? []).flatMap((card) => (card.kind === "doc_edit" && card.docId === docId ? [card] : []));
	});

}
