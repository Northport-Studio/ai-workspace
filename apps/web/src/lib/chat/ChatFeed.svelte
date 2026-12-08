<script lang="ts">
	import { tick, untrack, type Snippet } from "svelte";
	import { stripChatActions, stripChatQuestions, stripChatSteps } from "@yard/shared/chat";
	import { stripReviewExplanations } from "@yard/shared/review";
	import { AgentLogo, AgentMessageCard, Composer, FindingsTable, Menu, MenuItem, StepsCard, BackgroundWorkList, type BackgroundRow, Banner, PortNotice, Button, ChatActivity, ChatMessage, costText, FilePeek, Icon, ImageLightbox, MentionPeek, MessageMentions, ModelTag, QuestionsCard, refsOfDrop, RemoteSessionCard, Spinner, Status, SubagentList, tokensText } from "@yard/shared/ui";
	import { openAccount } from "#lib/account/tabs.ts";
	import { agentName } from "./agent-choice.svelte.ts";
	import SecondOpinion from "./SecondOpinion.svelte";
	import type { Together } from "./together.svelte.ts";
	import type { CrewState } from "#lib/crew/crew.svelte.ts";
		import { AGENT_CATALOG } from "@yard/shared/contract";
	import { projectTestRuns, type TestRunDto } from "#lib/container/progress.ts";
	import type { ProjectPreviews } from "#lib/container/previews.svelte.ts";
	import PublishPortDialog from "#lib/container/PublishPortDialog.svelte";
	import type { GithubLinks, LinkPlace } from "#lib/github/links.svelte.ts";
	import AgentReply from "./AgentReply.svelte";
	import { ChatTurnRail, DragHandle, resourceDrag } from "@yard/shared/ui";
	import type { ChatActivityDto, ChatController, ChatMessageDto, ChatSubagentDto } from "./chat.svelte.ts";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { activeTurn, activityLines, activitySummary, type TurnTests, chatTurns, clockTime, completedAgents, fileName, gitTone, linkSteps, subagentsTitle } from "./feed.ts";
	import type { FilePeek as FilePeeks } from "./file-peek.svelte.ts";
	import type { MentionPeeks } from "./mention-peek.svelte.ts";
	import { messageMentions, referenceChipOf } from "./message-mentions.ts";
	import type { MentionPerson } from "@yard/shared/chat";
	import type { Reference } from "@yard/shared/doc";
	import { LightboxState, imagesAround } from "./image-viewer.svelte.ts";
	import { turnImages } from "./turn-images.ts";
	import { OptionPictures } from "./option-pictures.svelte.ts";
	import type { VaultFix } from "#lib/runners/settings-param.ts";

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
		together?: { state: Together; crew: CrewState; controller: (id: string) => ChatController; onopen: (chatId: string) => void; canAct: boolean; firstAgent: string } | null;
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

	let askAnchor = $state<HTMLElement | null>(null); // ui-state: the ask menu is open, hanging from this element
	/** Ended remote sessions whose details are open again (plan 20); a running one always shows them. */
	let remoteOpen = $state<Record<string, boolean>>({}); // ui-state: which sessions' details are open
	let { together = null, chat: given, me, intro, docs = false, onanswer, after, fileHref, fileSrc, onfileopen, peek, github, mentions, people = [], githubPlace, actions, filed, actionCards, notice, canStartNow = false, limitHref = null, memoryHref = null, canStopSubagents = false, runnerOnline = true, testRuns = [], checkBase = null, previews = null, publishHrefs = null, images, onsignin, signedIn, vaultFix, oncopyvault, updateHref, onsaveview }: Props = $props();
	// The panel keys a feed on its chat, so a feed has one chat for life. Holding it here means a feed on its way out,
	// whose chat the panel has already dropped (leaving a page), still reads the one it was drawn for and not null.
	const chat = untrack(() => given);

	/** The pictures of a reply, opened one at a time over the page. */
	const viewer = new LightboxState();
	const lightboxImages = $derived(viewer.images.map((image) => ({ ...image, referenced: images?.referenced(image.path) ?? false })));

	/** How many people wrote in this chat: with more than one, every message says whose it is, yours included. */
	const writers = $derived(new Set(chat.messages.flatMap((m) => (m.role === "user" && m.author ? [m.author.id] : []))).size);

	// The pictures of question options load from the chat's directory, as images in replies do.
	const pictures = $derived(fileSrc ? new OptionPictures(fileSrc) : null);

	const githubPill = $derived(github && githubPlace ? (url: string, text: string | null) => github.pill(url, text, githubPlace) : undefined);
	const referencePill = $derived(github && githubPlace ? (source: string) => github.referencePill(source, githubPlace) : undefined);
	/** A reply's `[[block:…]]`, `[[file:…]]`, `[[link:…]]` references: chips, a deleted block's marked missing. */
	const referenceChip = $derived((ref: Reference) => referenceChipOf(ref, { fileHref, chip: mentions ? (r, extra) => mentions.chip(r, extra) : undefined, missing: mentions ? (r) => mentions.missing(r) : undefined }));
	/** A person's message: its mentions as chips, and what it was sent with as a grouped row. In a doc's chat the doc itself is left out of the row. */
	/** Who `@Name` may name: the people of the room, and everyone who wrote in this chat. */
	const roomPeople = $derived.by(() => {
		const byId = new Map<string, MentionPerson>(people.map((person) => [person.id, person]));
		for (const m of chat.messages) if (m.role === "user" && m.author && !byId.has(m.author.id)) byId.set(m.author.id, { id: m.author.id, name: m.author.name });
		return [...byId.values()];
	});
	const sentWith = (message: ChatMessageDto) =>
		messageMentions(message, { people: roomPeople, fileHref, chip: mentions ? (r, extra) => mentions.chip(r, extra) : undefined, skip: docs ? message.context.filter((c) => c.type === "doc").map((c) => `doc:${c.id}`) : [] });

	/** How close to the end still counts as "at the bottom". */
	/** A monitor named as context by its own id (not a block) says what it is: "Flow: Sign in". */
	const MONITOR_KIND: Record<string, string> = { flow: "Flow: ", cron: "Cron monitor: ", environment: "Environment: " };
	const contextName = (ref: { id: string; type: string; title: string }) => `${ref.id.startsWith("blk_") ? "" : (MONITOR_KIND[ref.type] ?? "")}${ref.title}`;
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
	/** "CPU 94%, memory 61%": what the runner was at when it held the turn. */
	const loadText = $derived.by(() => {
		const load = live?.load;
		if (!load) return "";
		return [load.cpuPercent !== null ? `CPU ${Math.round(load.cpuPercent)}%` : null, load.memPercent !== null ? `memory ${Math.round(load.memPercent)}%` : null].filter(Boolean).join(", ");
	});
	const asking = $derived(chat.openQuestions);
	/** "3.2k tokens, $0.04": what one reply's turn used, shown while the pointer rests on the reply. */
	function turnUsageText(message: ChatMessageDto): string | null {
		const used = message.turnUsage;
		if (!used) return null;
		const tokens = used.inputTokens + used.outputTokens + used.cacheReadTokens + used.cacheWriteTokens;
		if (!tokens && used.costUsd === null) return null;
		return [`${tokensText(tokens)} tokens`, `${tokensText(used.inputTokens)} in, ${tokensText(used.outputTokens)} out`, used.costUsd !== null ? costText(used.costUsd) : null].filter(Boolean).join(", ");
	}
	/** When the pointer last came to rest on a message: its "5m ago" is read then, not when the feed was drawn. */
	let hoveredAt = $state(Date.now()); // ui-state: when the pointer last rested on a message
	const fullTime = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "full", timeStyle: "short" });
	/** Changes whenever there is something new at the end. */
	const tail = $derived(`${chat.messages[chat.messages.length - 1]?.id ?? ""}:${live ? `${live.text.length}:${live.activity.length}` : ""}`);

	/** Where the feed was at the last look, to tell the person scrolling up from the feed growing under them. */
	let lastTop = 0;
	/** The feed is scrolled down from its first message: the bar at its top covers what scrolls under it. */
	let scrolledDown = $state(false); // ui-state: the scroll position

	function toBottom() {
		if (!scroller) return;
		scroller.scrollTop = scroller.scrollHeight;
		lastTop = scroller.scrollTop;
	}

	/** The gap between the feed's messages (`gap-[11px]`). */
	const GAP = 11;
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
		// A message is one entry (`data-chat-entry`, laid out as `contents`): its name row, reply and steps go under the bar together.
		const boxes = [...content.children].flatMap((el) => {
			if (!(el instanceof HTMLElement) || el.hasAttribute("data-chat-top-bar")) return [];
			const parts = el.hasAttribute("data-chat-entry") ? [...el.children].map((part) => part.getBoundingClientRect()).filter((box) => box.height > 0) : [el.getBoundingClientRect()];
			if (!parts.length) return [];
			return [{ el, top: Math.min(...parts.map((box) => box.top)), bottom: Math.max(...parts.map((box) => box.bottom)) }];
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
			// The messages that start above the top of the feed, for "Show 3 earlier messages" once all are loaded.
			const feedTop = scroller.getBoundingClientRect().top;
			above = [...content.querySelectorAll<HTMLElement>("[data-chat-entry]")].filter((entry) => {
				const first = [...entry.children].find((part) => part.getBoundingClientRect().height > 0);
				return !!first && first.getBoundingClientRect().top < feedTop - 1;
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
	function jumpToTurn(id: string) {
		const element = turnElement(id);
		if (!scroller || !element) return;
		pinned = false;
		scroller.scrollTop += element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - TURN_MARGIN;
		lastTop = scroller.scrollTop;
		jumped = { id, top: scroller.scrollTop };
		activeId = id;
		onscroll();
		tinted = id;
		clearTimeout(tintTimer);
		tintTimer = setTimeout(() => (tinted = null), 1000);
	}

	/** Alt+Up and Alt+Down: the turn before or after the one being read. Writing in a question or a composer keeps its keys. */
	function turnKeys(event: KeyboardEvent) {
		if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
		if (event.target instanceof HTMLElement && event.target.closest("textarea, input, [contenteditable='true']")) return;
		event.preventDefault();
		const index = turns.findIndex((turn) => turn.id === activeId);
		const next = turns[index + (event.key === "ArrowUp" ? -1 : 1)];
		if (index >= 0 && next) jumpToTurn(next.id);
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
		if (pinned || first) toBottom();
		else unseen = true;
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

	function jump() {
		pinned = true;
		jumped = null;
		unseen = false;
		toBottom();
	}

	/** Earlier messages are put above without moving what is being read. */
	async function older() {
		if (!scroller) return;
		const anchor = content?.querySelector<HTMLElement>("[data-chat-message]") ?? null;
		const was = anchor?.getBoundingClientRect().top ?? 0;
		const height = scroller.scrollHeight;
		const top = scroller.scrollTop;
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

	/** The clock running subagents and background work count their time by: ticks only while one runs. */
	let now = $state(Date.now()); // ui-state: a clock tick for the times shown
	const backgroundRunning = $derived(chat.background.filter((p) => p.state === "running").length);
	/** Of those, the servers (they listen on a port): the agent does not wait for them to end. */
	const backgroundServing = $derived(chat.background.filter((p) => p.state === "running" && p.ports?.length).length);
	/** The branch a run's repository is based on, when it can be checked there ("Check on main"). */
	const baseOf = (run: TestRunDto | undefined) => (checkBase && run?.repo ? checkBase.branches[run.repo] : undefined);
	/** The project's test runs, with the background processes that are a test command started without `yard run`. */
	const runs = $derived(projectTestRuns({ testRuns, background: chat.background }));
	/** Each background process, as a test run when it is one. */
	const backgroundRows = $derived(
		chat.background.map((p): BackgroundRow => {
			const ports = p.state === "running" ? previews?.portsOf(p.pid) : undefined;
			const published = (ports ?? []).flatMap((port) => {
				const found = previews?.publishedOf(port);
				return found ? [{ host: found.host, visibility: found.visibility }] : [];
			});
			const test = runs.find((run) => run.processId === p.id);
			return { ...p, test, baseBranch: baseOf(test), ports, published };
		}),
	);
	/** The port the chat asks about (it started listening while this page was open), and the publish dialog's port. */
	const portAsked = $derived(previews?.asking ?? null);
	const dialogPort = $derived(previews?.dialog?.from === "chat" ? (previews.ports.find((p) => p.port === previews.dialog!.port) ?? null) : null);
	/** The background command that holds a port, for "It stops when bun run dev stops". */
	const holderOf = (port: number) => backgroundRows.find((row) => row.ports?.includes(port))?.command ?? null;
	/** What the person just published, said once under the background list while it stays published. */
	const confirmed = $derived(previews?.confirmed && previews.publishedOf(previews.confirmed.port) ? previews.confirmed : null);
	const confirmation = $derived.by(() => {
		if (!confirmed) return null;
		const who = confirmed.visibility === "public" ? "anyone with the address can open it" : "people of this workspace open it, signed in to Yard";
		const what = holderOf(confirmed.port) ?? confirmed.command ?? `port ${confirmed.port}`;
		const end = confirmed.until === "process" ? { before: "It stops when ", code: what, after: " stops." } : confirmed.until === "box" ? { before: "It stops when the box stops.", code: "", after: "" } : { before: "It stays until you unpublish it.", code: "", after: "" };
		return { who, ...end };
	});
	/** Ports in the box no running row holds (a shell of the agent's CLI started the server, or someone's terminal). */
	const listening = $derived.by(() => {
		if (!previews?.enabled) return [];
		const held = new Set(backgroundRows.flatMap((row) => row.ports ?? []));
		return previews.ports.filter((p) => !held.has(p.port)).map((p) => ({ port: p.port, command: p.command }));
	});
	/** When the agent last replied: a test run that ended before it is in that reply, and leaves the feed. */
	const lastReplyAt = $derived(Date.parse(chat.messages.findLast((m) => m.role === "agent")?.createdAt ?? "") || 0);
	/**
	 * Test runs of this chat's turns that are no background process of it: those of the agent's own turn while they go,
	 * and those that ended until the agent replied after them (it reports their result; the list would otherwise stay
	 * under the last reply for good, over the feed).
	 */
	const testRows = $derived(
		runs
			.filter((run) => run.chatId === chat.id && !chat.background.some((p) => p.id === run.processId))
			.filter((run) => run.state === "running" || Date.parse(run.endedAt ?? run.startedAt) > lastReplyAt)
			.map((run): BackgroundRow => ({ id: `test:${run.id}`, command: run.command, state: run.state === "running" ? "running" : run.state === "stopped" ? "stopped" : "exited", startedAt: run.startedAt, ...(run.endedAt ? { endedAt: run.endedAt } : {}), test: run, baseBranch: baseOf(run), stoppable: false })),
	);
	const testsRunning = $derived(testRows.filter((row) => row.state === "running").length);
	const ticking = $derived(!!live?.subagents.some((s) => s.status === "running") || backgroundRunning > 0 || testsRunning > 0);
	$effect(() => {
		if (!ticking) return;
		now = Date.now();
		const timer = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(timer);
	});

	/** The main agent's own steps: a subagent's are shown in its thread. Its `Delegated:` step opens that thread. */
	/** The tests a reply's turn ran (the agent's runs of this chat since the message before it): how the last one came out. */
	function turnTests(message: ChatMessageDto): TurnTests | null {
		const at = chat.messages.indexOf(message);
		const since = Date.parse(chat.messages.slice(0, at).findLast((m) => m.role === "user")?.createdAt ?? "") || 0;
		const until = Date.parse(message.createdAt);
		const run = runs.filter((one) => one.chatId === chat.id && one.origin === "agent" && one.state !== "running" && Date.parse(one.startedAt) > since && Date.parse(one.startedAt) <= until).at(-1);
		return run ? { passed: run.passed, failed: run.failed, unit: run.unit } : null;
	}
	const mainSteps = (steps: ChatActivityDto[], subagents: ChatSubagentDto[] | undefined) =>
		linkSteps(steps.filter((step) => !step.parent), fileHref, fileSrc, subagents).map((step) => (subagents?.some((s) => s.id === step.id) ? { ...step, opens: true } : step));
	const openSubagent = (id: string) => (chat.openSubagent = id);
	/** The agents that have ended are listed on their own, over the feed: the feed shows only the ones that run. */
	const openCompleted = () => (chat.completedOpen = true);

	const fileLink = (event: Event) => (event.target instanceof Element ? event.target.closest<HTMLElement>("a[data-file-link]") : null);
	/** A GitHub chip that is not a file the app opens (those show the file card): a pull request, an issue, a commit. */
	const githubLink = (event: Event) => (event.target instanceof Element ? event.target.closest<HTMLElement>("a[data-gh-link]:not([data-file-link])") : null);

	/** A mention chip that is not a file (a file's chip is a file link and shows the file card). */
	const mentionChip = (event: Event) => (event.target instanceof Element ? event.target.closest<HTMLElement>("[data-mention]:not([data-file-link])") : null);
	/** Any mention chip, a file's included. */
	const anyMention = (event: Event) => (event.target instanceof Element ? event.target.closest<HTMLElement>("[data-mention]") : null);
	/** How the last press came: a tap on a chip shows its card instead of opening it. */
	let pressedWith = "mouse";

	/** Only one card at a time: the one about to show hides the others. */
	function only(which: "file" | "github" | "mention" | "none") {
		if (which !== "file" && peek?.anchor) peek.hide();
		if (which !== "github" && github?.anchor) github.hide();
		if (which !== "mention" && mentions?.anchor) mentions.hide();
	}

	function clicked(event: MouseEvent) {
		const chip = anyMention(event);
		// A tap on a chip shows its card: the card's Open button (or a second tap on a link) opens it.
		if (chip && pressedWith === "touch" && event.button === 0) {
			const open = chip.dataset.fileLink !== undefined ? peek?.anchor === chip : mentions?.anchor === chip;
			if (!open) {
				event.preventDefault();
				if (chip.dataset.fileLink !== undefined) (only("file"), peek?.focus(chip));
				else (only("mention"), mentions?.focus(chip));
				return;
			}
		}
		peek?.hide();
		github?.hide();
		mentions?.hide();
		// A chip that is not a link (a block) opens through the page: on its canvas.
		const plain = mentionChip(event);
		if (plain && !plain.hasAttribute("href")) {
			event.preventDefault();
			openMention(plain);
			return;
		}
		// A picture opens the reply's pictures in the lightbox; ⌘/Ctrl- or Shift-click still opens its file.
		const picture = event.target instanceof Element ? event.target.closest<HTMLElement>("a[data-chat-image]") : null;
		if (picture && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
			event.preventDefault();
			const { images: set, index } = imagesAround(picture);
			viewer.show(set, index);
			return;
		}
		const link = fileLink(event);
		// ⌘/Ctrl-click on a file chip opens it on GitHub instead of in the app.
		const remote = link?.dataset.ghLink;
		if (remote && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			window.open(remote, "_blank", "noopener,noreferrer");
			return;
		}
		if (link) onfileopen?.();
	}

	function openMention(chip: HTMLElement) {
		if (!mentions) return;
		mentions.focus(chip);
		mentions.open();
	}

	/** Enter or Space on a chip that is not a link opens it, as a button does. */
	function chipKeys(event: KeyboardEvent) {
		// With a card open, Escape closes only the card: focus stays where it is, and the chat stays open.
		if (event.key === "Escape" && (mentions?.anchor || peek?.anchor || github?.anchor)) {
			event.stopPropagation();
			event.preventDefault();
			only("none");
			return;
		}
		if (event.key !== "Enter" && event.key !== " ") return;
		const chip = mentionChip(event);
		if (!chip || chip.hasAttribute("href")) return;
		event.preventDefault();
		openMention(chip);
	}

	/** Only a mouse or a pen rests on a link; a tap opens it. */
	function over(event: PointerEvent) {
		if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
		const link = fileLink(event);
		if (link) (only("file"), peek?.hover(link));
		const remote = githubLink(event);
		if (remote) (only("github"), github?.hover(remote));
		const chip = mentionChip(event);
		if (chip) (only("mention"), mentions?.hover(chip));
	}

	function out(event: PointerEvent) {
		const link = fileLink(event);
		if (link && !link.contains(event.relatedTarget as Node | null)) peek?.leave();
		const remote = githubLink(event);
		if (remote && !remote.contains(event.relatedTarget as Node | null)) github?.leave();
		const chip = mentionChip(event);
		if (chip && !chip.contains(event.relatedTarget as Node | null)) mentions?.leave();
	}

	function focused(event: FocusEvent) {
		const link = fileLink(event);
		if (link?.matches(":focus-visible")) (only("file"), peek?.focus(link));
		const remote = githubLink(event);
		if (remote?.matches(":focus-visible")) (only("github"), github?.focus(remote));
		const chip = mentionChip(event);
		if (chip?.matches(":focus-visible")) (only("mention"), mentions?.focus(chip));
	}
</script>

<svelte:window
	onkeydown={(event) => {
		if (event.key !== "Escape") return;
		if (peek?.anchor) peek.hide();
		if (github?.anchor) github.hide();
		if (mentions?.anchor) mentions.hide();
	}}
/>

{#snippet earlier(onclick: () => void, data: Record<string, string>)}
	<button type="button" disabled={chat.loadingOlder} {onclick} class="flex h-8 items-center gap-1.5 rounded-control border-none bg-transparent px-2 text-small font-medium text-fg transition-colors duration-150 hover:bg-surface-hover" {...data}>
		{#if chat.loadingOlder}<Spinner size={12} />Loading…{:else}<Icon name="chevron-up" size={16} />{earlierLabel}{/if}
	</button>
{/snippet}

<div bind:this={root} class="relative flex min-h-0 flex-1 flex-col">
	{#if !chat.hasMore && chat.loaded && scrolledDown}
		<!-- Every message is here but the first ones are scrolled away: the same solid bar covers the top, over the feed so nothing moves, and goes back to them. Never over the turn rail: its ticks stay clickable. -->
		<div class={["absolute inset-x-0 top-0 z-10 flex justify-center border-b border-line bg-surface py-1", turns.length >= 2 && "[@media(hover:hover)]:left-4"]} data-chat-top-bar>
			{@render earlier(() => scroller?.scrollTo({ top: 0, behavior: "smooth" }), { "data-chat-to-start": "" })}
		</div>
	{/if}
	<!-- svelte-ignore a11y_no_static_element_interactions (hears the keys of what is focused inside) -->
	<div class="flex min-h-0 flex-1" onkeydown={turnKeys}>
	{#if turns.length >= 2}
		<ChatTurnRail {turns} active={activeId} onjump={jumpToTurn} onearlier={chat.hasMore ? older : undefined} loadingEarlier={chat.loadingOlder} />
	{/if}
	<!-- Focusable, so the keyboard can scroll the messages even when none of them has a link or button. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div bind:this={scroller} {onscroll} tabindex="0" role="region" aria-label="Messages" class="min-h-0 min-w-0 flex-1 overflow-auto [overflow-anchor:none]" data-chat-feed>
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (the links inside are what is pressed; this only hears about it) -->
		<div bind:this={content} class="flex flex-col gap-[11px] p-[14px]" style:padding-bottom={tailRoom ? `${14 + tailRoom}px` : undefined} onclick={clicked} onpointerover={over} onpointerout={out} onfocusin={focused} onfocusout={() => (peek?.hide(), github?.hide(), mentions?.hide())} onpointerdown={(event) => (pressedWith = event.pointerType)} onkeydown={chipKeys}>
			{#if chat.hasMore}
				<!-- A solid bar at the top: what scrolls under it is covered cleanly, never sliced. -->
				<div class="sticky top-[-14px] z-10 -mx-[14px] -mt-[14px] flex justify-center border-b border-line bg-surface py-1" data-chat-top-bar>
					{@render earlier(older, { "data-chat-older": "" })}
				</div>
			{:else if chat.loaded && !chat.error}
				<ChatMessage role="assistant" text={intro} />
			{/if}

			{#if chat.loading}
				<div class="flex items-center gap-[8px] text-small text-fg-muted"><Spinner size={10} />Loading the conversation…</div>
			{:else if chat.error && chat.messages.length === 0}
				<Banner tone="red">
					{chat.error}
					{#snippet action()}<Button size="sm" variant="secondary" onclick={() => chat.load()}>Retry</Button>{/snippet}
				</Banner>
			{/if}

			{#each chat.messages as message (message.id)}
				<!-- One message's parts (agent name row, reply, steps, cards) as one entry for `settle`; `contents` keeps them flex items of the feed. -->
				<div class="contents" data-chat-entry={message.id}>
				{#if message.role === "user"}
					{@const mentioned = sentWith(message)}
					{#if docs && message.context.some((c) => c.type === "doc")}
						<!-- A doc's chat: what the composer sent it with, in a word; the context is the doc and what it places. -->
						<p class="m-0 flex items-center gap-1.5 text-small text-fg-muted" data-chat-from-composer title={`Context: ${message.context.map(contextName).join(", ")}`}>
							<Icon name="chat" size={12} />Asked<span class="flex-1"></span>from the composer · {message.context.filter((c) => c.type === "doc").map((c) => c.title).join(", ")}
						</p>
					{/if}
					<!-- svelte-ignore a11y_no_static_element_interactions (only reads when the time is shown) -->
					<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
					<div class="group/sent relative" tabindex="0" aria-keyshortcuts="Alt+A" data-resource-item={resourceDrag({ kind: "message", id: `${chat.id}#${message.id}`, label: message.text.slice(0, 40) || "Message" }, undefined, { text: message.text.split("\n").map((line) => `> ${line}`).join("\n") })["data-resource-item"]} data-chat-message="user" data-chat-turn={message.id} data-chat-turn-tinted={tinted === message.id ? "" : undefined} data-chat-steered={message.steered ? "" : undefined} data-chat-message-via={message.via} onpointerenter={() => (hoveredAt = Date.now())}>
						<DragHandle class="-left-4" drag={resourceDrag({ kind: "message", id: `${chat.id}#${message.id}`, label: message.text.slice(0, 40) || "Message" }, undefined, { text: message.text.split("\n").map((line) => `> ${line}`).join("\n") })} />
						<ChatMessage role="user" text={message.text} parts={mentioned.parts} author={message.author && (message.author.id !== me || writers > 1) ? (message.author.id === me ? "You" : message.author.name) : undefined} authorId={message.author?.id} via={message.via} />
						<span class="absolute -bottom-[11px] right-0 text-small text-fg-muted opacity-0 transition-opacity duration-100 group-hover/sent:opacity-100" title={fullTime(message.createdAt)} data-chat-sent-at>{relativeTime(message.createdAt, hoveredAt)}</span>
						{#if mentioned.groups.length}<div class="mt-1"><MessageMentions groups={mentioned.groups} /></div>{/if}
					</div>
					{#if message.fromProject}
						<div data-chat-from-project={message.fromProject.slug}>
							<ChatMessage role="log" time={clockTime(message.createdAt)} tone="accent" text="From {message.fromProject.title}, sent by its agent" href={message.fromProject.href} linkLabel="Open project" />
						</div>
					{/if}
					{#if message.fromChat}
						<div data-chat-from-chat={message.fromChat.chatId}>
							<ChatMessage role="log" time={clockTime(message.createdAt)} tone="accent" text="From the chat “{message.fromChat.title}”, sent by its agent" />
						</div>
					{/if}
					{#if message.steered}
						<ChatMessage role="log" time={clockTime(message.createdAt)} tone="accent" text="Steered: the agent read it mid-turn" />
					{/if}
				{:else if message.role === "system" && message.secondOpinion && together}
					<SecondOpinion together={together.state} parent={chat} child={together.controller(message.secondOpinion.chatId)} stage={message.secondOpinion.state} first={together.firstAgent} {fileHref} {fileSrc} />
				{:else if message.role === "system" && message.remoteSession && together}
					{@const session = message.remoteSession}
					<div class="flex w-full min-w-0" data-chat-message="system" data-chat-remote-session={session.chatId}>
						<RemoteSessionCard
							{session}
							expanded={!!remoteOpen[message.id]}
							busy={together.state.busy === `stop:${session.chatId}`}
							ontoggle={() => (remoteOpen[message.id] = !remoteOpen[message.id])}
							onstop={together.canAct ? () => void together.state.stop(session.chatId) : undefined}
							onopen={() => together.onopen(session.chatId)}
						/>
					</div>
				{:else if message.role === "system"}
					<div class="flex flex-wrap items-baseline gap-x-[10px] gap-y-[3px]" data-chat-message="system" data-chat-message-via={message.via} data-chat-git={message.git?.kind} data-chat-load={message.load?.state} data-chat-usage={message.usage ? (message.usage.held ? "held" : "resumed") : undefined} data-chat-memory={message.memory ? "" : undefined} data-chat-follow-up={message.followUp?.slug} data-chat-sent-to={message.sentTo?.slug}>
						<ChatMessage
							role="log"
							time={clockTime(message.createdAt)}
							text={message.text}
							tone={message.git ? gitTone(message.git.kind) : message.memory ? "red" : message.resources ? "accent" : message.load?.state === "queued" || message.usage?.held ? "accent" : "muted"}
							via={message.via}
							href={message.git?.url ?? message.followUp?.href ?? message.sentTo?.href}
							linkLabel={message.git?.number ? `#${message.git.number}` : message.followUp || message.sentTo ? "Open project" : undefined}
						/>
						{#if message.memory && memoryHref}
							<a class="inline-flex min-h-6 items-center text-small text-fg-muted underline underline-offset-2 hover:text-fg" href={memoryHref} title="How much memory each container of this workspace may use" data-chat-raise-memory>Raise memory limit</a>
						{:else if message.resources && memoryHref}
							<a class="inline-flex min-h-6 items-center text-small text-fg-muted underline underline-offset-2 hover:text-fg" href={memoryHref} title="The CPU, memory and /dev/shm this project's box gets" data-chat-box-resources>Resources</a>
						{/if}
						{#if actions && (message.actions?.length ?? 0) > 0}
							<!-- A card Yard itself posted (the Needs card of remote runs), under its line. -->
							<div class="w-full pt-1">{@render actions(message)}</div>
						{/if}
						{#if message.handoff}<span class="hidden" data-chat-handoff={message.handoff.to}></span>{/if}
						{#if message.crewFallthrough}<span class="hidden" data-chat-fallthrough={message.crewFallthrough.to}></span>{/if}
						{#if message.turnLimit !== undefined}<span class="hidden" data-chat-turn-limit={message.turnLimit}></span>{/if}
						{#if (message.actionVersion || message.actionRun) && actionCards}<div class="flex w-full min-w-0 max-w-[560px] flex-col">{@render actionCards(message)}</div>{/if}
						{#if message.childChat && together}<button type="button" class="min-h-6 border-0 bg-transparent p-0 text-small text-fg-muted underline underline-offset-2 hover:text-fg" data-chat-child={message.childChat.chatId} onclick={() => together.onopen(message.childChat!.chatId)}>Open {message.childChat.title}</button>{/if}
						{#if message.usage?.held && chat.mine && together?.crew.settings?.crewNoOneLeft === "ask"}
							<span class="flex flex-wrap items-center gap-1.5" data-chat-held-choose>
								<span class="text-small text-fg-muted">Nobody is left on the list. Give it to:</span>
								{#each together.crew.agents.filter((agent) => agent.enabled) as agent (agent.id)}
									<button type="button" class="inline-flex h-7 items-center gap-1.5 rounded-control border border-line bg-surface px-2 text-small text-fg hover:bg-surface-hover" data-held-agent={agent.name} onclick={() => chat.id && void together.state.chooseHeld(chat.id, agent.id)}><AgentLogo provider={agent.provider} size={14} />{agent.name}</button>
								{/each}
							</span>
						{/if}
						{#if message.usage?.held && chat.mine}
							<button type="button" class="min-h-6 cursor-pointer border-0 bg-transparent p-0 text-small text-fg-muted underline underline-offset-2 hover:text-fg disabled:cursor-default disabled:opacity-60" disabled={chat.resuming} title="Usage is available again: put the waiting messages back in the queue" data-chat-resume onclick={() => void chat.resumeUsage()}>{chat.resuming ? "Resuming…" : "Resume"}</button>
						{/if}
					</div>
				{:else}
					{#if message.agent}
						{@const entry = AGENT_CATALOG.find((one) => one.provider === message.agent?.provider)}
						<div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1" data-chat-agent-tag={message.agent.provider}>
							<ModelTag provider={message.agent.provider} name={together?.crew.agents.find((one) => one.id === message.workspaceAgentId)?.name ?? agentName(message.agent.provider, entry?.name)} model={entry?.models.find((one) => one.id === message.agent?.model)?.name ?? message.agent.model} effort={message.effort} />
						</div>
						{#if message.ruleId && together?.crew.rules.some((rule) => rule.id === message.ruleId)}
							<p class="m-0 text-small text-fg-muted" data-chat-from-rule>From the rule {together.crew.rules.find((rule) => rule.id === message.ruleId)?.name}</p>
						{/if}
					{/if}
					{#if message.fromAgentId && together}
						{@const of = (id: string | null | undefined) => together.crew.agents.find((one) => one.id === id)}
						<AgentMessageCard from={{ provider: of(message.fromAgentId)?.provider ?? "", name: of(message.fromAgentId)?.name ?? "An agent" }} to={{ provider: of(message.toAgentId)?.provider ?? "", name: of(message.toAgentId)?.name ?? "the agents here" }}>
							<AgentReply text={message.text} {fileHref} {fileSrc} {githubPill} {referencePill} {referenceChip} version={message.id} {onsaveview} />
							{#snippet attachments()}
								{#each message.attachments as path, i (i)}<span class="inline-flex h-7 max-w-full items-center rounded-control border border-line bg-surface px-2 font-mono text-small text-fg" data-agent-attachment={path}><span class="min-w-0 truncate">{fileName(path)}</span></span>{/each}
							{/snippet}
						</AgentMessageCard>
					{/if}
					{#if !(message.fromAgentId && together) && stripChatSteps(stripReviewExplanations(stripChatActions(stripChatQuestions(message.text))))}
						{@const used = turnUsageText(message)}
						<!-- svelte-ignore a11y_no_static_element_interactions (only reads when the time is shown) -->
						<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
						<div class="group/reply relative" tabindex="0" aria-keyshortcuts="Alt+A" data-resource-item={resourceDrag({ kind: "message", id: `${chat.id}#${message.id}`, label: message.text.slice(0, 40) || "Message" }, undefined, { text: message.text.split("\n").map((line) => `> ${line}`).join("\n") })["data-resource-item"]} data-chat-message="agent" onpointerenter={() => (hoveredAt = Date.now())}>
							<DragHandle class="-left-4" drag={resourceDrag({ kind: "message", id: `${chat.id}#${message.id}`, label: message.text.slice(0, 40) || "Message" }, undefined, { text: message.text.split("\n").map((line) => `> ${line}`).join("\n") })} />
							<AgentReply text={message.text} {fileHref} {fileSrc} {githubPill} {referencePill} {referenceChip} moreImages={fileHref ? turnImages(message.text, message.activity) : undefined} version={message.id} {onsaveview} />
							<span class="absolute -bottom-[11px] right-0 text-small text-fg-muted opacity-0 transition-opacity duration-100 group-hover/reply:opacity-100 [@media(hover:none)]:opacity-100" title={fullTime(message.createdAt)} data-chat-turn-usage>{[relativeTime(message.createdAt, hoveredAt), used].filter(Boolean).join(" · ")}</span>
						</div>
					{/if}
					{#if message.steps?.length && together}
						{@const steps = together.state.stepsOf(message.id, message.steps)}
						<StepsCard {steps} agents={[{ value: "", label: "By the rule" }, ...together.crew.agents.filter((one) => one.enabled).map((one) => ({ value: one.name, label: one.name }))]} canEdit={together.canAct && chat.mine} busy={together.state.busy === `steps:${message.id}`} onchange={(next) => together.state.editSteps(message.id, next)} onstart={() => chat.id && void together.state.startSteps(chat.id, message.id, steps)} onopen={(id) => together.onopen(id)} onstop={(id) => void together.state.stop(id)} />
					{/if}
					{#if message.findings?.length && together}
						{@const threads = (message.steps ?? []).flatMap((step) => (step.chatId ? [step.chatId] : []))}
						<FindingsTable
							findings={message.findings.map((row) => {
								const who = together.crew.agents.find((one) => one.name === row.by);
								return { finding: row.finding, by: row.by ? [{ provider: who?.provider ?? "", name: row.by }] : [], verdict: row.verdict, where: row.path ? `${row.path.split("/").pop()}${row.line ? `:${row.line}` : ""}` : undefined, note: row.note };
							})}
							threads={threads.length}
							onthreads={threads.length ? () => together.onopen(threads[0]!) : undefined}
							onfix={together.canAct && chat.mine ? () => void chat.send(`Fix what the review confirmed:\n${message.findings!.filter((row) => row.verdict === "confirmed").map((row) => `- ${row.finding}${row.path ? ` (${row.path}${row.line ? `:${row.line}` : ""})` : ""}`).join("\n")}`) : undefined}
						/>
					{/if}
					{#if together?.canAct && chat.mine && !chat.running && message.agent && !message.fromAgentId && message.id === lastAgentId}
						<div class="flex flex-col gap-2" data-chat-ask-another>
							<button type="button" class="inline-flex h-8 w-fit items-center gap-1.5 rounded-control border border-line-strong bg-surface px-2.5 text-small font-medium text-fg hover:bg-surface-hover" data-ask-another onclick={(event) => (askAnchor = askAnchor ? null : event.currentTarget)}><Icon name="user" size={14} />Ask another agent</button>
							{#if together.state.asking?.messageId === message.id}
								<Composer variant="question" value={together.state.asking.text} rows={2} placeholder="Only to {together.crew.agents.find((one) => one.id === together.state.asking?.agentId)?.name}: what should it look at?" canSend={!!together.state.asking.text.trim() && !together.state.busy} oninput={(value) => (together.state.asking!.text = value)} onsend={() => chat.id && void together.state.ask(chat.id)} ariaLabel="Ask another agent" sendLabel="Ask" enterSends data={{ "data-ask-text": "" }} />
							{/if}
						</div>
						{#if askAnchor}
							<Menu anchor={askAnchor} placement="top-start" width={240} label="Ask another agent" onclose={() => (askAnchor = null)}>
								{#each together.crew.agents.filter((one) => one.enabled) as agent (agent.id)}
									<MenuItem onselect={() => ((askAnchor = null), (together.state.asking = { messageId: message.id, seq: message.seq, agentId: agent.id, text: "" }))}>
										{#snippet leading()}<AgentLogo provider={agent.provider} size={16} />{/snippet}
										<span class="truncate" data-ask-agent={agent.name}>{agent.name}</span>
									</MenuItem>
								{/each}
							</Menu>
						{/if}
					{/if}
					{#if (message.subagents?.length ?? 0) > 0}
						<div data-chat-subagents><SubagentList subagents={[]} {now} completed={completedAgents(message.subagents ?? [])} oncompleted={openCompleted} onopen={openSubagent} /></div>
					{/if}
					{#if message.activity.some((step) => !step.parent)}
						{@const steps = mainSteps(message.activity, message.subagents)}
						<div data-chat-activity>
							<ChatActivity {steps} running={false} summary={activitySummary(steps, turnTests(message))} lines={activityLines(steps)} open={!!expanded[message.id]} ontoggle={() => toggle(message.id)} onopen={openSubagent} />
						</div>
					{/if}
					{#if filed && message.filed?.items.length}
						{@render filed(message)}
					{/if}
					{#if actions && (message.actions?.length ?? 0) > 0}
						{@render actions(message)}
					{/if}
					{#if after && message.role === "agent"}
						{@render after(message)}
					{/if}
					{#if message.cancelled}
						{#if docs}
							{@const steps = message.activity.filter((step) => !step.parent)}
							{@const changed = steps.some((step) => step.kind === "edit")}
							<div class="flex items-center gap-2 rounded-control border border-line bg-surface px-3 py-2 text-small text-fg-muted" data-chat-stopped="doc">
								<span class="size-3 flex-none rounded-control border-2 border-fg-muted" aria-hidden="true"></span>
								<span class="min-w-0 flex-1">You stopped it after {steps.length} step{steps.length === 1 ? "" : "s"}. {changed ? "What it changed so far stays." : "Nothing was changed."}</span>
								{#if chat.mine && !live}<Button size="sm" variant="ghost" onclick={() => void chat.send("Continue where you stopped.")}><Icon name="play" size={12} />Continue</Button>{/if}
							</div>
						{:else}
							<div data-chat-stopped><ChatMessage role="log" time={clockTime(message.createdAt)} text="Stopped" /></div>
						{/if}
					{/if}
					{#if message.error}
						{@const resumable = !!message.error.interrupted && canRetry && message.id === lastAgentId}
						{@const provider = message.agent?.provider ?? null}
						{@const accountId = message.error.accountId ?? null}
						{@const fixed = !!message.error.auth && !!signedIn?.(provider, accountId)}
						{@const vault = message.error.code === "vault_missing" ? (vaultFix?.(message.error.runnerId ?? null) ?? null) : null}
						{@const outdated = message.error.code === "runner_outdated" ? (updateHref?.(message.error.runnerId ?? null) ?? null) : null}
						<div data-chat-error={message.error.auth ? (fixed ? "auth-fixed" : "auth") : message.error.code === "vault_missing" ? "vault" : "failed"} data-chat-interrupted={message.error.interrupted ? "" : undefined}>
							<Banner tone={fixed ? "info" : "red"}>
								{fixed ? "Signed in again." : message.error.auth ? "The agent account needs signing in again." : message.error.code === "vault_missing" ? "The computer can't open this organization's secrets." : docs ? `Couldn't finish: ${message.error.message}` : "The agent stopped with an error."}
								{#if message.error.code === "vault_missing"}
									<span class="mt-[2px] block break-words text-small">{message.error.message}</span>
									{#if vault && !vault.admin}<span class="mt-[4px] block text-small" data-chat-vault-admin-only>Only an org admin can approve it. Send them the link.</span>{/if}
								{:else if outdated}<span class="mt-[2px] block break-words text-small">{message.error.message}</span>
								{:else if fixed}<span class="mt-[2px] block text-small">{canRetry && message.id === lastAgentId ? "Try again sends the message once more." : "The next message runs with it."}</span>
								{:else if !docs || message.error.auth}<span class="mt-[2px] block break-words font-mono text-small">{message.error.message}</span>{/if}
								{#if resumable}
									<span class="mt-[4px] block text-small" data-chat-resume-hint>{runnerOnline ? "Resume picks up where the agent left off." : "Resume starts when the computer is back."}</span>
								{/if}
								{#if vault || outdated}
									<span class="mt-[8px] flex flex-wrap items-center gap-[6px]" data-chat-error-fix>
										{#if vault?.admin}<span data-chat-vault-approve><Button size="sm" variant="primary" href={vault.href}>Approve vault access</Button></span>
										{:else if vault}<span data-chat-vault-copy><Button size="sm" variant="secondary" onclick={() => oncopyvault?.(vault.link)}><Icon name="copy" size={14} />Copy link for an admin</Button></span>{/if}
										{#if outdated}<span data-chat-runner-update><Button size="sm" variant="secondary" href={outdated}>Update the computer</Button></span>{/if}
										{#if canRetry && message.id === lastAgentId}<span data-chat-retry><Button size="sm" variant={vault?.admin ? "secondary" : "ghost"} loading={chat.retrying} onclick={() => void chat.retry()}>Retry</Button></span>{/if}
									</span>
								{/if}
								{#snippet action()}
									{#if vault || outdated}
										<!-- Its buttons sit under the text (below), so the text keeps the banner's width. -->
									{:else if fixed}
										{#if canRetry && message.id === lastAgentId}<span data-chat-retry><Button size="sm" variant="secondary" loading={chat.retrying} onclick={() => void chat.retry()}>Try again</Button></span>{/if}
									{:else if message.error?.auth}
										{#if onsignin}<span data-chat-sign-in><Button size="sm" variant="secondary" onclick={() => onsignin(provider, accountId)}>Sign in again</Button></span>
										{:else}<span data-chat-sign-in><Button size="sm" variant="secondary" onclick={() => void openAccount("agents")}>Sign in again</Button></span>{/if}
									{:else if resumable}
										<span data-chat-retry><Button size="sm" variant="ghost" disabled={chat.resumingTurn} loading={chat.retrying} onclick={() => void chat.retry()}>Retry</Button></span>
										<span data-chat-resume-turn><Button size="md" variant="secondary" disabled={chat.retrying} loading={chat.resumingTurn} onclick={() => void chat.resumeInterrupted()}>Resume</Button></span>
									{:else if canRetry && message.id === lastAgentId}<span data-chat-retry><Button size="sm" variant="secondary" loading={chat.retrying} onclick={() => void chat.retry()}>Retry</Button></span>{/if}
								{/snippet}
							</Banner>
						</div>
					{/if}
					{#if asking?.id === message.id}
						<div data-chat-questions={chat.answeredFor === message.id ? "answered" : "open"}>
							<QuestionsCard
								questions={message.questions}
								answers={chat.answers}
								note={chat.note}
								answered={chat.answeredFor === message.id && !chat.answering}
								busy={chat.answering}
								onanswer={(id, value) => chat.setAnswer(id, value)}
								onnote={(value) => chat.setNote(value)}
								onsubmit={onanswer}
								ondecide={() => {
									chat.decideForMe(message.questions);
									onanswer();
								}}
								picture={pictures ? (media) => pictures.picture(media) : undefined}
								attached={chat.questionFiles}
								onattachfiles={(question, files) => chat.attachToQuestion(question, files)}
								ondropref={(question, data) => {
									const refs = refsOfDrop(data);
									if (!refs.length) return;
									for (const ref of refs) chat.dropped = chat.dropped.some((item) => item.id === ref.id) ? chat.dropped : [...chat.dropped, ref as never];
									chat.noteOnQuestion(question, refs.map((ref) => ({ id: ref.id, label: ref.label })));
								}}
								onremoveattached={(question, id) => chat.removeFromQuestion(question, id)}
							/>
						</div>
					{/if}
				{/if}
				</div>
			{/each}

			{#if chat.background.length > 0}
				<!-- What the agent left running in the box, under its last reply: it picks the result up once all of it ended. -->
				<div data-chat-background={backgroundRunning > backgroundServing ? "running" : backgroundRunning > 0 ? "serving" : "ended"}>
					<BackgroundWorkList
						processes={backgroundRows}
						{now}
						title={backgroundRunning > backgroundServing ? `In background (${backgroundRunning})` : backgroundRunning > 0 ? `Serving in the box (${backgroundRunning})` : "Background work ended"}
						note={backgroundRunning > backgroundServing
							? `The agent picks up the result once these end.${backgroundServing ? " Servers keep running: it does not wait for them." : ""}`
							: backgroundRunning > 0
								? "These servers keep running until they are stopped. The agent does not wait for them."
								: "The agent picks up the result now."}
						stopping={chat.stoppingBackground}
						onstop={canStopSubagents ? (id) => void chat.stopBackground(id) : undefined}
						onopen={previews?.enabled ? (port) => void previews.openInTab(port) : undefined}
						{listening}
						checkingBase={checkBase?.checking}
						oncheckbase={checkBase?.oncheck}
					/>
				</div>
			{/if}
			{#if previews && portAsked && chat.background.length > 0}
				<!-- A port that started listening: publish it, or open it privately. Under the list, never over the chat. -->
				<PortNotice
					port={portAsked.port}
					onpublish={() => previews.openDialog(portAsked.port, "chat")}
					onopen={previews.enabled ? () => void previews.openInTab(portAsked.port) : undefined}
					ondismiss={() => previews.dismiss(portAsked.port)}
					onquiet={() => previews.stopAsking()}
				/>
			{/if}
			{#if confirmation}
				<div class="flex items-center gap-2 rounded-control bg-ok-bg px-3 py-2 text-small text-ok-text" data-port-published-note={confirmed?.port}>
					<Icon name="check" size={14} class="flex-none" /><span class="min-w-0 flex-1">Published by you: {confirmation.who}. {confirmation.before}{#if confirmation.code}<span class="font-mono">{confirmation.code}</span>{/if}{confirmation.after}</span>
				</div>
			{/if}
			{#if previews && previews.dialog && previews.dialog.from === "chat" && previews.publishing}
				<PublishPortDialog
					port={previews.dialog.port}
					command={dialogPort?.command ?? null}
					startedBy={holderOf(previews.dialog.port)}
					options={previews.publishing}
					proposals={dialogPort?.proposals ?? []}
					current={previews.publishedOf(previews.dialog.port)}
					busy={previews.publishingPort === previews.dialog.port}
					error={previews.publishError}
					runnersHref={publishHrefs?.runners ?? "/"}
					appsHref={publishHrefs?.apps}
					onpublish={(body) => void previews.publish(previews.dialog!.port, body)}
					onclose={() => previews.closeDialog()}
				/>
			{/if}

			{#if testRows.length > 0}
				<!-- Test runs of the agent's own turn while they go, and those that ended since its last reply: each keeps its result. -->
				<div data-chat-tests={testsRunning > 0 ? "running" : "ended"}>
					<BackgroundWorkList processes={testRows} {now} title={testsRunning > 0 ? `Test runs (${testsRunning} running)` : "Test runs"} checkingBase={checkBase?.checking} oncheckbase={checkBase?.oncheck} />
				</div>
			{/if}

			<!-- A cancelled turn drops `live` before this block is torn down, and its components still read their props once: hence `live?.`. -->
			{#if live}
				<div class="flex flex-col gap-[11px]" data-chat-live>
					{#if live.queuedPosition !== null}
						<div class="flex flex-wrap items-baseline gap-x-[10px] gap-y-[3px]" data-chat-waiting={live.queuedReason ?? "concurrency"}>
							{#if live.queuedReason === "load"}<Status label="Computer busy" tone="warn" />{/if}
							<ChatMessage role="log" tone="accent" text="Queued: position {live?.queuedPosition} on the computer{live?.queuedReason === 'load' && loadText ? `, ${loadText}` : ''}" />
							{#if canStartNow && !(chat.confirmingStart && live.queuedReason === "load")}
								<button type="button" class="min-h-6 cursor-pointer border-0 bg-transparent p-0 text-small text-fg-muted underline underline-offset-2 hover:text-fg disabled:cursor-default disabled:opacity-60" disabled={chat.startingNow} title="Do not wait: run this turn now, on top of what the computer is already running" data-chat-start-now onclick={() => void chat.startNow()}>{chat.startingNow ? "Starting…" : "Start now"}</button>
							{/if}
							{#if limitHref}
								<a class="inline-flex min-h-6 items-center text-small text-fg-muted underline underline-offset-2 hover:text-fg" href={limitHref} title="How many agents this computer runs at once, and when they wait for its load" data-chat-limit>Change limit</a>
							{/if}
						</div>
						{#if canStartNow && chat.confirmingStart && live.queuedReason === "load"}
							<div data-chat-start-warning>
								<Banner tone="amber">
									The computer is overloaded{loadText ? ` (${loadText})` : ""}. Starting now may slow down other workspaces. Start anyway?
									{#snippet action()}
										<Button size="sm" variant="ghost" onclick={() => (chat.confirmingStart = false)}>Keep waiting</Button>
										<span data-chat-start-confirm><Button size="sm" variant="secondary" loading={chat.startingNow} onclick={() => void chat.startNow(true)}>Start anyway</Button></span>
									{/snippet}
								</Banner>
							</div>
						{/if}
					{/if}
					{#if live.text}
						<div data-chat-streaming><AgentReply text={live?.text ?? ""} streaming {fileHref} {fileSrc} {githubPill} {referencePill} {referenceChip} version={live?.turnId} /></div>
					{/if}
					{#if live.todos.length > 0}
						<ul class="m-0 flex list-none flex-col gap-[3px] p-0 text-small" aria-label="The agent's plan">
							{#each live.todos as todo, i (i)}
								<li class="flex items-center gap-[7px] {todo.status === 'completed' ? 'text-fg-muted' : todo.status === 'in_progress' ? 'text-fg' : 'text-fg-muted'}">
									<span class="flex flex-none {todo.status === 'completed' ? 'text-ok-text' : todo.status === 'in_progress' ? 'text-accent-text' : 'text-fg-muted'}" aria-hidden="true"
										><Icon name={todo.status === "completed" ? "check" : todo.status === "in_progress" ? "chevron-right" : "dot"} size={14} /></span
									>
									<span class="min-w-0 break-words">{todo.text}</span>
								</li>
							{/each}
						</ul>
					{/if}
					{#if live.subagents.length > 0}
						<div data-chat-subagents="live">
							<SubagentList
								subagents={live.subagents.filter((s) => s.status === "running")}
								{now}
								title={subagentsTitle(live.subagents)}
								stopping={chat.stoppingSubagents}
								completed={completedAgents(live.subagents)}
								oncompleted={openCompleted}
								onopen={openSubagent}
								onstop={canStopSubagents ? (id) => void chat.stopSubagent(id) : undefined}
							/>
						</div>
					{/if}
					{#if live.activity.length > 0}
						<div data-chat-activity="live"><ChatActivity steps={live ? mainSteps(live.activity, live.subagents) : []} lines={live ? activityLines(mainSteps(live.activity, live.subagents)) : null} running open={!!expanded.live} ontoggle={() => toggle("live")} onopen={openSubagent} /></div>
					{:else if !live.text && live.queuedPosition === null && (!chat.inTerminal || chat.terminalBusy)}
						<div class="flex items-center gap-[8px] text-small text-fg-muted"><Spinner size={10} />{chat.stopping ? "Stopping…" : "Working…"}</div>
					{/if}
				</div>
			{/if}

			{@render notice?.()}
		</div>
	</div>

	</div>

	{#if unseen}
		<button
			type="button"
			onclick={jump}
			class="absolute bottom-[10px] left-1/2 inline-flex h-8 -translate-x-1/2 items-center gap-1 rounded-control border border-line-strong bg-surface px-[11px] text-small text-fg shadow-overlay transition-colors duration-100 hover:bg-surface-hover"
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

	{#if viewer.open}
		<ImageLightbox
			images={lightboxImages}
			index={viewer.index}
			comment={viewer.comment}
			note={viewer.note}
			onindex={(i) => viewer.go(i)}
			onclose={() => viewer.close()}
			onopen={() => (viewer.close(), onfileopen?.())}
			onreference={images
				? (i) => {
						const image = viewer.images[i];
						if (!image) return;
						images.reference(image.path);
						viewer.note = `${image.name} is attached to your message.`;
					}
				: undefined}
			oncommentinput={(value) => (viewer.comment = value)}
			oncomment={images
				? (i) => {
						const image = viewer.images[i];
						const text = viewer.comment.trim();
						if (!image || !text) return;
						images.comment(image.path, text);
						viewer.comment = "";
						viewer.note = `Comment on ${image.name} added to your message.`;
					}
				: undefined}
		/>
	{/if}

</div>

<style>
	/* Messages read at 16px. The agent's replies sit on the feed without a bubble; the person's own sit on the surface. */
	[data-chat-feed] :global(.chat-md),
	[data-chat-feed] :global(.chat-text) {
		font-size: var(--text-body);
		line-height: var(--text-body--line-height);
	}
	[data-chat-message="user"] :global(.rounded-panel) {
		border: 1px solid var(--line);
		background: var(--surface);
		font-size: var(--text-body);
		line-height: var(--text-body--line-height);
		/* Fades only on the way out: with motion off (base.css) the tint just appears and goes. */
		transition: background-color 400ms ease-out;
	}
	[data-chat-message="user"][data-chat-turn-tinted] :global(.rounded-panel) {
		background: var(--accent-subtle);
		transition: none;
	}
</style>
