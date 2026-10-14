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
		/** The capture of the page as it is today, not a mock. */
		capture?: boolean;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import Skeleton from "../controls/Skeleton.svelte";
	import Spinner from "../Spinner.svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";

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
	}

	let { title, round, screens, folder = "", pages, comments = 0, refine = 0, working = null, asking = null, request = "", loading = false, error = null, selected, canEdit = false, busy = null, onopen, onselect, onrefine, onspec, onstart, onlog, onanswer, onstop, onfolder, onretry }: Props = $props();

	const phase = $derived(loading ? "loading" : working ? "working" : asking ? "asking" : error ? "error" : screens.length === 0 ? "empty" : "ready");
	const has = $derived(!loading && screens.length > 0);
	const pageCount = $derived(pages ?? screens.filter((screen) => !screen.capture).length);
	const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
	const link = "inline-flex min-h-6 flex-none items-center rounded-control border-none bg-transparent p-0 text-small text-accent-text underline underline-offset-2 hover:text-fg";
	/** Pictures that did not load (the file is gone, or still being written). */
	let broken = $state<Record<string, boolean>>({});
</script>

<!-- A gallery of mocked screens. Its own actions are in its footer: one primary button, never a floating bar. -->
<div class="flex h-full min-w-0 flex-col overflow-hidden rounded-panel border border-line bg-surface text-fg" data-prototype-block data-prototype-state={phase} data-prototype-round={round}>
	<div class="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5 overflow-y-auto px-[14px] pb-3 pt-3">
		<div class="flex min-w-0 flex-none flex-wrap items-center gap-2">
			<Icon name="layers" size={16} class="flex-none text-fg-muted" />
			<Tag>Prototype</Tag>
			{#if round > 0}<span class="inline-flex h-6 flex-none items-center whitespace-nowrap rounded-control bg-surface-active px-2 text-small font-semibold text-fg" data-prototype-round-label>Round {round}</span>{/if}
			{#if working}<Status label="Working" tone="info" />{:else if asking}<Status label={has ? "Needs you" : "Needs your answers"} tone="warn" />{:else if error}<Status label="Error" tone="danger" />{/if}
			{#if has}<span class="min-w-0 truncate text-small text-fg-muted" data-prototype-count>{count(screens.length, "screen", "screens")}</span>{/if}
			<span class="min-w-0 flex-1"></span>
			{#if onopen && has}
				<button type="button" class="grid size-7 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg" aria-label="Open the review" title="Open the review" data-nodrag data-prototype-open onclick={() => onopen()}>
					<Icon name="expand" size={16} />
				</button>
			{/if}
		</div>
		<span class="min-w-0 flex-none break-words text-body font-semibold text-fg" data-prototype-title>{title || "Untitled prototype"}</span>

		{#if loading}
			<div class="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2.5" aria-busy="true" data-prototype-loading>
				{#each [0, 1, 2] as index (index)}
					<div class="flex flex-col gap-2"><span class="block aspect-[16/10] w-full rounded-control bg-surface-hover"></span><Skeleton width="60%" /></div>
				{/each}
			</div>
		{:else}
			{#if working}
				<div class="flex min-w-0 flex-none items-start gap-2 rounded-control border border-line bg-bg-subtle px-2.5 py-2" role="status" data-prototype-working>
					<span class="mt-[3px] flex-none text-fg-muted"><Spinner size={14} /></span>
					<div class="flex min-w-0 flex-1 flex-col gap-0.5">
						<span class="text-small font-semibold text-fg">{has ? `Making round ${round + 1}` : "Making the first round"}</span>
						<span class="line-clamp-2 min-w-0 break-words text-small text-fg-muted" data-prototype-caption>{working.caption || (has ? "The agent reworks the screens with a comment. This round stays until the new one is in." : "The agent captures the page, rebuilds it and applies the change.")}</span>
					</div>
				</div>
			{:else if asking}
				<!-- The question is asked in the block's chat, which is not on screen: the block says it, and where to answer. -->
				<div class="flex min-w-0 flex-none flex-col gap-1 rounded-control border border-line bg-bg-subtle px-2.5 py-2" role="status" data-prototype-asking>
					<span class="text-small font-semibold text-fg">{has ? `The agent has a question before round ${round + 1}` : "The agent needs your answers before the first round"}</span>
					{#each asking.questions.slice(0, 3) as question, index (index)}
						<span class="line-clamp-3 min-w-0 break-words text-small text-fg" data-prototype-question>{question}</span>
					{/each}
					{#if asking.questions.length > 3}<span class="text-small text-fg-muted">and {count(asking.questions.length - 3, "more question", "more questions")}</span>{/if}
					{#if asking.questions.length === 0}<span class="text-small text-fg-muted">It waits for your answer in its chat.</span>{/if}
				</div>
			{:else if error}
				<p class="m-0 min-w-0 flex-none break-words text-small text-danger-text" role="alert" data-prototype-error>{error}</p>
			{/if}

			{#if has}
				<ul class="m-0 grid min-w-0 flex-none list-none grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-x-2.5 gap-y-3 p-0" aria-label="Screens" data-prototype-screens={screens.length}>
					{#each screens as screen (screen.id)}
						{@const picked = !!selected?.has(screen.id)}
						<li class="min-w-0">
							<button
								type="button"
								class="flex w-full min-w-0 flex-col gap-1.5 rounded-control border-none bg-transparent p-0 text-left text-fg"
								aria-pressed={onselect ? picked : undefined}
								title={onselect ? "Press to use this screen as chat context. Double-click to review it." : undefined}
								data-nodrag
								data-prototype-screen={screen.id}
								data-selected={picked ? "true" : undefined}
								onclick={() => onselect?.(screen.id)}
								ondblclick={(event) => {
									event.stopPropagation();
									onopen?.(screen.id);
								}}
							>
								<span class={["block aspect-[16/10] w-full overflow-hidden rounded-control border bg-bg-subtle", picked ? "border-focus outline outline-2 outline-focus" : "border-line"]}>
									{#if broken[screen.id]}
										<span class="grid size-full place-items-center text-fg-muted"><Icon name="image" size={18} /></span>
									{:else}
										<img src={screen.src} alt="" draggable="false" loading="lazy" class="size-full object-cover object-top" onerror={() => (broken[screen.id] = true)} />
									{/if}
								</span>
								<span class="flex min-w-0 items-center gap-1.5">
									<span class="min-w-0 flex-1 truncate text-small font-semibold" data-prototype-screen-name>{screen.name}</span>
									{#if screen.comments > 0}
										<span class="inline-flex flex-none items-center gap-1 text-small text-fg" aria-label={count(screen.comments, "open comment", "open comments")} data-prototype-screen-comments={screen.comments}>
											<Icon name="comment" size={14} class="text-fg-muted" />{screen.comments}
										</span>
									{/if}
								</span>
								{#if screen.capture}
									<span class="min-w-0 truncate text-small text-fg-muted">As it is today</span>
								{:else if screen.newest}
									<span class="line-clamp-2 min-w-0 break-words text-small text-fg-muted" data-prototype-screen-newest>{screen.newest}</span>
								{/if}
							</button>
						</li>
					{/each}
				</ul>
			{:else if working}
				{#if request}<p class="m-0 line-clamp-4 min-w-0 break-words text-small text-fg" data-prototype-request>{request}</p>{/if}
			{:else if !error && !asking}
				<div class="flex min-w-0 flex-col gap-1 text-fg-muted" data-prototype-empty>
					<span class="text-small">No screens yet. The agent has not made the first round.</span>
					{#if request}<span class="line-clamp-3 min-w-0 break-words text-small">Asked for: {request}</span>{/if}
				</div>
			{:else if request}
				<p class="m-0 line-clamp-3 min-w-0 break-words text-small text-fg-muted" data-prototype-request>Asked for: {request}</p>
			{/if}
		{/if}
	</div>

	{#if has && folder}
		<div class="flex min-w-0 flex-none items-center gap-2 border-t border-line px-[14px] py-2" data-prototype-folder>
			<Icon name="folder" size={16} class="flex-none text-fg-muted" />
			{#if onfolder}
				<button type="button" class="min-w-0 flex-1 truncate rounded-control border-none bg-transparent p-0 text-left font-mono text-small text-fg hover:underline" title="Open the folder in Files" data-nodrag data-prototype-folder-open onclick={() => onfolder()}>{folder}</button>
			{:else}
				<span class="min-w-0 flex-1 truncate font-mono text-small text-fg">{folder}</span>
			{/if}
			<span class="flex-none text-small text-fg-muted">{count(pageCount, "page", "pages")}</span>
			{#if onlog}<button type="button" class={link} data-nodrag data-prototype-log onclick={() => onlog()}>Open its log</button>{/if}
		</div>
	{/if}

	<div class="flex min-w-0 flex-none flex-wrap items-center gap-x-3 gap-y-2 border-t border-line bg-bg-subtle px-[14px] py-2" data-prototype-footer>
		<span class="flex min-w-0 flex-1 basis-[150px] items-center gap-3">
			{#if has}<span class="min-w-0 truncate text-small text-fg-muted" data-prototype-comments={comments}>{comments ? count(comments, "comment", "comments") : "No open comments"}</span>{/if}
			{#if onlog && !(has && folder)}<button type="button" class={link} data-nodrag data-prototype-log onclick={() => onlog()}>Open its log</button>{/if}
			{#if working && onstop && canEdit}<button type="button" class={link} data-nodrag data-prototype-stop onclick={() => onstop()}>Stop</button>{/if}
		</span>
		{#if canEdit && has && !working}
			<span class="flex min-w-0 flex-wrap items-center justify-end gap-2" data-nodrag data-prototype-actions>
				{#if asking && onanswer}
					{#if onspec}<Button variant="secondary" size="sm" loading={busy === "spec"} disabled={!!busy} onclick={() => onspec()}>Create spec</Button>{/if}
					{#if onstart}<Button variant="secondary" size="sm" loading={busy === "start"} disabled={!!busy} onclick={() => onstart()}>Start work</Button>{/if}
					<Button variant="primary" size="sm" disabled={!!busy} onclick={() => onanswer()}>Answer</Button>
				{:else if refine > 0 && onrefine}
					{#if onspec}<Button variant="secondary" size="sm" loading={busy === "spec"} disabled={!!busy} onclick={() => onspec()}>Create spec</Button>{/if}
					{#if onstart}<Button variant="secondary" size="sm" loading={busy === "start"} disabled={!!busy} onclick={() => onstart()}>Start work</Button>{/if}
					<Button variant="primary" size="sm" loading={busy === "refine"} disabled={!!busy} onclick={() => onrefine()}>Refine with {count(refine, "comment", "comments")}</Button>
				{:else}
					{#if onstart}<Button variant="secondary" size="sm" loading={busy === "start"} disabled={!!busy} onclick={() => onstart()}>Start work</Button>{/if}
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
