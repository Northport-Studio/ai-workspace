<script lang="ts">
	/*
	 * A chat's messages, following its end. A long chat draws only the messages around what is in view (`feed-window.ts`):
	 * room stands in for the others above and below, so scrolling through thousands of them keeps the page light.
	 */
	import { tick, untrack, type Snippet } from "svelte";
	import { Banner, Button, ChatMessage, ChatTurnRail, FilePeek, Icon, ImageLightbox, MentionPeek, Spinner } from "@yard/shared/ui";
	import type { MentionPerson } from "@yard/shared/chat";
	import type { Reference } from "@yard/shared/doc";
	import { projectTestRuns, type TestRunDto } from "#lib/container/progress.ts";
	import type { ProjectPreviews } from "#lib/container/previews.svelte.ts";
	import type { GithubLinks, LinkPlace } from "#lib/github/links.svelte.ts";
	import type { VaultFix } from "#lib/runners/settings-param.ts";
	import type { ChatController, ChatMessageDto } from "./chat.svelte.ts";
	import { activeTurn, chatTurns, type TurnTests } from "./feed.ts";
	import { feedLinks } from "./feed-links.ts";
	import { estimateOf, FIRST, type FeedWindow, follow, GAP, indexAt, OVERSCAN, roomOf, SMALL, spanOf, windowOf } from "./feed-window.ts";
	import FeedBackground from "./FeedBackground.svelte";
	import FeedMessage, { type FeedTogether } from "./FeedMessage.svelte";
	import LiveTurn from "./LiveTurn.svelte";
	import type { FilePeek as FilePeeks } from "./file-peek.svelte.ts";
	import type { MentionPeeks } from "./mention-peek.svelte.ts";
	import { messageMentions, referenceChipOf } from "./message-mentions.ts";
	import { type OpenPictures, openPictures } from "./image-viewer.svelte.ts";
	import { OptionPictures } from "./option-pictures.svelte.ts";

	interface Props {
		chat: ChatController;
		/** The signed-in person's id: their own messages carry no name. */
		me: string;
		/** What the agent says about itself at the top of the conversation. */
		intro: string;
		/** Sends the filled-in question form. */
		onanswer: () => void;
		/** Where a file named in a reply or a tool step leads, or null when it is not a file that exists. */
		fileHref?: (text: string) => string | null;
		/** Where a workspace path in a reply loads from, for its images, video and audio. */
		fileSrc?: (path: string) => string | null;
		/** A link to a file was followed (the router opens it). */
		onfileopen?: () => void;
		/** Shows a short preview of a file link while the pointer rests on it. */
		peek?: FilePeeks;
		/** Links to the workspace's repositories on GitHub: chips, and a card while the pointer rests on one. */
		github?: GithubLinks;
		/** Mentions in messages (files, docs, blocks, repositories, monitors, people): their chips, and a card while the pointer rests on one. */
		mentions?: MentionPeeks;
		/** The people `@Name` may name in this chat. */
		people?: MentionPerson[];
		/** Where this chat is, for where a linked file opens. */
		githubPlace?: LinkPlace;
		/** The cards under an agent message that offers something (`actions`): suggest it, connect what is missing. */
		actions?: Snippet<[ChatMessageDto]>;
		/** Under an agent message, after its actions: what its turn changed (a doc edit batch). */
		after?: Snippet<[ChatMessageDto]>;
		/** Under a reply that filed things into the library (`message.filed`): the "Filed by the filing rules" card. */
		filed?: Snippet<[ChatMessageDto]>;
		/** A system line about an action (`message.actionVersion`, `message.actionRun`): its card. */
		actionCards?: Snippet<[ChatMessageDto]>;
		/** Agents working together: their cards, and what can be done with them. Left out, plain replies only. */
		together?: FeedTogether | null;
		/** The person may start a turn that waits in the runner's queue right away, over the runner's limit. */
		canStartNow?: boolean;
		/** Where the runner's limit is changed, for someone who may change it. */
		limitHref?: string | null;
		/** Where the workspace's memory limit is changed (Settings → Resources), for someone who may change it. */
		memoryHref?: string | null;
		/** The person may stop a running subagent, as they may stop the turn. */
		canStopSubagents?: boolean;
		/** At the end of the feed, after the last message: e.g. the card that connects an agent after a refused send. */
		notice?: Snippet;
		/** The workspace's runner is connected: a resumed turn starts at once rather than when it is back. */
		runnerOnline?: boolean;
		/** In a doc's chat column: a stopped turn says what it did and offers Continue, a failed one says it could not finish. */
		docs?: boolean;
		/** The test runs of the project this chat is in: how far each is, in the list of background work. */
		testRuns?: TestRunDto[];
		/**
		 * "Check on main" on the agent's failed test runs: each repository's base branch by its slug, the runs being
		 * asked for, and what runs one again on its base. Absent: no such button (someone who can only read).
		 */
		checkBase?: { branches: Record<string, string>; checking: string[]; oncheck: (runId: string) => void } | null;
		/** The ports the project's box listens on: background work that listens gets an Open button. */
		previews?: ProjectPreviews | null;
		/** Where the publish dialog sends someone: the runner's settings, and the project's apps. */
		publishHrefs?: { runners: string; apps?: string } | null;
		/**
		 * What the lightbox of a reply's pictures can put in the next message, by the picture's path as the reply wrote
		 * it: the picture itself, attached, or a comment on it. Without it the lightbox only shows them.
		 */
		images?: { reference: (path: string) => void; comment: (path: string, text: string) => void; referenced: (path: string) => boolean };
		/**
		 * "Sign in again" on a "needs signing in again" notice: the sign-in dialog on this page, for the account the turn
		 * was refused with (when known). Without it the notice opens Account → Agents over this page.
		 */
		onsignin?: (provider: string | null, accountId: string | null) => void;
		/** Whether that account (or, when unknown, the agent's account in use) is signed in again: the notice then says so and offers Try again. */
		signedIn?: (provider: string | null, accountId: string | null) => boolean;
		/**
		 * A turn refused because the runner has no vault access (`vault_missing`): where an admin approves that runner
		 * (by the id the error names, else the workspace's), or null when no one approves it (an official runner).
		 */
		vaultFix?: (runnerId: string | null) => VaultFix | null;
		/** "Copy link for an admin": copies the approval address and says so. */
		oncopyvault?: (link: string) => void;
		/** A turn refused because the runner is too old (`runner_outdated`): its settings, for someone who may update it. */
		updateHref?: (runnerId: string | null) => string | null;
		/** "Save to mod" on a view a reply drafted: the view's source (docs/public/mods/views.md). */
		onsaveview?: (source: Record<string, unknown>) => void;
	}

	/** Ended remote sessions whose details are open again (plan 20); a running one always shows them. */
	let remoteOpen = $state<Record<string, boolean>>({}); // ui-state: which sessions' details are open
	let { together = null, chat: given, me, intro, docs = false, onanswer, after, fileHref, fileSrc, onfileopen, peek, github, mentions, people = [], githubPlace, actions, filed, actionCards, notice, canStartNow = false, limitHref = null, memoryHref = null, canStopSubagents = false, runnerOnline = true, testRuns = [], checkBase = null, previews = null, publishHrefs = null, images, onsignin, signedIn, vaultFix, oncopyvault, updateHref, onsaveview }: Props = $props();
	// The panel keys a feed on its chat, so a feed has one chat for life. Holding it here means a feed on its way out,
	// whose chat the panel has already dropped (leaving a page), still reads the one it was drawn for and not null.
	const chat = untrack(() => given);

	/** The pictures of a reply, opened one at a time over the page. */
	/** The open pictures, the comment being written on one, and what happened to the last reference or comment. */
	type OpenViewer = OpenPictures & { comment: string; note: string };
	let viewer = $state.raw<OpenViewer | null>(null); // ui-state: the pictures open in the lightbox
	const lightboxImages = $derived((viewer?.images ?? []).map((image) => ({ ...image, referenced: images?.referenced(image.path) ?? false })));
	const showPictures = (set: OpenPictures["images"], index: number) => {
		const open = openPictures(set, index);
		viewer = open && { ...open, comment: "", note: "" };
	};
	/** The links, chips and pictures in the messages: their cards, and what opens them. */
	const links = feedLinks(() => ({ peek, github, mentions, onfileopen }), showPictures);

	/** How many people wrote in this chat: with more than one, every message says whose it is, yours included. */
	const writers = $derived(new Set(chat.messages.flatMap((m) => (m.role === "user" && m.author ? [m.author.id] : []))).size);

	// The pictures of question options load from the chat's directory, as images in replies do.
	const pictures = $derived(fileSrc ? new OptionPictures(fileSrc) : null);

	const githubPill = $derived(github && githubPlace ? (url: string, text: string | null) => github.pill(url, text, githubPlace) : undefined);
	const referencePill = $derived(github && githubPlace ? (source: string) => github.referencePill(source, githubPlace) : undefined);
	/** A reply's `[[block:…]]`, `[[file:…]]`, `[[link:…]]` references: chips, a deleted block's marked missing. */
	const referenceChip = $derived((ref: Reference) => referenceChipOf(ref, { fileHref, chip: mentions ? (r, extra) => mentions.chip(r, extra) : undefined, missing: mentions ? (r) => mentions.missing(r) : undefined }));
	/** Who `@Name` may name: the people of the room, and everyone who wrote in this chat. */
	const roomPeople = $derived.by(() => {
		const byId = new Map<string, MentionPerson>(people.map((person) => [person.id, person]));
		for (const m of chat.messages) if (m.role === "user" && m.author && !byId.has(m.author.id)) byId.set(m.author.id, { id: m.author.id, name: m.author.name });
		return [...byId.values()];
	});
	/** A person's message: its mentions as chips, and what it was sent with as a grouped row. In a doc's chat the doc itself is left out of the row. */
	const sentWith = (message: ChatMessageDto) =>
		messageMentions(message, { people: roomPeople, fileHref, chip: mentions ? (r, extra) => mentions.chip(r, extra) : undefined, reference: referenceChip, skip: docs ? message.context.filter((c) => c.type === "doc").map((c) => `doc:${c.id}`) : [] });

	/** How close to the end still counts as "at the bottom". */
	const NEAR = 40;
	/** How far below the top of the feed a message lands after a jump. */
	const TURN_MARGIN = 12;

	let scroller = $state<HTMLDivElement>(); // ui-state: the scroller's element
	let content = $state<HTMLDivElement>(); // ui-state: the content's element
	let root = $state<HTMLDivElement>(); // ui-state: the root element
	/** Something arrived while the person was reading further up. */
	let unseen = $state(false); // ui-state: new messages below the scroll position
	/** Tool steps that are expanded, by message id (`live` for the turn in progress). */
	let expanded = $state<Record<string, boolean>>({}); // ui-state: which tool steps are expanded
	/** Following the end of the conversation. Plain: nothing renders from it. */
	let pinned = true;

	const live = $derived(chat.live);
	/** The last agent reply: a failed one offers Retry (to the chat's owner). */
	const lastAgentId = $derived(chat.messages.findLast((m) => m.role === "agent")?.id ?? null);
	const canRetry = $derived(chat.mine && chat.status === "error" && !live);
	const asking = $derived(chat.openQuestions);
	/** Changes whenever there is something new at the end. */
	const tail = $derived(`${chat.messages[chat.messages.length - 1]?.id ?? ""}:${live ? `${live.text.length}:${live.activity.length}` : ""}`);

	/** The messages drawn, by id (see `feed-window.ts`); null draws the newest ones. */
	let drawn = $state.raw<FeedWindow | null>(null); // ui-state: which messages of a long chat are drawn
	/** Each message's height as last drawn, and what one never drawn counts as. Plain: read when the window moves. */
	const heights = new Map<string, number>();
	let estimate = estimateOf(heights);
	const ids = $derived(chat.messages.map((m) => m.id));
	const span = $derived(spanOf(ids, drawn));
	const shown = $derived(chat.messages.slice(span.start, span.end));
	/** The room standing in for the messages above and below those drawn. */
	const roomAbove = $derived(roomOf(ids.slice(0, span.start), heights, estimate));
	const roomBelow = $derived(roomOf(ids.slice(span.end), heights, estimate));

	/** Where the feed was at the last look, to tell the person scrolling up from the feed growing under them. */
	let lastTop = 0;
	/** The feed is scrolled down from its first message: the bar at its top covers what scrolls under it. */
	let scrolledDown = $state(false); // ui-state: the scroll position

	function toBottom() {
		if (!scroller) return;
		scroller.scrollTop = scroller.scrollHeight;
		lastTop = scroller.scrollTop;
	}

	/** Moves the feed by `delta` without it counting as the person scrolling. */
	function shift(delta: number) {
		if (!scroller || Math.abs(delta) < 1) return;
		scroller.scrollTop += delta;
		lastTop = scroller.scrollTop;
		if (jumped) jumped.top = scroller.scrollTop;
		if (held !== null) held = scroller.scrollTop;
	}

	/** Draws the messages `next` (indexes); what is being read (`anchor`) stays where it is, unless the feed follows its end. */
	async function redraw(next: { start: number; end: number }, anchor: HTMLElement | null) {
		const was = anchor?.getBoundingClientRect().top ?? 0;
		estimate = estimateOf(heights);
		drawn = windowOf(ids, next.start, next.end);
		await tick();
		if (!pinned && anchor?.isConnected) shift(anchor.getBoundingClientRect().top - was);
		// What is in view is other messages now: the turn being read, and whether the window reaches far enough.
		measureSoon();
	}

	/**
	 * Notes the height of each message drawn, and moves what is drawn once what is in view comes near one of its ends.
	 * Scrolled into the room standing in for messages not drawn, those at that spot are drawn.
	 */
	function reflow() {
		if (!scroller || !content || ids.length <= SMALL) return;
		const view = scroller.getBoundingClientRect();
		const entries = content.querySelectorAll<HTMLElement>(":scope > [data-chat-entry]");
		let first = -1;
		let last = -1;
		let anchor: HTMLElement | null = null;
		for (const [k, entry] of [...entries].entries()) {
			const box = entry.getBoundingClientRect();
			heights.set(entry.dataset.chatEntry!, Math.round(box.height));
			if (box.height <= 0 || box.bottom <= view.top || box.top >= view.bottom) continue;
			if (first < 0) (first = span.start + k), (anchor = entry);
			last = span.start + k;
		}
		if (first < 0) {
			const above = content.querySelector<HTMLElement>(":scope > [data-chat-spacer='above']")?.getBoundingClientRect();
			const below = content.querySelector<HTMLElement>(":scope > [data-chat-spacer='below']")?.getBoundingClientRect();
			const room = above && above.bottom > view.top && above.top < view.bottom ? { box: above, from: 0 } : below && below.bottom > view.top && below.top < view.bottom ? { box: below, from: span.end } : null;
			if (!room) return;
			const offset = Math.max(0, view.top - room.box.top);
			first = indexAt(ids, room.from, offset, heights, estimate);
			last = indexAt(ids, room.from, offset + view.height, heights, estimate);
		}
		const next = follow(ids.length, span, first, last);
		if (next) void redraw(next, anchor);
	}

	/** Room under the last message, so the feed opens on a whole message: what the top bar would slice goes under it. */
	let tailRoom = $state(0); // ui-state: measured room under the last message
	/** Until when the feed, just opened, still settles on whole messages as what it shows takes its height. */
	let settleUntil = 0;
	let opened = false;

	/**
	 * The feed opens at its end, and the solid bar at its top ("Show earlier messages") would slice the message under it
	 * ("…after a delete."). A little room under the last message lets the feed scroll that message under the bar, so the
	 * first message in sight starts right under it. Never more than a third of the feed: a long message stays sliced.
	 */
	function settle() {
		if (!scroller || !content || !pinned) return;
		const bar = root?.querySelector<HTMLElement>("[data-chat-top-bar]");
		if (!bar) return;
		const edge = bar.getBoundingClientRect().bottom;
		// A message is one entry (`data-chat-entry`): its name row, reply and steps go under the bar together.
		const boxes = [...content.children].flatMap((el) => {
			if (!(el instanceof HTMLElement) || el.hasAttribute("data-chat-top-bar") || el.hasAttribute("data-chat-spacer")) return [];
			const box = el.getBoundingClientRect();
			return box.height > 0 ? [{ el, top: box.top, bottom: box.bottom }] : [];
		});
		const index = boxes.findIndex((box) => box.top < edge - 1 && box.bottom + GAP > edge + 1);
		const cut = boxes[index];
		if (!cut) return;
		const room = tailRoom + cut.bottom + GAP - edge;
		if (room <= scroller.clientHeight / 3) {
			tailRoom = Math.round(room);
			void tick().then(toBottom);
			return;
		}
		// The newest message is taller than the feed shows under the bar: the feed opens on its head (the agent's name row)
		// instead. A turn going on (`data-chat-live`) is no message yet: the feed keeps following its end. A feed not laid
		// out yet (no height) waits for the next look.
		const view = scroller.getBoundingClientRect().bottom - edge;
		if (view < 80 || cut.bottom - cut.top <= view) return;
		if (cut.el !== boxes.findLast((box) => box.el.matches("[data-chat-entry], [data-chat-live]"))?.el || cut.el.hasAttribute("data-chat-live")) return;
		pinned = false;
		scroller.scrollTop -= Math.ceil(edge - cut.top + GAP);
		lastTop = held = scroller.scrollTop;
	}
	/**
	 * "Show 12 earlier messages": a chat's messages are numbered from 1 with no gaps, so the first one loaded says how
	 * many are not loaded yet. With all of them loaded, the bar goes back up over the ones scrolled away (`above`).
	 */
	let above = $state(0); // ui-state: measured height
	const earlierLabel = $derived.by(() => {
		const count = chat.hasMore ? (chat.messages[0]?.seq ?? 1) - 1 : above;
		return count > 0 ? `Show ${count} earlier message${count === 1 ? "" : "s"}` : "Show earlier messages";
	});
	/** Where `settle` put the feed on the newest message's head: being that close to the end does not pin it again. */
	let held: number | null = null;

	function onscroll() {
		if (!scroller) return;
		const top = scroller.scrollTop;
		scrolledDown = top > 1;
		// The person moved on from the turn they jumped to; the feed growing under it does not count.
		if (jumped && Math.abs(top - jumped.top) > 1) jumped = null;
		measureSoon();
		// Only moving up lets go of the end: new content makes the distance grow without anyone scrolling.
		if (held !== null && Math.abs(top - held) > 1) held = null;
		if (held === null && scroller.scrollHeight - top - scroller.clientHeight < NEAR) pinned = true;
		else if (top < lastTop - 1) pinned = false;
		lastTop = top;
		if (pinned) unseen = false;
		// A preview whose link scrolled out of the feed has nothing left to point at.
		if (peek?.anchor) {
			const link = peek.anchor.getBoundingClientRect();
			const view = scroller.getBoundingClientRect();
			if (link.bottom < view.top || link.top > view.bottom) peek.hide();
		}
		if (mentions?.anchor) {
			const chip = mentions.anchor.getBoundingClientRect();
			const view = scroller.getBoundingClientRect();
			if (chip.bottom < view.top || chip.top > view.bottom) mentions.hide();
		}
	}

	// Whatever makes the feed taller (a message, streamed text, highlighted code, an opened step list) or its
	// window shorter (the queue strip, a growing draft) keeps the end in view.
	$effect(() => {
		if (!content || !scroller) return;
		const observer = new ResizeObserver(() => {
			onscroll();
			if (pinned) toBottom();
			if (performance.now() < settleUntil) requestAnimationFrame(settle);
		});
		observer.observe(content);
		observer.observe(scroller);
		return () => observer.disconnect();
	});

	const turns = $derived(chatTurns(chat.messages, me));
	/** The turn being read, marked on the rail. */
	let activeId = $state<string | null>(null); // ui-state: the turn scrolled to
	/** The turn just jumped to stays the active one until the feed moves: a short one near the end cannot reach the reading line. */
	let jumped: { id: string; top: number } | null = null;
	/** The message tinted for a moment after a jump. */
	let tinted = $state<string | null>(null); // ui-state: a brief highlight after a jump
	let tintTimer: ReturnType<typeof setTimeout> | undefined;
	let measureFrame = 0;

	const turnElement = (id: string) => content?.querySelector<HTMLElement>(`[data-chat-turn="${CSS.escape(id)}"]`) ?? null;

	/** Reading where every turn is costs layout: at most once a frame, however many scroll events arrive. */
	function measureSoon() {
		if (measureFrame) return;
		measureFrame = requestAnimationFrame(() => {
			measureFrame = 0;
			if (!scroller || !content) return;
			reflow();
			// The messages that start above the top of the feed, for "Show 3 earlier messages" once all are loaded.
			const feedTop = scroller.getBoundingClientRect().top;
			above =
				span.start +
				[...content.querySelectorAll<HTMLElement>(":scope > [data-chat-entry]")].filter((entry) => {
					const box = entry.getBoundingClientRect();
					return box.height > 0 && box.top < feedTop - 1;
				}).length;
			if (jumped && turnElement(jumped.id)) {
				activeId = jumped.id;
				return;
			}
			const elements = [...content.querySelectorAll<HTMLElement>("[data-chat-turn]")];
			const viewTop = scroller.getBoundingClientRect().top;
			const atEnd = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < NEAR;
			const index = activeTurn(elements.map((el) => el.getBoundingClientRect().top), viewTop, scroller.clientHeight, atEnd);
			activeId = elements[index]?.dataset.chatTurn ?? null;
		});
	}

	$effect(() => {
		void turns;
		measureSoon();
	});
	$effect(() => () => {
		cancelAnimationFrame(measureFrame);
		clearTimeout(tintTimer);
	});

	/** Puts a person's message at the top of the feed and lets go of the end: what streams meanwhile only offers "New messages". */
	async function jumpToTurn(id: string) {
		const index = ids.indexOf(id);
		if (!scroller || index < 0) return;
		pinned = false;
		// Not drawn: the messages around it are, first.
		if (index < span.start || index >= span.end) {
			estimate = estimateOf(heights);
			drawn = windowOf(ids, index - OVERSCAN, index + 1 + OVERSCAN);
			await tick();
		}
		const element = turnElement(id);
		if (!scroller || !element) return;
		scroller.scrollTop += element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - TURN_MARGIN;
		lastTop = scroller.scrollTop;
		jumped = { id, top: scroller.scrollTop };
		activeId = id;
		onscroll();
		tinted = id;
		clearTimeout(tintTimer);
		tintTimer = setTimeout(() => (tinted = null), 1000);
	}

	/** Back to the first message: a long chat draws its first ones and goes there at once. */
	async function toStart() {
		if (!scroller) return;
		if (ids.length <= SMALL) return scroller.scrollTo({ top: 0, behavior: "smooth" });
		pinned = false;
		jumped = null;
		estimate = estimateOf(heights);
		drawn = windowOf(ids, 0, FIRST);
		await tick();
		scroller.scrollTop = 0;
		lastTop = 0;
	}

	/** Alt+Up and Alt+Down: the turn before or after the one being read. Writing in a question or a composer keeps its keys. */
	function turnKeys(event: KeyboardEvent) {
		if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
		if (event.target instanceof HTMLElement && event.target.closest("textarea, input, [contenteditable='true']")) return;
		event.preventDefault();
		const index = turns.findIndex((turn) => turn.id === activeId);
		const next = turns[index + (event.key === "ArrowUp" ? -1 : 1)];
		if (index >= 0 && next) void jumpToTurn(next.id);
	}

	let seen = "";
	let lastId = "";
	$effect(() => {
		const now = tail;
		if (now === seen) return;
		const first = seen === "";
		seen = now;
		// Sending something is asking to see what comes back.
		const last = chat.messages[chat.messages.length - 1];
		if (last && last.id !== lastId && last.role === "user" && last.author?.id === me && !first) {
			pinned = true;
			jumped = null;
		}
		lastId = last?.id ?? "";
		// A scroll the browser has not reported yet counts: new text must not pull someone back who just moved up.
		onscroll();
		// Following the end: what is drawn reaches it.
		if (pinned || first) {
			toBottom();
			if (untrack(() => drawn?.to)) (drawn = null), void tick().then(toBottom);
		} else unseen = true;
		// The first messages drawn: settle on a whole one under the top bar (the bar shows once the feed is scrolled). Anything
		// new after that gives the room back: the end of the feed is the new message.
		if (!opened && chat.messages.length) {
			opened = true;
			settleUntil = performance.now() + 2000;
			void tick().then(() => requestAnimationFrame(settle));
		} else if (opened && tailRoom && performance.now() >= settleUntil) tailRoom = 0;
		// A streamed reply is drawn again as it grows: a preview of a link that was replaced closes.
		void tick().then(() => {
			if (peek?.anchor && !peek.anchor.isConnected) peek.hide();
			if (mentions?.anchor && !mentions.anchor.isConnected) mentions.hide();
		});
	});

	async function jump() {
		pinned = true;
		jumped = null;
		unseen = false;
		drawn = null;
		await tick();
		toBottom();
	}

	/** Earlier messages are put above without moving what is being read. */
	async function older() {
		if (!scroller) return;
		const anchor = content?.querySelector<HTMLElement>("[data-chat-message]") ?? null;
		const was = anchor?.getBoundingClientRect().top ?? 0;
		const height = scroller.scrollHeight;
		const top = scroller.scrollTop;
		// The messages drawn stay drawn: a chat that grows long with what comes in would otherwise draw only its newest ones.
		if (!drawn && ids.length) drawn = windowOf(ids, span.start, span.end);
		if (!(await chat.loadOlder())) return;
		await tick();
		scroller.scrollTop = top + scroller.scrollHeight - height;
		lastTop = scroller.scrollTop;
		// What was just drawn above can still grow (highlighted code, pictures): the message being read stays put for a moment, until the person moves.
		const feed = scroller;
		let holding = true;
		const letGo = () => (holding = false);
		feed.addEventListener("wheel", letGo, { once: true, passive: true });
		feed.addEventListener("pointerdown", letGo, { once: true, passive: true });
		const until = performance.now() + 1500;
		// Where the hold left the feed: a scroll from anywhere else (keys, the scrollbar, a jump) is the person moving on.
		let held = feed.scrollTop;
		const hold = () => {
			if (holding && Math.abs(feed.scrollTop - held) > 1) letGo();
			if (holding && anchor?.isConnected) {
				const drift = anchor.getBoundingClientRect().top - was;
				if (Math.abs(drift) >= 1) {
					feed.scrollTop += drift;
					lastTop = feed.scrollTop;
				}
				held = feed.scrollTop;
			}
			if (holding && performance.now() < until) requestAnimationFrame(hold);
			else {
				feed.removeEventListener("wheel", letGo);
				feed.removeEventListener("pointerdown", letGo);
			}
		};
		requestAnimationFrame(hold);
	}

	const toggle = (id: string) => (expanded = { ...expanded, [id]: !expanded[id] });

	/** The project's test runs, with the background processes that are a test command started without `yard run`. */
	const runs = $derived(projectTestRuns({ testRuns, background: chat.background }));
	/** The tests a reply's turn ran (the agent's runs of this chat since the message before it): how the last one came out. */
	function turnTests(message: ChatMessageDto): TurnTests | null {
		const at = chat.messages.indexOf(message);
		const since = Date.parse(chat.messages.slice(0, at).findLast((m) => m.role === "user")?.createdAt ?? "") || 0;
		const until = Date.parse(message.createdAt);
		const run = runs.filter((one) => one.chatId === chat.id && one.origin === "agent" && one.state !== "running" && Date.parse(one.startedAt) > since && Date.parse(one.startedAt) <= until).at(-1);
		return run ? { passed: run.passed, failed: run.failed, unit: run.unit } : null;
	}
</script>

<svelte:window onkeydown={(event) => event.key === "Escape" && links.hideAll()} />

{#snippet earlier(onclick: () => void, data: Record<string, string>)}
	<button type="button" disabled={chat.loadingOlder} {onclick} class="flex h-8 items-center gap-1.5 rounded-(--r-2) border-none bg-transparent px-2 text-(length:--text-sm)/(--lh) font-medium text-fg transition-colors duration-150 hover:bg-(--hover)" {...data}>
		{#if chat.loadingOlder}<Spinner size={12} />Loading…{:else}<Icon name="chevron-up" size={16} />{earlierLabel}{/if}
	</button>
{/snippet}

<div bind:this={root} class="relative flex min-h-0 flex-1 flex-col">
	{#if !chat.hasMore && chat.loaded && scrolledDown}
		<!-- Every message is here but the first ones are scrolled away: the same solid bar covers the top, over the feed so nothing moves, and goes back to them. Never over the turn rail: its ticks stay clickable. -->
		<div class={["absolute inset-x-0 top-0 z-10 flex justify-center border-b border-line bg-(--panel) py-1", turns.length >= 2 && "[@media(hover:hover)]:left-4"]} data-chat-top-bar>
			{@render earlier(() => void toStart(), { "data-chat-to-start": "" })}
		</div>
	{/if}
	<!-- svelte-ignore a11y_no_static_element_interactions (hears the keys of what is focused inside) -->
	<div class="flex min-h-0 flex-1" onkeydown={turnKeys}>
		{#if turns.length >= 2}
			<ChatTurnRail {turns} active={activeId} onjump={(id) => void jumpToTurn(id)} onearlier={chat.hasMore ? older : undefined} loadingEarlier={chat.loadingOlder} />
		{/if}
		<!-- Focusable, so the keyboard can scroll the messages even when none of them has a link or button. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div bind:this={scroller} {onscroll} tabindex="0" role="region" aria-label="Messages" class="min-h-0 min-w-0 flex-1 overflow-auto [overflow-anchor:none]" data-chat-feed>
			<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (the links inside are what is pressed; this only hears about it) -->
			<div bind:this={content} class="flex flex-col gap-[11px] p-[14px]" style:padding-bottom={tailRoom ? `${14 + tailRoom}px` : undefined} onclick={links.clicked} onpointerover={links.over} onpointerout={links.out} onfocusin={links.focused} onfocusout={links.hideAll} onpointerdown={links.pressed} onkeydown={links.chipKeys}>
				{#if chat.hasMore}
					<!-- A solid bar at the top: what scrolls under it is covered cleanly, never sliced. -->
					<div class="sticky top-[-14px] z-10 -mx-[14px] -mt-[14px] flex justify-center border-b border-line bg-(--panel) py-1" data-chat-top-bar>
						{@render earlier(older, { "data-chat-older": "" })}
					</div>
				{:else if chat.loaded && !chat.error}
					<ChatMessage role="assistant" text={intro} />
				{/if}

				{#if chat.loading}
					<div class="flex items-center gap-[8px] text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner size={10} />Loading the conversation…</div>
				{:else if chat.error && chat.messages.length === 0}
					<Banner tone="red">
						{chat.error}
						{#snippet action()}<Button size="sm" variant="secondary" onclick={() => chat.load()}>Retry</Button>{/snippet}
					</Banner>
				{/if}

				{#if roomAbove > 0}<div class="flex-none" style:height="{roomAbove}px" aria-hidden="true" data-chat-spacer="above"></div>{/if}
				{#each shown as message (message.id)}
					<!-- One message's parts (agent name row, reply, steps, cards) as one entry, measured as one; it takes no room when it draws nothing. -->
					<div class="flex flex-col gap-[11px] [&:not(:has(*))]:hidden" data-chat-entry={message.id}>
						<FeedMessage
							{chat}
							{message}
							{me}
							{docs}
							{writers}
							{sentWith}
							{together}
							isLast={message.id === lastAgentId}
							{canRetry}
							asking={asking?.id === message.id}
							expanded={!!expanded[message.id]}
							ontoggle={() => toggle(message.id)}
							remoteOpen={!!remoteOpen[message.id]}
							onremotetoggle={() => (remoteOpen[message.id] = !remoteOpen[message.id])}
							tinted={tinted === message.id}
							{turnTests}
							{onanswer}
							{pictures}
							{fileHref}
							{fileSrc}
							{githubPill}
							{referencePill}
							{referenceChip}
							{actions}
							{after}
							{filed}
							{actionCards}
							{memoryHref}
							{runnerOnline}
							{onsignin}
							{signedIn}
							{vaultFix}
							{oncopyvault}
							{updateHref}
							{onsaveview}
						/>
					</div>
				{/each}
				{#if roomBelow > 0}<div class="flex-none" style:height="{roomBelow}px" aria-hidden="true" data-chat-spacer="below"></div>{/if}

				<FeedBackground {chat} {runs} {checkBase} {previews} {publishHrefs} canStop={canStopSubagents} />

				<LiveTurn {chat} {canStartNow} {limitHref} {canStopSubagents} open={!!expanded.live} ontoggle={() => toggle("live")} {fileHref} {fileSrc} {githubPill} {referencePill} {referenceChip} />

				{@render notice?.()}
			</div>
		</div>
	</div>

	{#if unseen}
		<button
			type="button"
			onclick={jump}
			class="absolute bottom-[10px] left-1/2 inline-flex h-8 -translate-x-1/2 items-center gap-1 rounded-(--r-2) border border-line-strong bg-(--panel) px-[11px] text-(length:--text-sm)/(--lh) text-fg shadow-overlay transition-colors duration-100 hover:bg-(--hover)"
			data-chat-new
		>
			New messages<Icon name="chevron-down" size={16} />
		</button>
	{/if}

	{#if mentions?.anchor && mentions.view}
		<MentionPeek anchor={mentions.anchor} id={mentions.id} {...mentions.view} onopen={"ref" in (mentions.target ?? {}) ? () => mentions.open() : undefined} onenter={() => mentions.keep()} onleave={() => mentions.leave()} />
	{/if}

	{#if peek?.anchor && peek.view}
		<FilePeek anchor={peek.anchor} {...peek.view} onenter={() => peek.keep()} onleave={() => peek.leave()} />
	{/if}

	{#if viewer}
		{@const open = viewer}
		<ImageLightbox
			images={lightboxImages}
			index={open.index}
			comment={open.comment}
			note={open.note}
			onindex={(i) => i !== open.index && (viewer = { ...open, index: i, note: "" })}
			onclose={() => (viewer = null)}
			onopen={() => ((viewer = null), onfileopen?.())}
			onreference={images
				? (i) => {
						const image = open.images[i];
						if (!image) return;
						images.reference(image.path);
						viewer = { ...open, note: `${image.name} is attached to your message.` };
					}
				: undefined}
			oncommentinput={(value) => (viewer = { ...open, comment: value })}
			oncomment={images
				? (i) => {
						const image = open.images[i];
						const text = open.comment.trim();
						if (!image || !text) return;
						images.comment(image.path, text);
						viewer = { ...open, comment: "", note: `Comment on ${image.name} added to your message.` };
					}
				: undefined}
		/>
	{/if}
</div>

<style>
	/* Messages read at 16px. The agent's replies sit on the feed without a bubble; the person's own sit on the surface. */
	[data-chat-feed] :global(.chat-md),
	[data-chat-feed] :global(.chat-text) {
		font-size: var(--text-md);
		line-height: var(--lh);
	}
	[data-chat-feed] :global([data-chat-message="user"] [data-chat-bubble]) {
		border: 1px solid var(--line);
		background: var(--surface);
		font-size: var(--text-md);
		line-height: var(--lh);
		/* Fades only on the way out: with motion off (base.css) the tint just appears and goes. */
		transition: background-color 400ms ease-out;
	}
	[data-chat-feed] :global([data-chat-message="user"][data-chat-turn-tinted] [data-chat-bubble]) {
		background: var(--accent-subtle);
		transition: none;
	}
</style>
