/**
 * What a chat's composer shows and does, for every place a chat is written in (the chat sidebar, a doc's chats): the
 * queued messages as the box lists them, the chips of the next message, its files, what dropping something on it
 * does, `@` files and dictation. One model per composer, read by `Composer`; the places pass only what differs.
 */
import { refOfEntityKey, type EntityRef } from "@yard/shared/entity";
import { PersonalChoices } from "./personal-choice.svelte.ts";
import { embedEntity, isChartKey, snapshotLabel } from "#lib/everything/embed.ts";
import type { ComposerChip, PersonalChoice, QueuedMessage, WorkRef } from "@yard/shared/ui";
import { homePath, type CodeRoot } from "#lib/code/roots.ts";
import { sourcesOf } from "#lib/code/sources.svelte.ts";
import type { ChatController } from "./chat.svelte.ts";
import { DROPPED_ICONS, type ChatRoom } from "./chat-room.ts";
import { appendDictated, type Dictation } from "./dictation.svelte.ts";
import { dropIntoChat, refusedText, type RoomHas } from "./drop-context.ts";
import type { ResourceMention } from "./mentionables.ts";
import { canCaptureScreen } from "./screen-capture.ts";
import { conversationChipLabel, ConversationPick } from "./conversation-pick.svelte.ts";
import { CHAT_TEXT_MAX } from "@yard/shared/contract";
import { pasteTextRule } from "./paste-text.ts";
import { chatContextRefs, ContextSize } from "./context-size.svelte.ts";

export interface ChatComposerOptions {
	/** The chat written in, when there is one yet. */
	chat: () => ChatController | null | undefined;
	/** The chat to write in, made when there is none yet (a doc's first reply). Defaults to `chat`. */
	ensure?: () => Promise<ChatController | null | undefined>;
	me: () => string;
	isOwner: () => boolean;
	workspaceId: () => string;
	/** The room the composer writes to, and what it holds already: what is dropped from elsewhere is attached as a link. */
	room: () => Pick<ChatRoom, "kind" | "id"> | null;
	roomHas?: () => RoomHas;
	/** Where `@` files are, from the home: a project's directory, else the workspace's. */
	root: () => CodeRoot;
	/** Writing is held (read-only, offline): the queue cannot be changed and nothing is dropped. */
	blocked?: () => boolean;
	dictation: () => Dictation;
	/** Adds dictated words to the draft. */
	dictate: (append: (draft: string) => string) => void;
	/** What `@` offers besides files (`resourceMentions`): picked, each goes in the context as a drop of it would. */
	mentions?: () => readonly ResourceMention[];
	/** Chips the place adds before the chat's own (a pin's). */
	extraChips?: () => ComposerChip[];
	/** The agent the next message goes to: its model's context window is the budget the chips are measured against. */
	agent?: () => { provider?: string | null; model?: string | null };
	toast: (text: string) => void;
}

/** The model `chatComposerModel` makes. */
export type ChatComposerModel = ReturnType<typeof chatComposerModel>;

export function chatComposerModel(options: ChatComposerOptions) {
	const ensure = options.ensure ?? (async () => options.chat());
	const blocked = () => options.blocked?.() ?? false;
	const mine = (author: string) => author === options.me() || options.isOwner();
	/** A conversation dropped on the box: which of its messages go in, chosen above the box. */
	const pick = new ConversationPick();
	/** How much of the model's context the next message's chips take: each chip's size and the budget bar. */
	const size = new ContextSize(options.workspaceId);
	$effect(() => {
		const chat = options.chat();
		const refs = chat ? chatContextRefs({ context: chat.context, monitors: chat.monitors, dropped: chat.dropped }) : [];
		size.request(refs, options.agent?.() ?? {}, chat?.id ?? null);
	});
	$effect(() => () => size.stop());
	/** A dropped entity's personal fields: its chip opens a popover with Ask each time, This chat and Never. */
	const personal = new PersonalChoices({ workspaceId: options.workspaceId, me: options.me, toast: options.toast });
	/** Opens the personal-data popover on a dropped entity's chip; a choice saved there updates the chip. */
	function openPersonal(chat: ChatController, key: string, label: string): void {
		const anchor = typeof document === "undefined" ? null : document.querySelector<HTMLElement>(`[data-composer-chip="${CSS.escape(key)}"]`);
		personal.show(key, label, chat.id ?? null, anchor);
	}
	async function choosePersonal(chat: ChatController, choice: PersonalChoice): Promise<void> {
		const key = personal.open?.key;
		const state = await personal.choose(choice);
		if (key && state) chat.dropped = chat.dropped.map((d) => (d.id === key ? { ...d, hidden: state.hidden } : d));
	}
	/** A live chart's chip chosen: a snapshot of it, dated now, goes with the message in its place. */
	async function snapshotChart(chat: ChatController, key: string, label: string): Promise<void> {
		const made = await embedEntity(options.workspaceId(), key, { key: chat.id ? `chat:${chat.id}` : `draft:${options.workspaceId()}` }, "snapshot");
		if (!made) return options.toast("Couldn't take a snapshot of the chart.");
		chat.dropped = chat.dropped.map((d) => (d.id === key ? { ...d, id: made.id, label: snapshotLabel(label, new Date()), as: "snapshot" } : d));
	}
	const props = {
		/** The messages waiting for the agent, as the box lists them: who may take back, steer or edit each. */
		get queued(): QueuedMessage[] {
			const chat = options.chat();
			return (chat?.queue ?? []).map((item) => ({
				id: item.id,
				text: `${item.held ? "Waiting for AI usage: " : ""}${item.author.id === options.me() ? item.text : `${item.author.name}: ${item.text}`}`,
				// People take back their own; owners can clear anyone's.
				removable: mine(item.author.id),
				// The same people push one into the running turn, when the turn takes it and it is a plain chat message.
				steerable: !!chat?.live?.canSteer && item.steerable && !item.pending && mine(item.author.id),
				steering: item.steering,
				// Its author edits it while it waits, or an owner; not what Yard queued itself.
				editable: item.editable && !item.pending && mine(item.author.id),
				editing: chat?.editing?.id === item.id,
			}));
		},
		/** The chips of the next message besides the room's own; what came from elsewhere is drawn as a link. */
		get chips(): ComposerChip[] {
			const chat = options.chat();
			if (!chat) return options.extraChips?.() ?? [];
			// Each chip says how much of the model's context it takes, once the preview has sized it.
			const sized = (chip: ComposerChip): ComposerChip => {
				const known = size.sizeOf(chip.id);
				return known ? { ...chip, size: known } : chip;
			};
			return [
				...(options.extraChips?.() ?? []),
				...chat.monitors.map((m) => ({ id: m.id, label: m.label, icon: "activity" as const })),
				...chat.context.map((b) => ({ id: b.id, label: b.label, icon: "square-dashed" as const, ...(b.from ? { linked: { from: b.from } } : {}) })),
				...chat.dropped.map((d): ComposerChip =>
					d.kind === "conversation"
						? { id: d.id, ref: { kind: d.kind, id: d.id, label: d.label, ...(d.range ? { range: d.range } : {}) }, label: conversationChipLabel(d), icon: "chat", choose: true }
						: d.kind === "entity"
							? // A store entity; with personal fields, choosing it opens the popover of choices for them.
								{
									id: d.id,
									...(refOfEntityKey(d.id) ? { ref: { ...refOfEntityKey(d.id)!, label: d.label } } : {}),
									label: d.label,
									icon: isChartKey(d.id) ? "activity" : "puzzle",
									// A chart says how it is read; a live one can be made a snapshot by choosing it.
									...(personal.chipKind(d.id, d.hidden) ? { kind: personal.chipKind(d.id, d.hidden)!, choose: true } : d.as ? { kind: d.as === "live" ? "Live ·" : "Snapshot ·", choose: d.as === "live" } : {}),
								}
							: { id: d.id, ref: { kind: d.kind, id: d.id, label: d.label } as EntityRef, label: d.label, icon: DROPPED_ICONS[d.kind], ...(d.from ? { linked: { from: d.from } } : {}) },
				),
				...chat.added.map((a) => ({ id: a.id, label: a.label, icon: a.kind === "repository" ? ("repo" as const) : ("square-dashed" as const), kind: "Added" })),
			].map(sized);
		},
		/** The context the next message gives, against the model's budget; null until sized, or with nothing given. */
		get budget(): { used: number; limit: number; partial: boolean } | null {
			return options.chat() ? size.budget : null;
		},
		get attachments() {
			return options.chat()?.attachments ?? [];
		},
		get editing(): boolean {
			return !!options.chat()?.editing;
		},
		/** Something dropped on the box or picked from its attach menu: what is not this room's goes as a link. */
		async onrefs(refs: WorkRef[]): Promise<void> {
			if (blocked() || refs.length === 0) return;
			const chat = await ensure();
			if (!chat) return;
			const refused = dropIntoChat(chat, refs, options.room(), options.roomHas?.() ?? {}, (repoId) => sourcesOf(options.workspaceId()).repos.find((mounted) => mounted.repo.id === repoId)?.repo.slug);
			if (refused.length) options.toast(refusedText(refused));
			// A store entity with personal fields: its chip says how many the AI will not read in this chat.
			for (const ref of refs.filter((one) => one.kind === "entity")) {
				if (isChartKey(ref.id)) {
					chat.dropped = chat.dropped.map((d) => (d.id === ref.id ? { ...d, as: "live" } : d));
					if (chat.id) void embedEntity(options.workspaceId(), ref.id, { key: `chat:${chat.id}` }, "live");
				}
				void personal.load(ref.id, chat.id ?? null).then((hidden) => {
					if (hidden) chat.dropped = chat.dropped.map((d) => (d.id === ref.id ? { ...d, hidden } : d));
				});
			}
			// A conversation without a range chosen yet: choose which of its messages, above the box.
			const conversation = refs.find((ref) => ref.kind === "conversation" && !ref.range);
			if (conversation) pick.open(chat, conversation.id, false);
		},
		/** The picker over a dropped conversation, while it is open. */
		get range() {
			return blocked() ? null : pick.props;
		},
		/** A conversation's chip was clicked: choose its messages again. */
		onopenchip(id: string): void {
			const chat = options.chat();
			if (!chat || blocked()) return;
			const entity = chat.dropped.find((d) => d.id === id && d.kind === "entity" && (d.hidden || personal.known[d.id]));
			if (entity) return openPersonal(chat, entity.id, entity.label);
			const chart = chat.dropped.find((d) => d.id === id && d.kind === "entity" && d.as === "live");
			if (chart) return void snapshotChart(chat, chart.id, chart.label);
			pick.open(chat, id, true);
		},
		/** "A screenshot", where the screen can be captured: a picture of it, as a file of the next message. */
		get onscreenshot() {
			return canCaptureScreen()
				? async () => {
						const chat = await ensure();
						if (chat && !(await chat.files.screenshot())) options.toast("No screenshot: the screen was not shared.");
					}
				: undefined;
		},
		async onattach(files: File[]): Promise<void> {
			(await ensure())?.attach(files);
		},
		/** Long pasted text goes in as a file: at the person's threshold, or past what a message may hold. */
		get pasteText() {
			return pasteTextRule(CHAT_TEXT_MAX);
		},
		onremoveattachment: (id: string) => options.chat()?.removeAttachment(id),
		onretryattachment: (id: string) => options.chat()?.retryAttachment(id),
		/** An `@file`: a file of the chat's directory, attached as it is. */
		async onmention(path: string): Promise<void> {
			(await ensure())?.addPaths([{ name: path.split("/").pop() || path, path: homePath(options.root(), path) }]);
		},
		/** What `@` offers besides files: Resources, the place's own first. None while writing is held. */
		get mentions(): ResourceMention[] {
			return blocked() ? [] : [...(options.mentions?.() ?? [])];
		},
		/** An `@` resource: into the context, the same as dropping its row on the box. */
		onmentionref(id: string): void {
			const found = options.mentions?.().find((entry) => entry.id === id);
			if (found) void props.onrefs([found.ref]);
		},
		get onremovequeued() {
			const chat = options.chat();
			return chat && !blocked() ? (id: string) => void chat.unqueue(id) : undefined;
		},
		get onclearqueued() {
			const chat = options.chat();
			return chat && !blocked() ? () => void chat.clearQueue(options.isOwner()) : undefined;
		},
		get onsteerqueued() {
			const chat = options.chat();
			return chat && !blocked() ? (id: string) => void chat.steer(id) : undefined;
		},
		get oneditqueued() {
			const chat = options.chat();
			return chat && !blocked() ? (id: string) => chat.editQueued(id) : undefined;
		},
		oncanceledit: () => options.chat()?.cancelEdit(),
		get dictation() {
			const dictation = options.dictation();
			return { listening: dictation.listening, supported: dictation.supported, busy: dictation.transcribing, ontoggle: () => dictation.toggle((phrase) => options.dictate((draft) => appendDictated(draft, phrase))) };
		},
	};
	return {
		/** What `Composer` takes from the model: spread onto it, beside what the place sets itself. */
		props,
		/** What `PersonalDataPopover` takes while a personal-data chip's popover is open; null when it is closed. */
		get personal() {
			const open = personal.props;
			const chat = options.chat();
			return open && chat ? { ...open, onchoose: (choice: PersonalChoice) => void choosePersonal(chat, choice) } : null;
		},
		/** Takes the attachments off the next message (`/discard`). */
		clearFiles(): void {
			options.chat()?.files.clear();
		},
	};
}
