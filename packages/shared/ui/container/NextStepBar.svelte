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
	 * What moves a project on: where it merges into, what it is at, and the one primary button. Everything else that can
	 * be done from here is secondary beside it. Stateless: the caller says what to show (`next-step.ts`).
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
		/** Shows a "More actions" button; the caller hangs its menu from the anchor. */
		onmore?: (anchor: HTMLElement) => void;
		/** After the buttons: Follow-up worktree. */
		extra?: Snippet;
		data?: Record<string, string | undefined>;
	}

	let { where, head, text, working = false, tone = "default", failing = false, actions = [], busy = false, onaction, onmore, extra, data = {} }: Props = $props();

	const TONE = { default: "text-fg", danger: "text-danger-text", warn: "text-warn-text", ok: "text-ok-text" } as const;
	/** Never two primaries, whatever the caller says. */
	const primaryId = $derived(actions.find((action) => action.primary)?.id ?? null);
	const reasons = $derived(actions.filter((action) => action.reason));
	let moreOf = $state<{ id: string; anchor: HTMLElement } | null>(null);
	const moreItems = $derived(moreOf ? (actions.find((action) => action.id === moreOf!.id)?.more ?? []) : []);
</script>

<div class="flex min-w-0 flex-col gap-1.5 border-b border-line bg-bg px-5 py-3 max-sm:px-4" data-next-step {...data}>
	<div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
		<div class="flex min-w-0 flex-1 basis-[220px] flex-col gap-0.5">
			{#if where}<span class="truncate font-mono text-small text-fg-muted" title={where} data-next-where>{where}</span>{/if}
			{#if head || text}
				<span class="flex min-w-0 items-center gap-2 text-body">
					{#if working}<Spinner size={14} />{/if}
					<span class="min-w-0 [overflow-wrap:anywhere]" data-next-text data-working-failing={failing || undefined}>{#if head}<b class={["font-semibold", TONE[tone]]} data-next-head>{head}</b>{/if}{#if head && text}{": "}{/if}{#if text}<span class={failing ? "text-danger-text" : "text-fg"} data-working-step>{text}</span>{/if}</span>
				</span>
			{/if}
		</div>
		<div class="flex max-w-full min-w-0 flex-wrap items-center justify-end gap-2 max-sm:w-full">
			{#each actions as action (action.id)}
				{@const main = action.id === primaryId}
				<span class={["flex items-stretch gap-px", main && "max-sm:flex-1 [&>*]:max-sm:w-full"]} data-next-action={action.id} data-primary={main ? "" : undefined}>
					<Button
						variant={main ? "primary" : action.danger ? "danger" : "secondary"}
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
			{/each}
			{#if extra}{@render extra()}{/if}
			{#if onmore}<IconButton label="More actions" variant="outline" size={32} onclick={(event) => onmore?.(event.currentTarget as HTMLElement)}><Icon name="dots" size={16} /></IconButton>{/if}
		</div>
	</div>
	{#if reasons.length}
		<div class="flex flex-col gap-0.5" data-done-reasons>
			{#each reasons as action (action.id)}
				<p class="m-0 text-small text-fg-muted" data-next-reason={action.id}>{action.reason}</p>
			{/each}
		</div>
	{/if}
</div>

{#if moreOf}
	<Menu anchor={moreOf.anchor} placement="bottom-end" width={240} label="More ways to finish" onclose={() => (moreOf = null)}>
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
