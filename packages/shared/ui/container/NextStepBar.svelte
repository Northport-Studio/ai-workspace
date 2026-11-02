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
		data?: Record<string, string | undefined>;
	}

	let { where, head, text, working = false, tone = "default", failing = false, actions = [], busy = false, onaction, details, attention = false, inline = false, data = {} }: Props = $props();

	const TONE = { default: "text-fg", danger: "text-danger-text", warn: "text-warn-text", ok: "text-ok-text" } as const;
	/** One button on the bar: the primary, or else what there is to do first. Never two primaries, whatever the caller says. */
	const shownId = $derived((actions.find((action) => action.primary) ?? actions.find((action) => !action.reason) ?? actions[0])?.id ?? null);
	const shown = $derived(actions.find((action) => action.id === shownId) ?? null);
	const others = $derived(actions.filter((action) => action.id !== shownId));
	const reasons = $derived(actions.filter((action) => action.reason));
	const hasMore = $derived(others.length > 0 || reasons.length > 0 || !!details);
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
			onclick={action.href ? undefined : () => onaction?.(action.id)}>{action.label}</Button
		>
		{#if action.more?.length}
			<span class="flex" data-done-more={action.id}><IconButton label={`More ways: ${action.label}`} variant="outline" size={main ? 44 : 32} disabled={busy} onclick={(event) => (moreOf = moreOf ? null : { id: action.id, anchor: event.currentTarget as HTMLElement })}><Icon name="chevron-down" size={16} /></IconButton></span>
		{/if}
	</span>
{/snippet}

<div class={[inline ? "relative flex flex-col" : "pointer-events-none absolute inset-x-3 bottom-3 z-20 flex flex-col max-sm:inset-x-2 max-sm:bottom-2"]} data-next-floating>
	{#if open && hasMore}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="pointer-events-auto mb-2 ml-auto flex max-h-[min(60dvh,520px)] w-[min(480px,100%)] flex-col gap-3 overflow-y-auto rounded-panel border border-line bg-surface p-3 shadow-overlay" data-next-panel onkeydown={(event) => event.key === "Escape" && (open = false)}>
			{#if others.length}
				<div class="flex flex-wrap items-center gap-2" data-next-others>
					{#each others as action (action.id)}{@render actionButton(action, false)}{/each}
				</div>
			{/if}
			{#if reasons.length}
				<div class="flex flex-col gap-0.5" data-done-reasons>
					{#each reasons as action (action.id)}
						<p class="m-0 text-small text-fg-muted" data-next-reason={action.id}>{action.reason}</p>
					{/each}
				</div>
			{/if}
			{#if details}{@render details()}{/if}
		</div>
	{/if}
	<div class="pointer-events-auto flex min-h-14 min-w-0 items-center gap-2 rounded-panel border border-line bg-surface px-3 py-2 shadow-overlay" data-next-step {...data}>
		{#if working}<Spinner size={14} />{/if}
		<span class="flex min-w-0 flex-1 flex-col gap-px">
			{#if where}<span class="truncate font-mono text-small text-fg-muted max-sm:hidden" title={where} data-next-where>{where}</span>{/if}
			<span class={["min-w-0 text-small [overflow-wrap:anywhere]", where ? "line-clamp-1 max-sm:line-clamp-2" : "line-clamp-2"]} title={[head, text].filter(Boolean).join(": ")} data-next-text data-working-failing={failing || undefined}>{#if head}<b class={["font-semibold", TONE[tone]]} data-next-head>{head}</b>{/if}{#if head && text}{": "}{/if}{#if text}<span class={failing ? "text-danger-text" : "text-fg"} data-working-step>{text}</span>{/if}</span>
		</span>
		{#if shown}{@render actionButton(shown, true)}{/if}
		{#if hasMore}
			<span class="relative flex flex-none" data-next-more data-attention={attention ? "" : undefined}>
				<IconButton label="More next steps" variant="outline" size={44} active={open} onclick={() => (open = !open)}><Icon name="dots" size={16} /></IconButton>
				{#if attention}<span class="pointer-events-none absolute right-1.5 top-1.5 size-2 rounded-full bg-warn" aria-hidden="true"></span>{/if}
			</span>
		{/if}
	</div>
</div>

{#if moreOf}
	<Menu anchor={moreOf.anchor} placement="top-end" width={240} label="More ways to finish" onclose={() => (moreOf = null)}>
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
