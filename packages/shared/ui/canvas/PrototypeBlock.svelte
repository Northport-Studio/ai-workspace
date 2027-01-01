<script lang="ts" module>
	/** One screen of a prototype as the gallery draws it. */
	export interface PrototypeTile {
		id: string;
		name: string;
		/** Where its picture loads from. */
		src: string;
		/** Comments on it that no round has used yet. */
		comments: number;
		/** The start of the newest of them. */
		newest?: string;
		/** The capture of the page as it is today, not a mock: drawn as the locked reference, not as a screen. */
		capture?: boolean;
		/** What the round did to it, against the round before. */
		change?: ScreenChangeKind | null;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import { plural } from "../../src/format.ts";
	import Skeleton from "../controls/Skeleton.svelte";
	import Spinner from "../Spinner.svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import { cx } from "../cx.ts";
	import PrototypeRoundRail, { type RailRound } from "./PrototypeRoundRail.svelte";
	import { CHANGE_LABEL, CHANGE_TAG, TAG, type ScreenChangeKind } from "./screen-change.ts";

	interface Props {
		title: string;
		/** The round shown; 0 before the first one is in. */
		round: number;
		screens: PrototypeTile[];
		/** The folder of the round shown: `prototypes/bulk-select/round-2`. */
		folder?: string;
		/** How many of the screens have a page (a capture has none). */
		pages?: number;
		/** Comments no round has used yet, on all screens. */
		comments?: number;
		/** How many of them "Refine" would send now. With any, Refine is the primary button; with none, Create spec is. */
		refine?: number;
		/** The block's agent is at work: what it is doing right now. The round shown stays until the new one is in. */
		working?: { caption?: string | null } | null;
		/** The agent asked something and waits for the answer: its questions, in words. */
		asking?: { questions: string[] } | null;
		/** What was asked for, said while the first round is being made. */
		request?: string;
		/** The block's document is still being read. */
		loading?: boolean;
		/** Why the last round did not arrive ("The agent stopped with an error."). */
		error?: string | null;
		/** Every made round, oldest first, for the rail. */
		rounds?: RailRound[];
		/** The round's change log: what it changed on purpose, one line each. */
		changed?: string[];
		/** Of `comments`, the ones on the whole round rather than one screen. */
		roundComments?: number;
		/** Screens picked as chat context. */
		selected?: ReadonlySet<string>;
		/** The person may comment, refine and make a spec or a project. Without it the footer only says the state. */
		canEdit?: boolean;
		/** Which of the footer's actions is under way. */
		busy?: "refine" | "spec" | "start" | null;
		/** Opens the review, on a screen when one is named. */
		onopen?: (screenId?: string) => void;
		/** A screen was pressed: it is picked as context, or let go. */
		onselect?: (screenId: string) => void;
		onrefine?: () => void;
		onspec?: () => void;
		onstart?: () => void;
		/** "Open its log": the block's own chat. */
		onlog?: () => void;
		/** "Answer": the block's chat, where the agent's question is answered. */
		onanswer?: () => void;
		/** Stops the agent's turn. */
		onstop?: () => void;
		/** The folder was pressed: it opens in Files. */
		onfolder?: () => void;
		/** "Ask again", when the first round never arrived. */
		onretry?: () => void;
		/** A round on the rail was pressed: the review opens on it. */
		onround?: (round: number) => void;
		/** "What changed": the review opens on the comparison and the change log. */
		onchanges?: () => void;
		/** "Comment on the whole round": the review opens on the whole round. */
		oncommentround?: () => void;
	}

	let { title, round, screens, folder = "", pages, comments = 0, refine = 0, working = null, asking = null, request = "", loading = false, error = null, rounds = [], changed = [], roundComments = 0, selected, canEdit = false, busy = null, onopen, onselect, onrefine, onspec, onstart, onlog, onanswer, onstop, onfolder, onretry, onround, onchanges, oncommentround }: Props = $props();

	const phase = $derived(loading ? "loading" : working ? "working" : asking ? "asking" : error ? "error" : screens.length === 0 ? "empty" : "ready");
	const has = $derived(!loading && screens.length > 0);
	const pageCount = $derived(pages ?? screens.filter((screen) => !screen.capture).length);
	const link = "inline-flex min-h-6 flex-none items-center rounded-(--r-2) border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text underline underline-offset-2 hover:text-fg";
	/** Pictures that did not load (the file is gone, or still being written). */
	let broken = $state<Record<string, boolean>>({});
	/** The capture of today's page: a reference beside the screens, not one of them. */
	const reference = $derived(screens.find((screen) => screen.capture) ?? null);
	const mocks = $derived(screens.filter((screen) => !screen.capture));
	const tally = $derived.by(() => {
		const parts = [plural(mocks.length, "screen", "screens")];
		const of = (kind: ScreenChangeKind) => mocks.filter((screen) => screen.change === kind).length;
		if (of("changed")) parts.push(`${of("changed")} changed`);
		if (of("new") && round > 1) parts.push(`${of("new")} new`);
		if (of("unchanged")) parts.push(`${of("unchanged")} as in round ${round - 1}`);
		return parts.join(" · ");
	});
	const commented = $derived(mocks.filter((screen) => screen.comments > 0).length);
	const onScreens = $derived(comments - roundComments);
	/** The footer's count: "4 comments on 3 screens, 1 on the whole round." */
	const said = $derived.by(() => {
		if (!comments) return "No open comments";
		const parts = onScreens > 0 ? [`${plural(onScreens, "comment", "comments")} on ${plural(commented, "screen", "screens")}`] : [];
		if (roundComments) parts.push(onScreens > 0 ? `${roundComments} on the whole round` : `${plural(roundComments, "comment", "comments")} on the whole round`);
		return `${parts.join(", ")}.`;
	});
	const next = $derived(has && comments > 0 && !working ? { round: round + 1, detail: `${plural(comments, "comment", "comments")} waiting` } : working && has ? { round: round + 1, detail: "being made" } : null);
</script>

<!-- A gallery of mocked screens. Its own actions are in its footer: one primary button, never a floating bar. -->
<div class="flex h-full min-w-0 flex-col overflow-hidden rounded-(--r-3) border border-line bg-(--panel) text-fg" data-prototype-block data-prototype-state={phase} data-prototype-round={round}>
	<div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-y-auto px-[14px] pb-3 pt-3">
		<div class="flex min-w-0 flex-none flex-wrap items-center gap-2">
			<Icon name="layers" size={16} class="flex-none text-(--text-2)" />
			<Tag>Prototype</Tag>
			<span class="min-w-0 flex-1 break-words text-(length:--text-md)/(--lh) font-semibold text-fg" data-prototype-title>{title || "Untitled prototype"}</span>
			{#if working}<Status label="Working" tone="info" />{:else if asking}<Status label={has ? "Needs you" : "Needs your answers"} tone="warn" />{:else if error}<Status label="Error" tone="danger" />{:else if has}<Status label="Ready to review" tone="ok" variant="plain" />{/if}
			{#if onopen && has}
				<button type="button" class="grid size-7 flex-none place-items-center rounded-(--r-2) border-none bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg" aria-label="Open the review" title="Open the review" data-nodrag data-prototype-open onclick={() => onopen()}>
					<Icon name="maximize-2" size={16} />
				</button>
			{/if}
		</div>
		{#if has && rounds.length}<PrototypeRoundRail {rounds} {round} {next} onround={onround} />{/if}

		{#if loading}
			<div class="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2.5" aria-busy="true" data-prototype-loading>
				{#each [0, 1, 2] as index (index)}
					<div class="flex flex-col gap-2"><span class="block aspect-[16/10] w-full rounded-(--r-2) bg-(--hover)"></span><Skeleton width="60%" /></div>
				{/each}
			</div>
		{:else}
			{#if working}
				<div class="flex min-w-0 flex-none items-start gap-2 rounded-(--r-2) border border-line bg-(--panel) px-2.5 py-2" role="status" data-prototype-working>
					<span class="mt-[3px] flex-none text-(--text-2)"><Spinner size={14} /></span>
					<div class="flex min-w-0 flex-1 flex-col gap-0.5">
						<span class="text-(length:--text-sm)/(--lh) font-semibold text-fg">{has ? `Making round ${round + 1}` : "Making the first round"}</span>
						<span class="line-clamp-2 min-w-0 break-words text-(length:--text-sm)/(--lh) text-(--text-2)" data-prototype-caption>{working.caption || (has ? "The agent reworks the screens with a comment. This round stays until the new one is in." : "The agent captures the page, rebuilds it and applies the change.")}</span>
					</div>
				</div>
			{:else if asking}
				<!-- The question is asked in the block's chat, which is not on screen: the block says it, and where to answer. -->
				<div class="flex min-w-0 flex-none flex-col gap-1 rounded-(--r-2) border border-line bg-(--panel) px-2.5 py-2" role="status" data-prototype-asking>
					<span class="text-(length:--text-sm)/(--lh) font-semibold text-fg">{has ? `The agent has a question before round ${round + 1}` : "The agent needs your answers before the first round"}</span>
					{#each asking.questions.slice(0, 3) as question, index (index)}
						<span class="line-clamp-3 min-w-0 break-words text-(length:--text-sm)/(--lh) text-fg" data-prototype-question>{question}</span>
					{/each}
					{#if asking.questions.length > 3}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">and {plural(asking.questions.length - 3, "more question", "more questions")}</span>{/if}
					{#if asking.questions.length === 0}<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">It waits for your answer in its chat.</span>{/if}
				</div>
			{:else if error}
				<p class="m-0 min-w-0 flex-none break-words text-(length:--text-sm)/(--lh) text-danger-text" role="alert" data-prototype-error>{error}</p>
			{/if}

			{#if has}
				<div class="flex min-w-0 flex-none flex-wrap items-start gap-4 pt-1">
					{#if reference}
						<!-- The reference: today's page. Not a screen: nothing to comment on, nothing to refine. -->
						<button
							type="button"
							class="flex w-[188px] min-w-0 flex-none flex-col gap-1.5 rounded-(--r-2) border-none bg-transparent p-0 text-left text-fg"
							title="The page as it is today. Double-click to look at it."
							data-nodrag
							data-prototype-screen={reference.id}
							data-prototype-reference
							ondblclick={(event) => {
								event.stopPropagation();
								onopen?.(reference.id);
							}}
						>
							<span class="relative block aspect-[16/10] w-full overflow-hidden rounded-(--r-2) border border-line bg-(--panel)">
								{#if broken[reference.id]}
									<span class="grid size-full place-items-center text-(--text-2)"><Icon name="image" size={18} /></span>
								{:else}
									<img src={reference.src} alt="" draggable="false" loading="lazy" class="size-full object-cover object-top" onerror={() => (broken[reference.id] = true)} />
								{/if}
								<span class="absolute left-1.5 top-1.5 inline-flex h-6 items-center gap-1 rounded-(--r-2) bg-(--panel) px-1.5 text-(length:--text-sm)/(--lh) font-semibold text-fg shadow-sm"><Icon name="lock" size={12} />Today</span>
							</span>
							<span class="truncate text-(length:--text-sm)/(--lh) font-semibold">{reference.name}</span>
							<span class="line-clamp-2 text-(length:--text-sm)/(--lh) text-(--text-2)">As it is today: the reference every screen is compared with</span>
						</button>
					{/if}
					<div class="flex min-w-0 flex-1 basis-[260px] flex-col gap-2">
						<div class="flex min-w-0 items-baseline gap-2"><span class="flex-none text-(length:--text-sm)/(--lh) font-semibold">Round {round}</span><span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)" data-prototype-count>{tally}</span></div>
						<ul class="m-0 grid min-w-0 list-none grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-x-3 gap-y-3 p-0" aria-label="Screens" data-prototype-screens={mocks.length}>
							{#each mocks as screen (screen.id)}
								{@const picked = !!selected?.has(screen.id)}
								<li class="min-w-0">
									<button
										type="button"
										class="flex w-full min-w-0 flex-col gap-1.5 rounded-(--r-2) border-none bg-transparent p-0 text-left text-fg"
										aria-pressed={onselect ? picked : undefined}
										title={onselect ? "Press to use this screen as chat context. Double-click to review it." : undefined}
										data-nodrag
										data-prototype-screen={screen.id}
										data-prototype-change={screen.change ?? undefined}
										data-selected={picked ? "true" : undefined}
										onclick={() => onselect?.(screen.id)}
										ondblclick={(event) => {
											event.stopPropagation();
											onopen?.(screen.id);
										}}
									>
										<span class={cx("relative block aspect-[16/10] w-full overflow-hidden rounded-(--r-2) border bg-(--panel)", picked ? "border-accent outline outline-2 outline-accent" : "border-line")}>
											{#if broken[screen.id]}
												<span class="grid size-full place-items-center text-(--text-2)"><Icon name="image" size={18} /></span>
											{:else}
												<img src={screen.src} alt="" draggable="false" loading="lazy" class={cx("size-full object-cover object-top", screen.change === "unchanged" && "opacity-70")} onerror={() => (broken[screen.id] = true)} />
											{/if}
											{#if screen.comments > 0}
												<span class="absolute right-1.5 top-1.5 inline-flex h-6 items-center gap-1 rounded-full bg-info px-2 text-(length:--text-sm)/(--lh) font-semibold text-accent-contrast shadow-sm" aria-label={plural(screen.comments, "open comment", "open comments")} data-prototype-screen-comments={screen.comments}>
													<Icon name="message-circle" size={12} />{screen.comments}
												</span>
											{/if}
										</span>
										<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) font-semibold" data-prototype-screen-name>{screen.name}</span>
										{#if screen.change}<span><span class={cx(TAG, CHANGE_TAG[screen.change])}>{CHANGE_LABEL[screen.change]}</span></span>{/if}
										{#if screen.newest}<span class="line-clamp-2 min-w-0 break-words text-(length:--text-sm)/(--lh) text-(--text-2)" data-prototype-screen-newest>{screen.newest}</span>{/if}
									</button>
								</li>
							{/each}
						</ul>
					</div>
				</div>
			{:else if working}
				{#if request}<p class="m-0 line-clamp-4 min-w-0 break-words text-(length:--text-sm)/(--lh) text-fg" data-prototype-request>{request}</p>{/if}
			{:else if !error && !asking}
				<div class="flex min-w-0 flex-col gap-1 text-(--text-2)" data-prototype-empty>
					<span class="text-(length:--text-sm)/(--lh)">No screens yet. The agent has not made the first round.</span>
					{#if request}<span class="line-clamp-3 min-w-0 break-words text-(length:--text-sm)/(--lh)">Asked for: {request}</span>{/if}
				</div>
			{:else if request}
				<p class="m-0 line-clamp-3 min-w-0 break-words text-(length:--text-sm)/(--lh) text-(--text-2)" data-prototype-request>Asked for: {request}</p>
			{/if}
		{/if}
	</div>

	{#if has && changed.length}
		<div class="flex min-w-0 flex-none items-center gap-3 border-t border-line px-[14px] py-2" data-prototype-changes>
			<Icon name="history" size={16} class="flex-none text-(--text-2)" />
			<span class="line-clamp-2 min-w-0 flex-1 break-words text-(length:--text-sm)/(--lh) text-fg"><span class="font-semibold">Round {round} changed</span> <span class="text-(--text-2)">{changed.join("; ")}. Everything else stays as it is in the app.</span></span>
			{#if onchanges}<button type="button" class={link} data-nodrag data-prototype-what-changed onclick={() => onchanges()}>What changed</button>{/if}
		</div>
	{/if}

	{#if has && folder}
		<div class="flex min-w-0 flex-none items-center gap-2 border-t border-line px-[14px] py-2" data-prototype-folder>
			<Icon name="folder" size={16} class="flex-none text-(--text-2)" />
			{#if onfolder}
				<button type="button" class="min-w-0 flex-1 truncate rounded-(--r-2) border-none bg-transparent p-0 text-left font-mono text-(length:--text-sm)/(--lh) text-fg hover:underline" title="Open the folder in Files" data-nodrag data-prototype-folder-open onclick={() => onfolder()}>{folder}</button>
			{:else}
				<span class="min-w-0 flex-1 truncate font-mono text-(length:--text-sm)/(--lh) text-fg">{folder}</span>
			{/if}
			<span class="flex-none text-(length:--text-sm)/(--lh) text-(--text-2)">{plural(pageCount, "page", "pages")}</span>
			{#if onlog}<button type="button" class={link} data-nodrag data-prototype-log onclick={() => onlog()}>Open its log</button>{/if}
		</div>
	{/if}

	<div class="flex min-w-0 flex-none flex-wrap items-center gap-x-3 gap-y-2 border-t border-line bg-(--panel) px-[14px] py-2" data-prototype-footer>
		<span class="flex min-w-0 flex-1 basis-[150px] items-center gap-3">
			{#if has}<span class="min-w-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-prototype-comments={comments}><span class={comments ? "font-semibold text-fg" : ""}>{said}</span>{refine > 0 ? ` Refining makes round ${round + 1} from them.` : ""}</span>{/if}
			{#if has && canEdit && !working && oncommentround}<button type="button" class={link} data-nodrag data-prototype-comment-round onclick={() => oncommentround()}>Comment on the whole round</button>{/if}
			{#if onlog && !(has && folder)}<button type="button" class={link} data-nodrag data-prototype-log onclick={() => onlog()}>Open its log</button>{/if}
			{#if working && onstop && canEdit}<button type="button" class={link} data-nodrag data-prototype-stop onclick={() => onstop()}>Stop</button>{/if}
		</span>
		{#if canEdit && has && !working}
			<span class="flex min-w-0 flex-wrap items-center justify-end gap-2" data-nodrag data-prototype-actions>
				{#if asking && onanswer}
					{#if onspec}<Button variant="secondary" size="sm" loading={busy === "spec"} disabled={!!busy} onclick={() => onspec()}>Create spec</Button>{/if}
					{#if onstart}<Button variant="secondary" size="sm" loading={busy === "start"} disabled={!!busy} onclick={() => onstart()}>New project</Button>{/if}
					<Button variant="primary" size="sm" disabled={!!busy} onclick={() => onanswer()}>Answer</Button>
				{:else if refine > 0 && onrefine}
					{#if onspec}<Button variant="secondary" size="sm" loading={busy === "spec"} disabled={!!busy} onclick={() => onspec()}>Create spec</Button>{/if}
					{#if onstart}<Button variant="secondary" size="sm" loading={busy === "start"} disabled={!!busy} onclick={() => onstart()}>New project</Button>{/if}
					<Button variant="primary" size="sm" loading={busy === "refine"} disabled={!!busy} onclick={() => onrefine()}>Refine with {plural(refine, "comment", "comments")}</Button>
				{:else}
					{#if onstart}<Button variant="secondary" size="sm" loading={busy === "start"} disabled={!!busy} onclick={() => onstart()}>New project</Button>{/if}
					{#if onspec}<Button variant="primary" size="sm" loading={busy === "spec"} disabled={!!busy} onclick={() => onspec()}>Create spec</Button>{/if}
				{/if}
			</span>
		{:else if canEdit && !working && !loading && asking && onanswer}
			<span class="flex-none" data-nodrag data-prototype-actions><Button variant="primary" size="sm" disabled={!!busy} onclick={() => onanswer()}>Answer</Button></span>
		{:else if canEdit && !working && !loading && onretry}
			<span class="flex-none" data-nodrag><Button variant="primary" size="sm" disabled={!!busy} onclick={() => onretry()}>Ask again</Button></span>
		{/if}
	</div>
</div>
