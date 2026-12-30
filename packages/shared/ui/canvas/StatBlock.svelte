<script lang="ts" module>
	import type { InsightMapping, InsightResult, InsightViz } from "../../src/contract/monitors.ts";

	/** The last approved answer of a stat, as `InsightCard` draws it. */
	export interface StatAnswer {
		viz: InsightViz;
		mapping: InsightMapping;
		result: InsightResult | null;
		/** A number's earlier values, oldest first. */
		trend?: number[];
		/** "09:12" or "6 minutes ago". */
		ran?: string;
		/** Columns set to "Only people": a table marks them with a lock. */
		locked?: string[];
	}

	/** A query the agent wrote that waits for a person. */
	export interface StatProposal {
		sql: string;
		/** How the result will be drawn, in words: "a graph (chosen from the result)". */
		shownAs?: string;
	}
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Skeleton from "../controls/Skeleton.svelte";
	import InsightCard from "../monitors/InsightCard.svelte";
	import Status from "../Status.svelte";
	import Tag from "../Tag.svelte";
	import TextArea from "../TextArea.svelte";

	interface Props {
		/** What the stat is called: the title the agent gave its query, or the question while there is none. */
		title: string;
		/** The database it asks, by name. */
		database?: string;
		/** The card is still being read. */
		loading?: boolean;
		/** The stat's card is gone (deleted, or not in this workspace). */
		missing?: boolean;
		/** The block's agent is at work: what it is doing now, and since when ("20 seconds ago"). */
		working?: { caption?: string | null; since?: string } | null;
		/** The query that waits for approval. An earlier answer stays drawn above it. */
		proposal?: StatProposal | null;
		/** The last approved answer; null before the first run. */
		answer?: StatAnswer | null;
		/** Why the last run or the last question failed. */
		error?: string | null;
		/** The query as it is being edited ("Edit the query"); null while it is not. */
		draft?: string | null;
		/** Approving, saving or running is under way. */
		busy?: boolean;
		/** The person may approve, edit and run. Without it the block only says its state. */
		canEdit?: boolean;
		onapprove?: () => void;
		/** "Edit the query": the block shows the query in a field. */
		onedit?: () => void;
		ondraft?: (sql: string) => void;
		/** Saves the edited query, which approves and runs it. */
		onsave?: () => void;
		oncancel?: () => void;
		/** "Open its log": the block's own chat. */
		onlog?: () => void;
		/** Stops the agent's turn. */
		onstop?: () => void;
		/** "Ask the agent to fix it". */
		onfix?: () => void;
		/** A control at the top right in every state (the "more" button of a stat on the Insights page). */
		more?: Snippet;
		/** The answer's title carries the "Stat" label, as the other states do (a card on a page, where nothing else says what it is). */
		tagged?: boolean;
	}

	let { title, database = "", loading = false, missing = false, working = null, proposal = null, answer = null, error = null, draft = null, busy = false, canEdit = false, onapprove, onedit, ondraft, onsave, oncancel, onlog, onstop, onfix, more, tagged = false }: Props = $props();

	const state = $derived(loading ? "loading" : missing ? "missing" : working ? "working" : draft !== null ? "editing" : proposal ? "proposed" : error ? "error" : answer?.result ? "result" : "empty");
	/** An answer worth keeping on screen while something else is going on above or below it. */
	const shown = $derived(!loading && !missing && !!answer?.result);
	/** A table that shows a column set to "Only people": the line under it says what the lock means. */
	const lockNote = $derived(answer?.viz === "table" && !!answer.result?.columns.some((column) => answer.locked?.includes(column)) ? "Columns with a lock are shown to you and never sent to the AI." : "");
	const ran = $derived([database, answer?.ran ? `ran ${answer.ran}` : ""].filter(Boolean).join(", "));
	const foot = $derived([ran ? (lockNote ? `${ran}.` : ran) : "", lockNote].filter(Boolean).join(" "));
	const link = "inline-flex min-h-6 items-center rounded-(--r-2) border-none bg-transparent p-0 text-(length:--text-sm)/(--lh) text-accent-text underline underline-offset-2 hover:text-fg";
</script>

<!-- One question to a database: its answer, and what waits for a person (a query to approve, an error) under it. -->
<div class="relative flex h-full min-w-0 flex-col overflow-hidden rounded-(--r-3) border border-line bg-(--panel) text-fg" data-stat-block data-stat-state={state}>
	{#if more && !(shown && answer)}<div class="absolute right-2.5 top-2.5 z-10 flex">{@render more()}</div>{/if}
	<div class="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-y-auto px-[14px] pb-3 pt-3">
		{#if loading}
			<div class="flex flex-col gap-2 py-1" aria-busy="true" data-stat-loading>
				<span class="min-w-0 truncate text-(length:--text-md)/(--lh) font-semibold">{title || "Stat"}</span>
				<Skeleton width="46%" /><Skeleton width="78%" />
			</div>
		{:else if missing}
			<div class="flex min-w-0 items-center gap-2"><Tag>Stat</Tag><Status label="Missing" tone="warn" /></div>
			<span class="min-w-0 break-words text-(length:--text-md)/(--lh) font-semibold">{title || "Stat"}</span>
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-stat-missing>This stat's query was deleted or is not in this workspace. Delete the block, or ask the question again from its menu.</p>
		{:else}
			{#if shown && answer}
				<div class="min-w-0 flex-none" data-stat-answer>
					<InsightCard {title} viz={answer.viz} mapping={answer.mapping} result={answer.result} trend={answer.trend ?? []} locked={answer.locked ?? []} lockNote={false} kind={tagged ? "Stat" : undefined} aside={more} compact={!tagged} />
				</div>
			{/if}

			{#if working}
				<div class={["flex min-w-0 flex-col gap-2", shown && "border-t border-line pt-3"]} role="status" data-stat-working>
					<div class="flex min-w-0 items-center gap-2">
						<Tag>Stat</Tag>
						<Status label="Working" tone="info" />
					</div>
					{#if !shown}<span class="min-w-0 break-words text-(length:--text-md)/(--lh) font-semibold" data-stat-title>{title || "Stat"}</span>{/if}
					<p class="m-0 line-clamp-3 min-w-0 break-words text-(length:--text-sm)/(--lh) text-fg" data-stat-caption>{working.caption || (shown ? "The agent is writing a new query. This answer stays until you approve it." : "The agent is writing the query.")}</p>
				</div>
			{:else if draft !== null}
				<div class={["flex min-w-0 flex-col gap-2", shown && "border-t border-line pt-3"]} data-stat-editing>
					{#if !shown}<span class="min-w-0 break-words text-(length:--text-md)/(--lh) font-semibold" data-stat-title>{title || "Stat"}</span>{/if}
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<div class="min-w-0" data-nodrag onkeydown={(event) => event.stopPropagation()}>
						<TextArea label="Query" value={draft} rows={6} class="font-mono text-(length:--text-sm)/(--lh)" oninput={(value) => ondraft?.(value)} />
					</div>
					<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">One read-only SELECT{database ? ` on ${database}` : ""}. Saving it approves it and runs it.</p>
					{#if error}<p class="m-0 break-words text-(length:--text-sm)/(--lh) text-danger-text" role="alert" data-stat-error>{error}</p>{/if}
				</div>
			{:else if proposal}
				<div class={["flex min-w-0 flex-col gap-2", shown && "border-t border-line pt-3"]} data-stat-proposal>
					<div class="flex min-w-0 items-center gap-2"><Tag>Stat</Tag><Status label="Query to approve" tone="warn" /></div>
					{#if !shown}<span class="min-w-0 break-words text-(length:--text-md)/(--lh) font-semibold" data-stat-title>{title || "Stat"}</span>{/if}
					<p class="m-0 text-(length:--text-sm)/(--lh) text-fg">The agent wants to run this{#if database}{" "}on <span class="font-mono" data-stat-database>{database}</span>{/if}, read-only:</p>
					<!-- A long query scrolls in its box: the box takes focus so the keyboard can scroll it. -->
					<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
					<pre class="m-0 max-h-[220px] overflow-auto rounded-(--r-2) border border-line bg-(--panel) p-2.5 font-mono text-(length:--text-sm)/(--lh) text-fg" tabindex="0" role="region" aria-label="The query" data-nodrag data-stat-sql>{proposal.sql}</pre>
					{#if proposal.shownAs}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Shown as {proposal.shownAs}.</p>{/if}
					{#if error}<p class="m-0 break-words text-(length:--text-sm)/(--lh) text-danger-text" role="alert" data-stat-error>{error}</p>{/if}
				</div>
			{:else if error}
				<div class={["flex min-w-0 flex-col gap-2", shown && "border-t border-line pt-3"]} data-stat-failed>
					<div class="flex min-w-0 items-center gap-2"><Tag>Stat</Tag><Status label="Error" tone="danger" /></div>
					{#if !shown}<span class="min-w-0 break-words text-(length:--text-md)/(--lh) font-semibold" data-stat-title>{title || "Stat"}</span>{/if}
					<p class="m-0 line-clamp-6 min-w-0 break-words text-(length:--text-sm)/(--lh) text-danger-text" role="alert" data-stat-error>{error}</p>
				</div>
			{:else if !shown}
				<div class="flex min-w-0 items-center gap-2"><Tag>Stat</Tag></div>
				<span class="min-w-0 break-words text-(length:--text-md)/(--lh) font-semibold" data-stat-title>{title || "Stat"}</span>
				<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-stat-empty>{answer ? "The query answered nothing yet. Run it again from the block's menu." : "No query yet. Ask a question from the block's menu."}</p>
			{/if}

			{#if shown && foot && state === "result"}<span class="mt-auto flex-none text-(length:--text-sm)/(--lh) text-(--text-2)" data-stat-foot data-stat-lock-note={lockNote ? "" : undefined}>{foot}</span>{/if}
		{/if}
	</div>

	{#if state === "working"}
		<div class="flex min-w-0 flex-none items-center gap-3 border-t border-line bg-(--panel) px-[14px] py-2" data-stat-footer>
			<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{working?.since ? `Started ${working.since}` : "Started just now"}</span>
			{#if onlog}<button type="button" class={link} data-nodrag data-stat-log onclick={() => onlog()}>Open its log</button>{/if}
			{#if onstop && canEdit}<button type="button" class={link} data-nodrag data-stat-stop onclick={() => onstop()}>Stop</button>{/if}
		</div>
	{:else if state === "editing" && canEdit}
		<div class="flex min-w-0 flex-none items-center justify-end gap-2 border-t border-line bg-(--panel) px-[14px] py-2" data-nodrag data-stat-footer>
			<Button variant="secondary" size="sm" disabled={busy} onclick={() => oncancel?.()}>Cancel</Button>
			<Button variant="primary" size="sm" loading={busy} disabled={!draft?.trim()} onclick={() => onsave?.()}>Save and run</Button>
		</div>
	{:else if state === "proposed"}
		<div class="flex min-w-0 flex-none items-center justify-end gap-2 border-t border-line bg-(--panel) px-[14px] py-2" data-nodrag data-stat-footer>
			{#if canEdit}
				<Button variant="secondary" size="sm" disabled={busy} onclick={() => onedit?.()}>Edit the query</Button>
				<Button variant="primary" size="sm" loading={busy} onclick={() => onapprove?.()}>Approve and run</Button>
			{:else}
				<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">Waits for someone who can edit this board.</span>
			{/if}
		</div>
	{:else if state === "error"}
		<div class="flex min-w-0 flex-none items-center gap-3 border-t border-line bg-(--panel) px-[14px] py-2" data-nodrag data-stat-footer>
			{#if onlog}<button type="button" class={link} data-stat-log onclick={() => onlog()}>Open its log</button>{/if}
			<span class="min-w-0 flex-1"></span>
			{#if canEdit && onfix}<Button variant="primary" size="sm" loading={busy} onclick={() => onfix()}>Ask the agent to fix it</Button>{/if}
		</div>
	{/if}
</div>
