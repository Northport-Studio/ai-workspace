<script lang="ts" module>
	/** One screen of the round being looked at. */
	export interface ReviewScreen {
		id: string;
		name: string;
		/** Where its picture loads from. */
		src: string;
		/** Its page, as a path in the workspace; empty for a capture. */
		page: string;
		/** Where the page opens (a new tab). Absent: not offered. */
		pageHref?: string;
		/** Comments on it that no round has used yet. */
		comments: number;
		/** The start of the newest of them, for the one-column list. */
		newest?: string;
		capture?: boolean;
		/** What the round did to it, against the round before. */
		change?: ScreenChangeKind | null;
		/** Its picture in the round before, when it was there. */
		previousSrc?: string;
	}

	/** What the round's change log says about one screen: what it changed on purpose (numbered as its outlines) and what it drew simpler. */
	export interface ReviewNotes {
		changed: { n: number; what: string; why?: string }[];
		untouched: string[];
	}

	/** What the review shows of the open screen. */
	export type ReviewView = "round" | "previous" | "today" | "side";

	/** A comment as it is read. */
	export interface ReviewComment {
		id: string;
		author: string;
		/** In words: "today 10:12". */
		when: string;
		text: string;
		/** The reader wrote it: they may edit and delete it while it is open. */
		mine?: boolean;
		/** Sent with a refine that is being made: it waits for that round and can no longer be changed. */
		sent?: boolean;
		/** Its number on the screen, and its pin when it has one (0–1 across and down). */
		n?: number;
		x?: number;
		y?: number;
	}

	/** The comments one round was made from. */
	export interface ReviewHistory {
		round: number;
		comments: ReviewComment[];
	}
</script>

<script lang="ts">
	import { cx } from "../cx.ts";
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Segmented from "../controls/Segmented.svelte";
	import Spinner from "../Spinner.svelte";
	import Tag from "../Tag.svelte";
	import TextArea from "../TextArea.svelte";
	import ZoomImage from "./ZoomImage.svelte";
	import PrototypePreview, { type PreviewArea, type PreviewFit } from "./PrototypePreview.svelte";
	import PrototypeRoundRail, { type RailRound } from "./PrototypeRoundRail.svelte";
	import { CHANGE_LABEL, CHANGE_TAG, CHANGE_TEXT, TAG, type ScreenChangeKind } from "./screen-change.ts";

	interface Props {
		title: string;
		/** Every round there is, oldest first. */
		rounds: number[];
		/** The round being looked at. An earlier one than `current` is read-only. */
		round: number;
		/** The newest round. */
		current: number;
		screens: ReviewScreen[];
		/** The open screen. */
		screenId: string | null;
		/** Its comments that no round has used yet (on the newest round only). */
		comments: ReviewComment[];
		/** Its comments that rounds were made from, newest round first. On an earlier round: the comments that round was made from. */
		history: ReviewHistory[];
		/** Comments no round has used yet, on all screens. */
		total?: number;
		/** How many "Refine" would send now. */
		refine?: number;
		/** The agent is making the next round: what it is doing right now. */
		working?: { caption?: string | null } | null;
		/** The agent asked something and waits for the answer: its questions, in words. */
		asking?: { questions: string[] } | null;
		/** `wide`: the list of screens beside the open one. `narrow`: one column (a phone). */
		variant?: "wide" | "narrow";
		canEdit?: boolean;
		busy?: "refine" | "spec" | "start" | null;
		/** The comment being written. */
		draft: string;
		/** The comment being edited, and its text so far. */
		editing?: { id: string; text: string } | null;
		onround: (round: number) => void;
		onscreen: (id: string) => void;
		ondraft: (text: string) => void;
		oncomment: () => void;
		onedit?: (id: string) => void;
		oneditdraft?: (text: string) => void;
		onsave?: () => void;
		oncanceledit?: () => void;
		ondelete?: (id: string) => void;
		/** "Files": the round's folder. */
		onfiles?: () => void;
		onrefine?: () => void;
		onspec?: () => void;
		onstart?: () => void;
		onlog?: () => void;
		/** "Answer": the prototype's chat, where the agent's question is answered. */
		onanswer?: () => void;
		onclose: () => void;
		class?: string;
		/** Every made round for the rail, and the round the open comments would make. */
		rail?: RailRound[];
		next?: { round: number; detail: string } | null;
		/** The capture of today's page, compared with and never commented on. */
		todaySrc?: string | null;
		/** What is shown of the open screen; `onview` switches it. */
		view?: ReviewView;
		onview?: (view: ReviewView) => void;
		/** What the comparison is against. */
		against?: "today" | "previous";
		onagainst?: (against: "today" | "previous") => void;
		/** The change log on the open screen, and where on it the changes are. */
		notes?: ReviewNotes;
		areas?: PreviewArea[];
		/** The pin of the comment being written; `onpick` sets it, `onunpin` lets it go. */
		pending?: { x: number; y: number } | null;
		onpick?: (x: number, y: number) => void;
		onunpin?: () => void;
		/** The whole round is open rather than one screen. */
		whole?: boolean;
		onwhole?: () => void;
		/** Open comments on the whole round, and the one being written in the refine bar. */
		roundComments?: ReviewComment[];
		roundDraft?: string;
		onrounddraft?: (text: string) => void;
		oncommentround?: () => void;
	}

	let {
		title,
		rounds,
		round,
		current,
		screens,
		screenId,
		comments,
		history,
		total = 0,
		refine = 0,
		working = null,
		asking = null,
		variant = "wide",
		canEdit = false,
		busy = null,
		draft,
		editing = null,
		onround,
		onscreen,
		ondraft,
		oncomment,
		onedit,
		oneditdraft,
		onsave,
		oncanceledit,
		ondelete,
		onfiles,
		onrefine,
		onspec,
		onstart,
		onlog,
		onanswer,
		onclose,
		class: klass = "",
		rail = [],
		next = null,
		todaySrc = null,
		view = "round",
		onview,
		against = "today",
		onagainst,
		notes = { changed: [], untouched: [] },
		areas = [],
		pending = null,
		onpick,
		onunpin,
		whole = false,
		onwhole,
		roundComments = [],
		roundDraft = "",
		onrounddraft,
		oncommentround,
	}: Props = $props();

	const readOnly = $derived(round !== current);
	const open = $derived(screens.find((screen) => screen.id === screenId) ?? screens[0] ?? null);
	const captures = $derived(screens.filter((screen) => screen.capture));
	const mocks = $derived(screens.filter((screen) => !screen.capture));
	const previous = $derived(rounds.filter((n) => n < round).at(-1) ?? null);
	const onScreens = $derived(total - roundComments.length);
	/** How the open screen's picture is fitted, and its own size. */
	let fit = $state<PreviewFit>("width");
	let size = $state<{ w: number; h: number } | null>(null);
	/** Space is held: the previous version shows in place. */
	let flashing = $state(false);
	/** The comment whose pin was pressed. */
	let focus = $state<string | null>(null);
	$effect(() => {
		void open?.id;
		size = null;
		focus = null;
	});
	const shown = $derived(flashing && previous !== null ? "previous" : view);
	const pins = $derived(comments.flatMap((c) => (c.n !== undefined && c.x !== undefined && c.y !== undefined ? [{ id: c.id, n: c.n, x: c.x, y: c.y }] : [])));
	const row = "flex min-h-[52px] w-full min-w-0 items-center gap-2.5 rounded-control border-none px-1.5 py-1.5 text-left text-fg";
	const FITS: { value: PreviewFit; label: string; icon?: "square-dashed" | "minimize" }[] = [
		{ value: "width", label: "Fit width", icon: "square-dashed" },
		{ value: "whole", label: "Whole screen", icon: "minimize" },
		{ value: "actual", label: "100%" },
	];
	const viewTab = "inline-flex h-7 items-center gap-1.5 rounded-control border-none px-2.5 text-small";

	/** T shows today's page, holding Space the previous version; not while text is being written. */
	function typing(event: KeyboardEvent): boolean {
		const el = event.target as HTMLElement | null;
		return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
	}
	function keydown(event: KeyboardEvent) {
		if (variant !== "wide" || whole || !open || open.capture || typing(event) || event.metaKey || event.ctrlKey || event.altKey) return;
		if (event.key === " " && previous !== null && open.previousSrc) {
			event.preventDefault();
			flashing = true;
		} else if ((event.key === "t" || event.key === "T") && todaySrc && onview) {
			event.preventDefault();
			onview(view === "today" ? "round" : "today");
		}
	}
	function keyup(event: KeyboardEvent) {
		if (event.key === " ") flashing = false;
	}
	const withComments = $derived(screens.filter((screen) => screen.comments > 0).length);
	const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
	const icon = "grid size-8 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg";
	const link = "inline-flex min-h-6 flex-none items-center rounded-control border-none bg-transparent p-0 text-small text-accent-text underline underline-offset-2 hover:text-fg";

	function submit(event: KeyboardEvent, run: (() => void) | undefined) {
		// The board's shortcuts are not for text being written here.
		event.stopPropagation();
		if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
			event.preventDefault();
			run?.();
		}
	}
</script>

{#snippet said(comment: ReviewComment, past: boolean)}
	<li class="flex min-w-0 flex-col gap-1 border-t border-line py-2.5 first:border-t-0" data-prototype-comment={comment.id} data-comment-state={past ? "used" : comment.sent ? "sent" : "open"}>
		<div class="flex min-h-7 min-w-0 items-center gap-2">
			{#if past}<Icon name="history" size={14} class="flex-none text-fg-muted" />{:else if comment.n !== undefined && variant === "wide"}<span class={cx("grid size-6 flex-none place-items-center rounded-full rounded-bl-none text-small font-bold", comment.x !== undefined ? "bg-info text-accent-contrast" : "bg-surface-active text-fg")} data-prototype-comment-n={comment.n}>{comment.n}</span>{/if}
			<span class="min-w-0 truncate text-small text-fg-muted">{comment.author || "Someone"}, {comment.when}{comment.sent && !past ? ", sent with the refine" : ""}</span>
			<span class="min-w-0 flex-1"></span>
			{#if !past && !comment.sent && comment.mine && canEdit && !readOnly && editing?.id !== comment.id}
				<button type="button" class={icon} aria-label="Edit this comment" title="Edit" data-prototype-comment-edit onclick={() => onedit?.(comment.id)}><Icon name="pencil" size={16} /></button>
				<button type="button" class={icon} aria-label="Delete this comment" title="Delete" data-prototype-comment-delete onclick={() => ondelete?.(comment.id)}><Icon name="trash" size={16} /></button>
			{/if}
		</div>
		{#if editing?.id === comment.id && !past}
			<div class="flex min-w-0 flex-col gap-2">
				<TextArea label="Your comment" value={editing.text} rows={3} oninput={(value) => oneditdraft?.(value)} onkeydown={(event) => submit(event, onsave)} />
				<div class="flex justify-end gap-2">
					<Button variant="secondary" size="sm" onclick={() => oncanceledit?.()}>Cancel</Button>
					<Button variant="secondary" size="sm" disabled={!editing.text.trim()} onclick={() => onsave?.()}>Save</Button>
				</div>
			</div>
		{:else}
			{#if !past && comment.x !== undefined && variant === "wide"}
				<button type="button" class="m-0 min-w-0 whitespace-pre-wrap break-words border-none bg-transparent p-0 text-left text-small text-fg" title="Show its pin" data-prototype-comment-text onclick={() => (focus = comment.id)}>{comment.text}</button>
			{:else}
				<p class={cx("m-0 min-w-0 whitespace-pre-wrap break-words text-small", past ? "text-fg-muted" : "text-fg")} data-prototype-comment-text>{comment.text}</p>
			{/if}
		{/if}
	</li>
{/snippet}

{#snippet detail(screen: ReviewScreen)}
	<section class="flex min-w-0 flex-col gap-3" aria-label="Comments on {screen.name}" data-prototype-detail={screen.id}>
		{#if readOnly}
			<p class="m-0 rounded-control border border-line bg-bg-subtle px-3 py-2 text-small text-fg-muted" data-prototype-readonly>Round {round} is an earlier round, kept to look at. Comments go on round {current}.</p>
		{:else}
			<div class="flex min-w-0 items-baseline gap-2">
				<h3 class="m-0 text-small font-semibold text-fg">Comments</h3>
				<span class="text-small text-fg-muted" data-prototype-open-count={comments.length}>{comments.length ? `${comments.length} open${variant === "wide" ? `, go into round ${current + 1}` : ""}` : "none open"}</span>
			</div>
			{#if comments.length}
				<ul class="m-0 flex min-w-0 list-none flex-col p-0" data-prototype-comments>
					{#each comments as comment (comment.id)}{@render said(comment, false)}{/each}
				</ul>
			{/if}
			{#if canEdit && !screen.capture}
				<form
					class={cx("flex min-w-0 gap-2", variant === "narrow" ? "flex-col" : "flex-col items-stretch rounded-control", variant === "wide" && pending && "border border-accent p-2")}
					data-prototype-add
					onsubmit={(event) => {
						event.preventDefault();
						oncomment();
					}}
				>
					<div class="flex min-w-0 flex-1 flex-col gap-1.5">
						{#if pending && variant === "wide"}
							<span class="flex min-w-0 items-center gap-2 text-small text-fg-muted" data-prototype-add-pin>
								<span class="grid size-5 flex-none place-items-center rounded-full border-2 border-dashed border-accent text-accent-text"><Icon name="plus" size={10} /></span>
								<span class="min-w-0 flex-1 truncate">Pinned {Math.round(pending.x * 100)}% across, {Math.round(pending.y * 100)}% down</span>
								{#if onunpin}<button type="button" class={link} onclick={() => onunpin()}>Unpin</button>{/if}
							</span>
						{/if}
						<TextArea value={draft} rows={variant === "narrow" ? 3 : pending ? 2 : 1} placeholder={pending ? "Add a comment on this spot" : "Add a comment on this screen"} oninput={(value) => ondraft(value)} onkeydown={(event) => submit(event, oncomment)} />
					</div>
					<span class={cx(variant === "wide" && "flex justify-end")}><Button variant="secondary" size="md" type="submit" disabled={!draft.trim()}>Comment</Button></span>
				</form>
			{:else if screen.capture}
				<p class="m-0 text-small text-fg-muted">This is the page as it is today. Comment on the screens that change it.</p>
			{/if}
		{/if}
		{#each history as entry (entry.round)}
			<details class="group min-w-0 border-t border-line pt-2" open={readOnly} data-prototype-used={entry.round}>
				<summary class="flex min-h-8 cursor-pointer list-none items-center gap-2 text-small text-fg [&::-webkit-details-marker]:hidden">
					<Icon name="chevron-right" size={14} class="flex-none text-fg-muted transition-transform duration-150 group-open:rotate-90" />
					<span class="font-semibold">{readOnly ? `Made from ${count(entry.comments.length, "comment", "comments")}` : `Used for round ${entry.round}`}</span>
					{#if !readOnly}<span class="text-fg-muted">{entry.comments.length}, no longer open</span>{/if}
				</summary>
				<ul class="m-0 flex min-w-0 list-none flex-col p-0 pl-1">
					{#each entry.comments as comment (comment.id)}{@render said(comment, true)}{/each}
				</ul>
			</details>
		{/each}
		{#if readOnly && history.length === 0}
			<p class="m-0 text-small text-fg-muted">{round === rounds[0] ? "The first round: made from what was asked for, not from comments." : "No comment on this screen went into this round: it was copied, changed only where a comment on another screen applied to it too."}</p>
		{/if}
	</section>
{/snippet}

{#snippet picture(screen: ReviewScreen, large: boolean)}
	{#if large}
		<ZoomImage src={screen.src} alt="The screen {screen.name}" />
	{:else}
		<span class="block aspect-[16/10] w-full overflow-hidden rounded-control border border-line bg-bg-subtle">
			<img src={screen.src} alt="The screen {screen.name}" draggable="false" class="block size-full object-cover object-top" />
		</span>
	{/if}
{/snippet}

{#snippet heading(screen: ReviewScreen)}
	<div class="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
		<h2 class="m-0 min-w-0 break-words text-body font-semibold text-fg" data-prototype-screen-title>{screen.name}</h2>
		{#if screen.page}<span class="min-w-0 flex-1 truncate font-mono text-small text-fg-muted" title={screen.page} data-prototype-page>{screen.page}</span>{:else}<span class="min-w-0 flex-1 text-small text-fg-muted">A capture of the page as it is today</span>{/if}
		{#if screen.page && screen.pageHref}<a class="flex-none text-small text-accent-text underline underline-offset-2 hover:text-fg" href={screen.pageHref} target="_blank" rel="noopener noreferrer" data-prototype-page-open>Open the page</a>{/if}
	</div>
{/snippet}

{#snippet viewButton(value: ReviewView, iconName: "image" | "history" | "lock" | "panel-left", label: string)}
	{@const active = shown === value}
	<button type="button" class={cx(viewTab, active ? "bg-surface font-semibold text-fg shadow-sm" : "bg-transparent text-fg-muted hover:text-fg")} aria-pressed={active} data-prototype-view={value} onclick={() => onview?.(value)}><Icon name={iconName} size={14} />{label}</button>
{/snippet}

{#snippet bodyHead(screen: ReviewScreen)}
	<div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
		<h2 class="m-0 min-w-0 break-words text-body font-semibold text-fg" data-prototype-screen-title>{screen.name}</h2>
		{#if screen.change}<span class={cx(TAG, CHANGE_TAG[screen.change])}>{screen.change === "unchanged" ? `As in round ${previous ?? round}` : `${CHANGE_LABEL[screen.change]} in round ${round}`}</span>{/if}
		{#if screen.page}<span class="min-w-0 flex-1 truncate font-mono text-small text-fg-muted" title={screen.page} data-prototype-page>{screen.page}</span>{:else}<span class="min-w-0 flex-1 text-small text-fg-muted">A capture of the page as it is today</span>{/if}
		{#if screen.page && screen.pageHref}<a class="flex-none text-small text-accent-text underline underline-offset-2 hover:text-fg" href={screen.pageHref} target="_blank" rel="noopener noreferrer" data-prototype-page-open>Open the page</a>{/if}
	</div>
{/snippet}

{#snippet toolbar(pinning: boolean)}
	<div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
		<span class="inline-flex flex-none items-center gap-0.5 rounded-control bg-surface-active p-0.5" role="group" aria-label="Fit" data-prototype-fit>
			{#each FITS as entry (entry.value)}
				<button type="button" class={cx(viewTab, fit === entry.value ? "bg-surface font-semibold text-fg shadow-sm" : "bg-transparent text-fg-muted hover:text-fg")} aria-pressed={fit === entry.value} onclick={() => (fit = entry.value)}>{#if entry.icon}<Icon name={entry.icon} size={14} />{/if}{entry.label}</button>
			{/each}
		</span>
		{#if size}<span class="whitespace-nowrap text-small text-fg-muted" data-prototype-size>{size.w} × {size.h} · {size.w <= 600 ? "phone" : "desktop"}</span>{/if}
		<span class="flex-1"></span>
		<span class="whitespace-nowrap text-small text-fg-muted">{#if pinning}Click to pin · {/if}{#if todaySrc}<kbd class="rounded-control border border-line px-1">T</kbd> today{/if}{#if previous !== null && open?.previousSrc}{todaySrc ? " · " : ""}hold <kbd class="rounded-control border border-line px-1">Space</kbd> round {previous}{/if}</span>
	</div>
{/snippet}

{#snippet screenNotes(screen: ReviewScreen)}
	{#if notes.changed.length || notes.untouched.length || screen.change === "new"}
		<section class="flex flex-col gap-2 border-b border-line px-4 py-3" data-prototype-notes>
			<h3 class="m-0 text-small font-semibold">What round {round} changed here</h3>
			<ul class="m-0 flex list-none flex-col gap-1.5 p-0 text-small">
				{#each notes.changed as note (note.n)}
					<li class="flex gap-2"><Icon name={screen.change === "new" ? "plus" : "pencil"} size={14} class="mt-0.5 flex-none text-warn-text" /><span>{note.what}</span></li>
				{/each}
				{#if !notes.changed.length && screen.change === "new"}<li class="flex gap-2"><Icon name="plus" size={14} class="mt-0.5 flex-none text-info-text" /><span>A new screen in this round</span></li>{/if}
				{#each notes.untouched as note, i (i)}
					<li class="flex gap-2 text-fg-muted"><Icon name="lock" size={14} class="mt-0.5 flex-none" /><span>{note}</span></li>
				{/each}
			</ul>
			{#if onview && (todaySrc || previous !== null)}<button type="button" class={cx(link, "self-start")} onclick={() => onview("side")}>{todaySrc ? "Compare with today" : `Compare with round ${previous}`}</button>{/if}
		</section>
	{/if}
{/snippet}

{#snippet fullLog()}
	<section class="flex flex-col gap-2 border-b border-line px-4 py-3" data-prototype-log-changed>
		<h3 class="m-0 text-small font-semibold">Changed on purpose</h3>
		{#if notes.changed.length}
			<ul class="m-0 flex list-none flex-col gap-2.5 p-0 text-small">
				{#each notes.changed as note (note.n)}
					<li class="flex gap-2">
						<span class="grid size-5 flex-none place-items-center rounded-control bg-warn text-small font-bold text-fg">{note.n}</span>
						<span class="flex min-w-0 flex-col gap-0.5"><span>{note.what}</span>{#if note.why}<span class="text-fg-muted">Why: {note.why}</span>{/if}</span>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="m-0 text-small text-fg-muted">The change log names no change on this screen.</p>
		{/if}
	</section>
	<section class="flex flex-col gap-2 px-4 py-3" data-prototype-log-untouched>
		<h3 class="m-0 text-small font-semibold">Drawn simpler, unchanged in the app</h3>
		{#if notes.untouched.length}
			<ul class="m-0 flex list-none flex-col gap-1.5 p-0 text-small text-fg-muted">
				{#each notes.untouched as note, i (i)}<li class="flex gap-2"><Icon name="lock" size={14} class="mt-0.5 flex-none" /><span>{note}</span></li>{/each}
			</ul>
		{/if}
		<p class="m-0 text-small text-fg-muted">Whoever builds this keeps these, and anything else the log does not name, as they are.</p>
	</section>
{/snippet}

{#snippet compare(screen: ReviewScreen)}
	{@const base = against === "previous" && screen.previousSrc ? "previous" : "today"}
	<div class="flex min-w-0 flex-wrap items-center gap-3">
		{#if todaySrc && screen.previousSrc && onagainst}
			<span class="inline-flex flex-none items-center gap-0.5 rounded-control bg-surface-active p-0.5" role="group" aria-label="Compare against" data-prototype-against>
				<button type="button" class={cx(viewTab, base === "today" ? "bg-surface font-semibold text-fg shadow-sm" : "bg-transparent text-fg-muted hover:text-fg")} aria-pressed={base === "today"} onclick={() => onagainst("today")}>Against today</button>
				<button type="button" class={cx(viewTab, base === "previous" ? "bg-surface font-semibold text-fg shadow-sm" : "bg-transparent text-fg-muted hover:text-fg")} aria-pressed={base === "previous"} onclick={() => onagainst("previous")}>Against round {previous}</button>
			</span>
		{/if}
	</div>
	<div class="grid min-h-0 min-w-0 flex-1 grid-cols-2 gap-4" data-prototype-compare={base}>
		<div class="flex min-h-0 min-w-0 flex-col gap-2">
			<span class="flex items-center gap-1.5 text-small font-semibold">{#if base === "today"}<Icon name="lock" size={14} />Today, in the app{:else}<Icon name="history" size={14} />Round {previous}{/if}</span>
			{#if base === "today" && todaySrc}
				<PrototypePreview src={todaySrc} alt="The page as it is today" fit="whole" strip={false} />
			{:else if screen.previousSrc}
				<PrototypePreview src={screen.previousSrc} alt="{screen.name} in round {previous}" fit="whole" strip={false} />
			{:else}
				<p class="m-0 text-small text-fg-muted">{screen.name} is new in round {round}.</p>
			{/if}
		</div>
		<div class="flex min-h-0 min-w-0 flex-col gap-2">
			<span class="flex items-center gap-1.5 text-small font-semibold"><Icon name="image" size={14} />Round {round}</span>
			<PrototypePreview src={screen.src} alt="The screen {screen.name}" fit="whole" strip={false} {areas} />
		</div>
	</div>
	<p class="m-0 text-small text-fg-muted">{areas.length ? `Dashed outlines mark what round ${round} changed. Everything outside them is the app as it is.` : `Round ${round} does not say where on this screen it changed; its change log is beside the comparison.`}</p>
{/snippet}

{#snippet wholeRound()}
	<div class="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-4" data-prototype-whole>
		<div class="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
			<h2 class="m-0 text-body font-semibold">The whole round</h2>
			<span class="text-small text-fg-muted">Comments that are about every screen, or none in particular. Refine sends them with the screen comments.</span>
		</div>
		<ul class="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-3 p-0">
			{#each mocks as screen (screen.id)}
				<li><button type="button" class="block aspect-[16/10] w-full overflow-hidden rounded-control border border-line bg-bg-subtle p-0" title={screen.name} onclick={() => onscreen(screen.id)}><img src={screen.src} alt={screen.name} draggable="false" loading="lazy" class="size-full object-cover object-top" /></button></li>
			{/each}
		</ul>
		<section class="flex max-w-[760px] flex-col gap-3 rounded-panel border border-line p-4" aria-label="Comments on the whole round" data-prototype-detail="round">
			{#if roundComments.length}
				<ul class="m-0 flex min-w-0 list-none flex-col p-0" data-prototype-round-comments>
					{#each roundComments as comment (comment.id)}{@render said(comment, false)}{/each}
				</ul>
			{:else}
				<p class="m-0 text-small text-fg-muted">No comment on the whole round yet.</p>
			{/if}
			{#if canEdit && oncommentround}
				<form
					class="flex min-w-0 flex-col gap-2"
					data-prototype-round-add
					onsubmit={(event) => {
						event.preventDefault();
						oncommentround();
					}}
				>
					<TextArea value={roundDraft} rows={3} placeholder="Add a comment on the whole round" oninput={(value) => onrounddraft?.(value)} onkeydown={(event) => submit(event, oncommentround)} />
					<span class="flex justify-end"><Button variant="secondary" size="md" type="submit" disabled={!roundDraft.trim()}>Comment</Button></span>
				</form>
			{/if}
			{#each history as entry (entry.round)}
				<details class="group min-w-0 border-t border-line pt-2" data-prototype-used={entry.round}>
					<summary class="flex min-h-8 cursor-pointer list-none items-center gap-2 text-small text-fg [&::-webkit-details-marker]:hidden">
						<Icon name="chevron-right" size={14} class="flex-none text-fg-muted transition-transform duration-150 group-open:rotate-90" />
						<span class="font-semibold">Used for round {entry.round}</span><span class="text-fg-muted">{entry.comments.length}, no longer open</span>
					</summary>
					<ul class="m-0 flex min-w-0 list-none flex-col p-0 pl-1">{#each entry.comments as comment (comment.id)}{@render said(comment, true)}{/each}</ul>
				</details>
			{/each}
		</section>
		<section class="flex max-w-[760px] flex-col gap-1.5 rounded-panel border border-line p-4 text-small" data-prototype-round-sends>
			<h3 class="m-0 text-small font-semibold">What Refine sends for round {current + 1}</h3>
			<span class="flex items-center gap-2"><Icon name="layers" size={14} class="text-fg-muted" />{count(roundComments.length, "comment", "comments")} on the whole round</span>
			{#if withComments}<span class="flex items-center gap-2"><Icon name="comment" size={14} class="text-fg-muted" />{mocks.filter((screen) => screen.comments > 0).map((screen) => `${screen.comments} on ${screen.name}`).join(", ")}</span>{/if}
			<span class="flex items-center gap-2"><Icon name="lock" size={14} class="text-fg-muted" />{count(mocks.filter((screen) => screen.comments === 0).length, "screen", "screens")} without a comment stay as they are</span>
		</section>
	</div>
{/snippet}

<svelte:window onkeydown={keydown} onkeyup={keyup} onblur={() => (flashing = false)} />

<!-- The review of a prototype, over the board: its screens, what was said about each, and the next step. Not modal: the chat beside it stays usable. -->
<div role="dialog" aria-modal="false" aria-label="Prototype review" tabindex="-1" data-prototype-review={variant} data-prototype-review-round={round} data-nodrag="1" class={cx("flex h-full min-h-0 w-full min-w-0 flex-col bg-surface text-fg", klass)}>
	<header class={cx("flex flex-none flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-4", variant === "narrow" ? "py-2" : "min-h-[52px] py-1.5")}>
		<Icon name="layers" size={16} class="flex-none text-fg-muted" />
		<Tag>Prototype</Tag>
		<span class="min-w-0 truncate text-body font-semibold" data-prototype-review-title>{title || "Untitled prototype"}</span>
		{#if variant === "wide" && rail.length}
			<span class="h-6 w-px flex-none bg-line"></span>
			<PrototypeRoundRail rounds={rail} {round} next={readOnly ? null : next} {onround} size="sm" />
		{:else if rounds.length > 1}
			<Segmented label="Round" items={rounds.map((n) => ({ value: String(n), label: `Round ${n}` }))} value={String(round)} onchange={(value) => onround(Number(value))} />
		{:else if rounds.length === 1}
			<span class="inline-flex h-6 flex-none items-center rounded-control bg-surface-active px-2 text-small font-semibold">Round {round}</span>
		{/if}
		<span class="min-w-0 flex-1"></span>
		{#if variant === "wide" && onview && open && !whole && !open.capture}
			<span class="inline-flex flex-none items-center gap-0.5 rounded-control bg-surface-active p-0.5" role="group" aria-label="What to show" data-prototype-views>
				{@render viewButton("round", "image", `Round ${round}`)}
				{#if previous !== null}{@render viewButton("previous", "history", `Round ${previous}`)}{/if}
				{#if todaySrc}{@render viewButton("today", "lock", "Today")}{/if}
				{#if todaySrc || previous !== null}{@render viewButton("side", "panel-left", "Side by side")}{/if}
			</span>
		{/if}
		{#if onfiles}<Button variant="secondary" size="sm" onclick={() => onfiles()}><Icon name="folder" size={16} />Files</Button>{/if}
		<button type="button" class={cx(icon, variant === "narrow" && "size-11")} aria-label="Close the review" title="Close (Esc)" data-prototype-review-close onclick={() => onclose()}><Icon name="close" size={16} /></button>
	</header>

	{#if working}
		<div class="flex min-w-0 flex-none items-center gap-2 border-b border-line bg-bg-subtle px-4 py-2" role="status" data-prototype-review-working>
			<Spinner size={12} />
			<span class="min-w-0 flex-1 truncate text-small text-fg"><span class="font-semibold">Making round {current + 1}.</span> {working.caption || "This round stays until the new one is in. A comment you add now is kept for the round after."}</span>
			{#if onlog}<button type="button" class={link} data-prototype-log onclick={() => onlog()}>Open its log</button>{/if}
		</div>
	{/if}

	{#if asking && !working}
		<div class="flex min-w-0 flex-none flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-bg-subtle px-4 py-2" role="status" data-prototype-review-asking>
			<span class="min-w-0 flex-1 basis-[240px] break-words text-small text-fg"><span class="font-semibold">The agent has a question before round {current + 1}.</span> {asking.questions[0] ?? "It waits for your answer in its chat."}{asking.questions.length > 1 ? ` And ${count(asking.questions.length - 1, "more question", "more questions")}.` : ""}</span>
			{#if onanswer && canEdit}<Button variant="primary" size="sm" onclick={() => onanswer()}>Answer</Button>{/if}
		</div>
	{/if}

		{#if variant === "wide"}
			<div class="flex min-h-0 min-w-0 flex-1">
				<nav class="flex w-[248px] flex-none flex-col overflow-y-auto border-r border-line bg-bg-subtle p-2" aria-label="Screens" data-prototype-review-list>
					{#if onwhole && !readOnly}
						<button type="button" class={cx(row, "min-h-[44px]", whole ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover")} aria-current={whole ? "true" : undefined} data-prototype-review-whole onclick={() => onwhole()}>
							<span class="grid h-10 w-16 flex-none place-items-center rounded-control border border-dashed border-line-strong text-fg-muted"><Icon name="layers" size={18} /></span>
							<span class="flex min-w-0 flex-1 flex-col"><span class={cx("truncate text-small", whole && "font-semibold")}>The whole round</span><span class="truncate text-small text-fg-muted">Not one screen</span></span>
							{#if roundComments.length}<span class="inline-flex flex-none items-center gap-1 text-small" data-prototype-review-whole-count={roundComments.length}><Icon name="comment" size={14} class="text-fg-muted" />{roundComments.length}</span>{/if}
						</button>
					{/if}
					{#if captures.length}
						<div class="px-1.5 pb-1 pt-3 text-small font-semibold text-fg-muted">Reference</div>
						{#each captures as screen (screen.id)}
							{@const active = !whole && screen.id === open?.id}
							<button type="button" class={cx(row, active ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover")} aria-current={active ? "true" : undefined} data-prototype-review-screen={screen.id} onclick={() => onscreen(screen.id)}>
								<span class="block h-10 w-16 flex-none overflow-hidden rounded-control border border-line bg-surface"><img src={screen.src} alt="" draggable="false" loading="lazy" class="size-full object-cover object-top grayscale-[60%]" /></span>
								<span class="flex min-w-0 flex-1 flex-col"><span class={cx("truncate text-small", active && "font-semibold")}>{screen.name}</span><span class="truncate text-small text-fg-muted">Compared, not reviewed</span></span>
								<Icon name="lock" size={14} class="flex-none text-fg-muted" />
							</button>
						{/each}
					{/if}
					<div class="flex items-baseline gap-2 px-1.5 pb-1 pt-3">
						<span class="text-small font-semibold text-fg-muted">Screens in round {round}</span>
						<span class="min-w-0 flex-1 truncate text-right text-small text-fg-muted">{readOnly ? "read-only" : count(onScreens, "comment", "comments")}</span>
					</div>
					{#each mocks as screen (screen.id)}
						{@const active = !whole && screen.id === open?.id}
						<button type="button" class={cx(row, active ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover")} aria-current={active ? "true" : undefined} data-prototype-review-screen={screen.id} onclick={() => onscreen(screen.id)}>
							<span class="block h-10 w-16 flex-none overflow-hidden rounded-control border border-line bg-surface"><img src={screen.src} alt="" draggable="false" loading="lazy" class="size-full object-cover object-top" /></span>
							<span class="flex min-w-0 flex-1 flex-col">
								<span class={cx("truncate text-small", active && "font-semibold")}>{screen.name}</span>
								{#if screen.change}<span class={cx("truncate text-small", CHANGE_TEXT[screen.change])}>{CHANGE_LABEL[screen.change]}</span>{/if}
							</span>
							{#if screen.comments > 0 && !readOnly}
								<span class="inline-flex flex-none items-center gap-1 text-small" aria-label={count(screen.comments, "open comment", "open comments")} data-prototype-review-count={screen.comments}><Icon name="comment" size={14} class="text-fg-muted" />{screen.comments}</span>
							{/if}
						</button>
					{/each}
				</nav>
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div class="flex min-h-0 min-w-0 flex-1" role="region" aria-label="The open screen" tabindex="0" data-prototype-review-body>
					{#if whole}
						{@render wholeRound()}
					{:else if open}
						<div class="flex min-h-0 min-w-0 flex-1 flex-col gap-3 bg-bg-subtle px-6 py-4">
							{@render bodyHead(open)}
							{#if open.capture}
								{@render toolbar(false)}
								<PrototypePreview src={open.src} alt="The page as it is today" {fit} onsize={(value) => (size = value)} />
								<p class="m-0 text-small text-fg-muted">This is the page as it is today. Comment on the screens that change it.</p>
							{:else if shown === "side"}
								{@render compare(open)}
							{:else if shown === "today" && todaySrc}
								{@render toolbar(false)}
								<PrototypePreview src={todaySrc} alt="The page as it is today" {fit} onsize={(value) => (size = value)} />
							{:else if shown === "previous"}
								{@render toolbar(false)}
								{#if open.previousSrc}
									<PrototypePreview src={open.previousSrc} alt="{open.name} in round {previous}" {fit} onsize={(value) => (size = value)} />
								{:else}
									<p class="m-0 text-small text-fg-muted" data-prototype-no-previous>{open.name} is new in round {round}: round {previous} did not have it.</p>
								{/if}
							{:else}
								{@render toolbar(canEdit && !readOnly && !!onpick)}
								<PrototypePreview src={open.src} alt="The screen {open.name}" {fit} {pins} {pending} {focus} onpick={canEdit && !readOnly ? onpick : undefined} onpin={(id) => (focus = id)} onsize={(value) => (size = value)} />
							{/if}
						</div>
						<aside class="flex w-[340px] flex-none flex-col overflow-y-auto border-l border-line" aria-label="About {open.name}">
							{#if open.capture}
								<section class="flex flex-col gap-2 px-4 py-3" data-prototype-detail={open.id}>
									<h3 class="m-0 text-small font-semibold">The page today</h3>
									<p class="m-0 text-small text-fg-muted">The reference every screen is compared with. It has no comments and is not reworked.</p>
								</section>
							{:else if shown === "side"}
								{@render fullLog()}
							{:else}
								{@render screenNotes(open)}
								<div class="px-4 py-3">{@render detail(open)}</div>
							{/if}
						</aside>
					{:else}
						<p class="m-0 px-5 py-4 text-small text-fg-muted">This round has no screens.</p>
					{/if}
				</div>
			</div>
	{:else}
		<!-- One column: every screen in turn; the open one shows its comments and the field. -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto px-4" role="region" aria-label="Screens" tabindex="0" data-prototype-review-body>
			{#each screens as screen (screen.id)}
				{@const active = screen.id === open?.id}
				<article class="flex min-w-0 flex-col gap-2.5 border-b border-line py-4 last:border-b-0" data-prototype-review-screen={screen.id}>
					{@render picture(screen, active)}
					<div class="flex min-w-0 items-center gap-2">
						<h2 class="m-0 min-w-0 flex-1 break-words text-body font-semibold">{screen.name}</h2>
						{#if screen.comments > 0 && !readOnly}<span class="inline-flex flex-none items-center gap-1 text-small" data-prototype-review-count={screen.comments}><Icon name="comment" size={16} class="text-fg-muted" />{screen.comments}</span>{/if}
					</div>
					{#if active}
						{#if screen.page}
							<div class="flex min-w-0 items-baseline gap-3">
								<span class="min-w-0 flex-1 truncate font-mono text-small text-fg-muted" data-prototype-page>{screen.page}</span>
								{#if screen.pageHref}<a class="flex-none text-small text-accent-text underline underline-offset-2" href={screen.pageHref} target="_blank" rel="noopener noreferrer" data-prototype-page-open>Open the page</a>{/if}
							</div>
						{/if}
						{@render detail(screen)}
					{:else}
						{#if screen.newest && !readOnly}<p class="m-0 line-clamp-3 min-w-0 break-words text-small text-fg">{screen.newest}</p>{/if}
						<Button variant="secondary" size="lg" full onclick={() => onscreen(screen.id)}><Icon name="comment" size={16} />{readOnly || screen.capture || !canEdit ? "Show this screen" : "Add a comment"}</Button>
					{/if}
				</article>
			{/each}
		</div>
	{/if}

	<footer class={cx("flex flex-none gap-x-4 gap-y-2 border-t border-line bg-bg-subtle px-4 py-3", variant === "narrow" ? "flex-col" : "flex-wrap items-center")} data-prototype-review-footer>
		{#if readOnly}
			<p class="m-0 min-w-0 flex-1 text-small text-fg-muted">You are looking at round {round}. The next step is on round {current}.</p>
			<Button variant="secondary" size={variant === "narrow" ? "lg" : "md"} onclick={() => onround(current)}>Back to round {current}</Button>
		{:else}
			{#if variant === "wide" && canEdit && oncommentround}
				<form
					class="flex h-9 min-w-[240px] flex-1 items-center gap-2 rounded-control border border-line-strong bg-surface px-3 text-fg focus-within:border-focus"
					data-prototype-round-field
					onsubmit={(event) => {
						event.preventDefault();
						oncommentround();
					}}
				>
					<Icon name="layers" size={16} class="flex-none text-fg-muted" />
					<input class="h-full min-w-0 flex-1 border-none bg-transparent text-body text-fg outline-none placeholder:text-fg-muted" aria-label="Comment on the whole round" placeholder="Comment on the whole round, not one screen…" value={roundDraft} oninput={(event) => onrounddraft?.(event.currentTarget.value)} onkeydown={(event) => submit(event, oncommentround)} />
					<kbd class="flex-none rounded-control border border-line px-1.5 text-small text-fg-muted">⌘↵</kbd>
				</form>
			{/if}
			<p class={cx("m-0 min-w-0 text-small text-fg-muted", variant === "wide" && canEdit && oncommentround ? "flex-none" : "flex-1")} data-prototype-review-summary>
				{#if working}
					Round {current + 1} is being made.
				{:else if asking}
					The agent waits for an answer before it makes round {current + 1}.
				{:else if refine > 0 && variant === "wide" && oncommentround}
					<span class="font-semibold text-fg">{onScreens} on screens, {roundComments.length} on the round</span>
				{:else if refine > 0}
					{count(refine, "comment", "comments")} on {count(withComments, "screen", "screens")}. Refining makes round {current + 1} from them; a screen without a comment stays as it is.
				{:else}
					No open comments. Comment on a screen to refine it{onspec ? ", or make a spec from this round" : ""}.
				{/if}
			</p>
			{#if canEdit && !working}
				<span class={cx("flex flex-none gap-2", variant === "narrow" ? "flex-col" : "flex-wrap items-center justify-end")} data-prototype-actions>
					{#if refine > 0 && onrefine}
						{#if onspec}<Button variant="secondary" size={variant === "narrow" ? "lg" : "md"} loading={busy === "spec"} disabled={!!busy} onclick={() => onspec()}>Create spec</Button>{/if}
						{#if onstart}<Button variant="secondary" size={variant === "narrow" ? "lg" : "md"} loading={busy === "start"} disabled={!!busy} onclick={() => onstart()}>Start work</Button>{/if}
						<Button variant="primary" size="lg" loading={busy === "refine"} disabled={!!busy} onclick={() => onrefine()}><Icon name="refresh" size={16} />Refine with {count(refine, "comment", "comments")}</Button>
					{:else}
						{#if onstart}<Button variant="secondary" size={variant === "narrow" ? "lg" : "md"} loading={busy === "start"} disabled={!!busy} onclick={() => onstart()}>Start work</Button>{/if}
						{#if onspec}<Button variant="primary" size="lg" loading={busy === "spec"} disabled={!!busy} onclick={() => onspec()}>Create spec</Button>{/if}
					{/if}
				</span>
			{/if}
		{/if}
	</footer>
</div>
