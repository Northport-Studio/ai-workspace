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
	}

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
	}: Props = $props();

	const readOnly = $derived(round !== current);
	const open = $derived(screens.find((screen) => screen.id === screenId) ?? screens[0] ?? null);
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
			{#if past}<Icon name="history" size={14} class="flex-none text-fg-muted" />{/if}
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
			<p class={cx("m-0 min-w-0 whitespace-pre-wrap break-words text-small", past ? "text-fg-muted" : "text-fg")} data-prototype-comment-text>{comment.text}</p>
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
				<span class="text-small text-fg-muted" data-prototype-open-count={comments.length}>{comments.length ? `${comments.length} open` : "none open"}</span>
			</div>
			{#if comments.length}
				<ul class="m-0 flex min-w-0 list-none flex-col p-0" data-prototype-comments>
					{#each comments as comment (comment.id)}{@render said(comment, false)}{/each}
				</ul>
			{/if}
			{#if canEdit && !screen.capture}
				<form
					class={cx("flex min-w-0 gap-2", variant === "narrow" ? "flex-col" : "items-start")}
					data-prototype-add
					onsubmit={(event) => {
						event.preventDefault();
						oncomment();
					}}
				>
					<div class="min-w-0 flex-1">
						<TextArea value={draft} rows={variant === "narrow" ? 3 : 1} placeholder="Add a comment on this screen" oninput={(value) => ondraft(value)} onkeydown={(event) => submit(event, oncomment)} />
					</div>
					<Button variant="secondary" size="md" type="submit" disabled={!draft.trim()}>Comment</Button>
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
			<p class="m-0 text-small text-fg-muted">{round === rounds[0] ? "The first round: made from what was asked for, not from comments." : "No comment on this screen went into this round: it was copied unchanged."}</p>
		{/if}
	</section>
{/snippet}

{#snippet picture(screen: ReviewScreen, large: boolean)}
	{#if large}
		<ZoomImage src={screen.src} alt="The screen {screen.name}" fit="max-h-[62vh] object-contain object-left-top" />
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

<!-- The review of a prototype, over the board: its screens, what was said about each, and the next step. Not modal: the chat beside it stays usable. -->
<div role="dialog" aria-modal="false" aria-label="Prototype review" tabindex="-1" data-prototype-review={variant} data-prototype-review-round={round} data-nodrag="1" class={cx("flex h-full min-h-0 w-full min-w-0 flex-col bg-surface text-fg", klass)}>
	<header class={cx("flex flex-none flex-wrap items-center gap-x-2 gap-y-1 border-b border-line px-4", variant === "narrow" ? "py-2" : "min-h-[52px] py-1.5")}>
		<Icon name="layers" size={16} class="flex-none text-fg-muted" />
		<Tag>Prototype</Tag>
		<span class="min-w-0 truncate text-body font-semibold" data-prototype-review-title>{title || "Untitled prototype"}</span>
		{#if rounds.length > 1}
			<Segmented label="Round" items={rounds.map((n) => ({ value: String(n), label: `Round ${n}` }))} value={String(round)} onchange={(value) => onround(Number(value))} />
		{:else if rounds.length === 1}
			<span class="inline-flex h-6 flex-none items-center rounded-control bg-surface-active px-2 text-small font-semibold">Round {round}</span>
		{/if}
		<span class="min-w-0 flex-1"></span>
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
			<nav class="flex w-[236px] flex-none flex-col overflow-y-auto border-r border-line bg-bg-subtle p-2" aria-label="Screens" data-prototype-review-list>
				<div class="flex items-baseline gap-2 px-1.5 pb-2 pt-1">
					<span class="text-small font-semibold">{count(screens.length, "screen", "screens")}</span>
					<span class="min-w-0 flex-1 truncate text-right text-small text-fg-muted">{readOnly ? "read-only" : count(total, "comment", "comments")}</span>
				</div>
				{#each screens as screen (screen.id)}
					{@const active = screen.id === open?.id}
					<button type="button" class={cx("flex min-h-[52px] w-full min-w-0 items-center gap-2.5 rounded-control border-none px-1.5 py-1.5 text-left text-fg", active ? "bg-surface-active" : "bg-transparent hover:bg-surface-hover")} aria-current={active ? "true" : undefined} data-prototype-review-screen={screen.id} onclick={() => onscreen(screen.id)}>
						<span class="block h-10 w-16 flex-none overflow-hidden rounded-control border border-line bg-surface"><img src={screen.src} alt="" draggable="false" loading="lazy" class="size-full object-cover object-top" /></span>
						<span class={cx("min-w-0 flex-1 truncate text-small", active && "font-semibold")}>{screen.name}</span>
						{#if screen.comments > 0 && !readOnly}
							<span class="inline-flex flex-none items-center gap-1 text-small" aria-label={count(screen.comments, "open comment", "open comments")} data-prototype-review-count={screen.comments}><Icon name="comment" size={14} class="text-fg-muted" />{screen.comments}</span>
						{/if}
					</button>
				{/each}
			</nav>
			<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
			<div class="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4" role="region" aria-label="The open screen" tabindex="0" data-prototype-review-body>
				{#if open}
					<div class="max-w-[720px]">{@render picture(open, true)}</div>
					{@render heading(open)}
					{@render detail(open)}
				{:else}
					<p class="m-0 text-small text-fg-muted">This round has no screens.</p>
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
			<p class="m-0 min-w-0 flex-1 text-small text-fg-muted" data-prototype-review-summary>
				{#if working}
					Round {current + 1} is being made.
				{:else if asking}
					The agent waits for an answer before it makes round {current + 1}.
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
