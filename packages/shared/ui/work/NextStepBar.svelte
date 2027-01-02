<script lang="ts" module>
	/** One thing the bar offers. At most one is `primary`: it is the page's only primary button. */
	export interface NextStepAction {
		id: string;
		label: string;
		primary?: boolean;
		/** Danger: Stop. */
		danger?: boolean;
		loading?: boolean;
		/** Why it cannot be pressed right now; written under the bar. */
		reason?: string;
		/** It waits for something being worked out: it spins instead of looking switched off. */
		pending?: boolean;
		/** Variants of this step, in a menu beside its button. */
		more?: { id: string; label: string }[];
		href?: string;
	}
</script>

<script lang="ts">
	/*
	 * What moves a project on, floating at the bottom of the work: what it is at, and one button. Everything else that can
	 * be done from here (the other actions, why one cannot be pressed, the details the caller hands in) opens above the
	 * bar from its "…". Stateless but for that being open: the caller says what to show (`next-step.ts`).
	 */
	import type { Snippet } from "svelte";
	import Button from "../Button.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import Dot from "../Dot.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Spinner from "../Spinner.svelte";

	interface Props {
		/** `project/signin-dialog into main`, in the code font. */
		where?: string;
		/** A bold lead: "Agent working", "Merged". */
		head?: string;
		text?: string;
		/** Spins before the words: the agent is at it. */
		working?: boolean;
		tone?: "default" | "danger" | "warn" | "ok";
		/** The words are about something failing right now. */
		failing?: boolean;
		actions?: NextStepAction[];
		busy?: boolean;
		onaction?: (id: string) => void;
		/** Behind the "…", under the other actions: the missing criteria, conflicts, links. */
		details?: Snippet;
		/** The details want attention: a dot on the "…". */
		attention?: boolean;
		/** Drawn in the flow of a page (the catalog) instead of floating over it. */
		inline?: boolean;
		/**
		 * In the project's header: why the step cannot be taken yet (or what it is at) in plain words, then its button, a
		 * lock on it while it is blocked, and the rest behind a chevron. Below 640px the words go under the header.
		 */
		header?: boolean;
		/** With `header`: why nothing can be pressed now ("Merge waits for the runner"), instead of the bar's words. */
		blocked?: string;
		/** With `header`: the step in a few words ("Push, then open pull requests"), said instead of `head: text`, which become its tooltip. */
		note?: string;
		data?: Record<string, string | undefined>;
	}

	let { where, head, text, working = false, tone = "default", failing = false, actions = [], busy = false, onaction, details, attention = false, inline = false, header = false, blocked, note, data = {} }: Props = $props();

	const TONE = { default: "text-fg", danger: "text-danger-text", warn: "text-warn-text", ok: "text-ok-text" } as const;
	/** One button on the bar: the primary, or else what there is to do first. Never two primaries, whatever the caller says. */
	const shownId = $derived((actions.find((action) => action.primary) ?? actions.find((action) => !action.reason) ?? actions[0])?.id ?? null);
	const shown = $derived(actions.find((action) => action.id === shownId) ?? null);
	/** Over the work there is room for one more quick action beside it; the header shows the one. */
	const second = $derived(header ? null : (actions.find((action) => action.id !== shownId && !action.reason) ?? null));
	const others = $derived(actions.filter((action) => action.id !== shownId && action.id !== second?.id));
	const reasons = $derived(actions.filter((action) => action.reason));
	/** In the header the main step's variants are in the panel too, so one chevron holds everything else. */
	const variants = $derived(header ? (shown?.more ?? []) : []);
	const hasMore = $derived(others.length > 0 || reasons.length > 0 || variants.length > 0 || !!details);
	/** The bar's whole line: "Agent working: 0/6 tasks done, 1 in progress: …". */
	const full = $derived(head && text ? `${head}: ${text}` : (text ?? head ?? ""));
	/**
	 * In the header, while the agent works, the header's status already says Working: the long line ("3/6 tasks done, 1 in
	 * progress: …") is a muted second line of its own under the status, truncated, never squeezed beside Stop.
	 */
	const quiet = $derived(header && working && !!shown && !failing && !blocked && !shown.reason && !note);
	let open = $state(false);
	let moreOf = $state<{ id: string; anchor: HTMLElement } | null>(null);
	const moreItems = $derived(moreOf ? (actions.find((action) => action.id === moreOf!.id)?.more ?? []) : []);
	/** A press in the panel does not close it; Escape does, and the panel goes when nothing is left in it. */
	$effect(() => {
		if (!hasMore) open = false;
	});
</script>

{#snippet actionButton(action: NextStepAction, main: boolean)}
	<span class={["flex flex-none items-stretch gap-px"]} data-next-action={action.id} data-primary={action.primary ? "" : undefined}>
		<Button
			variant={action.primary ? "primary" : action.danger ? "danger" : "secondary"}
			size={main ? "md" : "sm"}
			href={action.href}
			loading={action.loading || action.pending}
			disabled={busy || !!action.reason || !!action.pending}
			onclick={action.href ? undefined : () => onaction?.(action.id)}>{#if header && main && (busy || action.reason) && !action.pending}<Icon name="lock" size={16} />{/if}{action.label}</Button
		>
		{#if action.more?.length && !(header && main)}
			<span class="flex" data-done-more={action.id}><IconButton label={`More ways: ${action.label}`} variant="outline" size={main ? (header ? 36 : 28) : 24} class={header ? "" : "[.p-phone_&]:size-11"} disabled={busy} onclick={(event) => (moreOf = moreOf ? null : { id: action.id, anchor: event.currentTarget as HTMLElement })}><Icon name="chevron-down" size={16} /></IconButton></span>
		{/if}
	</span>
{/snippet}

{#snippet panel(below: boolean)}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class={["pointer-events-auto flex max-h-[min(60dvh,520px)] w-[min(480px,100%)] flex-col gap-3 overflow-y-auto rounded-(--r-3) border border-line bg-(--panel) p-3 shadow-overlay", below ? "absolute right-0 top-full z-30 mt-2 w-[min(480px,calc(100vw-32px))]" : "mb-2 ml-auto"]} data-next-panel onkeydown={(event) => event.key === "Escape" && (open = false)}>
		{#if variants.length}
			<div class="flex flex-wrap items-center gap-2" data-next-variants>
				{#each variants as item (item.id)}<span class="flex" data-next-action={item.id}><Button variant="secondary" size="sm" disabled={busy} onclick={() => ((open = false), onaction?.(item.id))}>{item.label}</Button></span>{/each}
			</div>
		{/if}
		{#if others.length}
			<div class="flex flex-wrap items-center gap-2" data-next-others>
				{#each others as action (action.id)}{@render actionButton(action, false)}{/each}
			</div>
		{/if}
		{#if reasons.length}
			<div class="flex flex-col gap-0.5" data-done-reasons>
				{#each reasons as action (action.id)}
					<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-next-reason={action.id}>{action.reason}</p>
				{/each}
			</div>
		{/if}
		{#if details}{@render details()}{/if}
	</div>
{/snippet}

{#if header}
	<!--
		In the header: its words, its one button, the rest behind the chevron. The words wrap under the header on a phone;
		in a narrow or short pane they are said, not shown, so the head stays one line (its title still has them);
		while the agent works they are a line of their own under the status on any screen.
	-->
	{@const words = blocked ?? (shown?.reason || note || full)}
	<span class={["min-w-0 flex-[0_1_auto] items-center gap-2", quiet ? "contents" : "flex max-sm:contents"]} data-next-floating data-next-header data-next-step {...data}>
		{#if words}
			<span class={["min-w-0 truncate text-(length:--text-sm)/(--lh) pane-compact:sr-only", quiet ? "order-last basis-full max-sm:whitespace-normal" : "max-w-[320px] max-sm:order-last max-sm:max-w-none max-sm:basis-full max-sm:whitespace-normal", failing || tone === "danger" ? "text-danger-text" : "text-(--text-2)"]} title={words === full ? words : [words, full].filter(Boolean).join(". ")} data-next-text data-next-progress={quiet || undefined} data-working-failing={failing || undefined}>{#if working}<Spinner size={12} />{" "}{/if}{words}</span>
		{/if}
		{#if where}<span class="sr-only" data-next-where>{where}</span>{/if}
		<span class="relative flex flex-none items-stretch gap-1">
			{#if shown}{@render actionButton(shown, true)}{/if}
			{#if hasMore}
				<span class="relative flex flex-none" data-next-more data-attention={attention ? "" : undefined}>
					<IconButton label="More next steps" variant="outline" size={36} active={open} haspopup="dialog" expanded={open} onclick={() => (open = !open)}><Icon name="chevron-down" size={16} /></IconButton>
					{#if attention}<Dot tone="warn" class="pointer-events-none absolute right-1 top-1" />{/if}
				</span>
			{/if}
			{#if open && hasMore}{@render panel(true)}{/if}
		</span>
	</span>
{:else}
<div class={[inline ? "relative flex flex-col" : "pointer-events-none absolute inset-x-3 bottom-3 z-20 flex flex-col max-sm:inset-x-2 max-sm:bottom-2"]} data-next-floating>
	{#if open && hasMore}{@render panel(false)}{/if}
	<div class="pointer-events-auto flex min-h-14 min-w-0 items-center gap-2 rounded-(--r-3) border border-line bg-(--panel) px-3 py-2 shadow-overlay" data-next-step {...data}>
		{#if working}<Spinner size={14} />{/if}
		<span class="flex min-w-0 flex-1 flex-col gap-px">
			{#if where}<span class="truncate font-mono text-(length:--text-sm)/(--lh) text-(--text-2) max-sm:hidden" title={where} data-next-where>{where}</span>{/if}
			<span class={["min-w-0 text-(length:--text-sm)/(--lh) [overflow-wrap:anywhere]", where ? "line-clamp-1 max-sm:line-clamp-2" : "line-clamp-2"]} title={[head, text].filter(Boolean).join(": ")} data-next-text data-working-failing={failing || undefined}>{#if head}<b class={["font-semibold", TONE[tone]]} data-next-head>{head}</b>{/if}{#if head && text}{": "}{/if}{#if text}<span class={failing ? "text-danger-text" : "text-fg"} data-working-step>{text}</span>{/if}</span>
		</span>
		{#if second}{@render actionButton(second, true)}{/if}
		{#if shown}{@render actionButton(shown, true)}{/if}
		{#if hasMore}
			<span class="relative flex flex-none" data-next-more data-attention={attention ? "" : undefined}>
				<IconButton label="More next steps" variant="outline" size={28} class="[.p-phone_&]:size-11" active={open} onclick={() => (open = !open)}><Icon name="ellipsis" size={16} /></IconButton>
				{#if attention}<Dot tone="warn" class="pointer-events-none absolute right-1.5 top-1.5" />{/if}
			</span>
		{/if}
	</div>
</div>
{/if}

{#if moreOf}
	<Menu anchor={moreOf.anchor} placement={header ? "bottom-end" : "top-end"} width={240} label="More ways to finish" onclose={() => (moreOf = null)}>
		{#each moreItems as item (item.id)}
			<MenuItem
				onselect={() => {
					moreOf = null;
					onaction?.(item.id);
				}}>{item.label}</MenuItem
			>
		{/each}
	</Menu>
{/if}
