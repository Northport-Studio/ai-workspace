<script lang="ts" module>
	export type SpecActionState = "draft" | "working" | "needs-input" | "done";

	/** One button of the done bar. */
	export interface SpecDoneAction {
		id: string;
		label: string;
		/** The next step: the bar's main button. There should be exactly one. */
		primary?: boolean;
		/** Why it cannot be pressed right now. The button is disabled and the reason is written under the buttons. */
		reason?: string;
		/** Variants of this step: a caret beside its button opens them in a dropdown. */
		more?: { id: string; label: string }[];
		/** It waits for something that is being worked out: the button spins instead of looking switched off. */
		pending?: boolean;
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import Spinner from "../Spinner.svelte";
	import StatusDot from "../StatusDot.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		state: SpecActionState;
		worktreeCount?: number;
		/** Working state: "step 3/6 · Selection state". */
		stepText?: string;
		/** Done state: bold lead, e.g. Done / PRs open / Merged. */
		doneHead?: string;
		/** Done state: the sentence after the lead. It says what the next step is. */
		doneText?: string;
		/** Done state: what can be done next, in the order of the road (push, pull requests, close). */
		actions?: SpecDoneAction[];
		/** A request is in flight: buttons are disabled. */
		busy?: boolean;
		onstart?: () => void;
		ondiscard?: () => void;
		onstop?: () => void;
		/** Done state: one of `actions` was pressed. */
		onaction?: (id: string) => void;
		/** Done state: shows a "More" button; the parent hangs its menu (Continue working, Delete…) off the anchor. */
		onmore?: (anchor: HTMLElement) => void;
	}

	let { state: mode, worktreeCount = 1, stepText = "", doneHead = "Done", doneText = "", actions = [], busy = false, onstart, ondiscard, onstop, onaction, onmore }: Props = $props();

	const reasons = $derived(actions.filter((action) => action.reason));
	/** The caret a step's dropdown hangs from, while it is open. */
	let moreOf = $state<{ id: string; anchor: HTMLElement } | null>(null);
	const moreItems = $derived(moreOf ? (actions.find((action) => action.id === moreOf!.id)?.more ?? []) : []);

	const BAR = "flex flex-wrap items-center gap-[10px] rounded-[12px] px-[14px] py-[12px] text-white";
	const TEXT = "min-w-[160px] flex-1 text-[12.5px]";
	const BTN = "flex-none rounded-[7px] text-[12.5px] transition-[filter,background-color] duration-100 disabled:opacity-55";
	const STOP = "flex-none rounded-[7px] border border-red-tint/40 bg-transparent px-[11px] py-[7px] text-[12px] text-red-soft transition-colors duration-100 hover:bg-red-tint/10 disabled:opacity-55";
</script>

{#if mode === "draft"}
	<div class={cx(BAR, "bg-paper-panel")}>
		<span class={cx(TEXT, "text-fg-2")}><b class="font-bold text-white">Work</b> · the project agent plans and implements spec.md {worktreeCount === 0 ? "in this project's files · no repository attached" : `in ${worktreeCount} worktree${worktreeCount === 1 ? "" : "s"}`}</span>
		<button type="button" disabled={busy} class={cx(BTN, "border border-white/18 px-[11px] py-[8px] text-fg-2 hover:bg-white/8")} onclick={() => ondiscard?.()}>Discard</button>
		<button type="button" disabled={busy} class={cx(BTN, "bg-accent-strong px-[13px] py-[8px] font-semibold text-white hover:brightness-110")} onclick={() => onstart?.()}>Work →</button>
	</div>
{:else if mode === "working"}
	<div class={cx(BAR, "bg-paper-panel")}>
		<Spinner />
		<span class={cx(TEXT, "text-fg-2")}><b class="font-bold text-white">Agent working</b>{stepText ? ` · ${stepText}` : ""}</span>
		<button type="button" disabled={busy} class={STOP} onclick={() => onstop?.()}>Stop</button>
	</div>
{:else if mode === "needs-input"}
	<div class={cx(BAR, "border border-amber-tint/35 bg-paper-panel")}>
		<StatusDot tone="amber" size={8} />
		<span class={cx(TEXT, "text-fg-2")}><b class="font-bold text-amber">Needs your input</b> · answer the agent's questions in the chat</span>
		<button type="button" disabled={busy} class={STOP} onclick={() => onstop?.()}>Stop</button>
	</div>
{:else}
	<!-- The sentence says what comes next; the buttons follow the road; a button that cannot be pressed says why underneath. -->
	<div class="flex flex-col gap-[10px] rounded-[12px] bg-done px-[14px] py-[12px] text-white">
		<div class="flex items-start gap-[10px]">
			<span class="min-w-0 flex-1 text-[12.5px] leading-[1.5] text-done-fg"><b class="font-bold text-white">{doneHead}</b>{doneText ? ` · ${doneText}` : ""}</span>
			{#if onmore}
				<button type="button" aria-label="More actions" aria-haspopup="menu" title="More actions" class={cx(BTN, "-mr-[4px] -mt-[2px] grid h-[26px] w-[28px] place-items-center font-mono leading-none text-done-fg hover:bg-white/10 hover:text-white")} onclick={(event) => onmore(event.currentTarget)}>⋯</button>
			{/if}
		</div>
		<div class="flex flex-wrap items-center justify-end gap-[8px]">
			{#each actions as action (action.id)}
				{@const split = !!action.more?.length}
				<div class="flex flex-none items-stretch">
					<button
						type="button"
						disabled={busy || !!action.reason}
						data-done-action={action.id}
						data-primary={action.primary ? "" : undefined}
						data-pending={action.pending ? "" : undefined}
						class={cx(BTN, action.pending && "flex items-center gap-[7px]", action.primary ? "bg-fg px-[13px] py-[8px] font-semibold text-done hover:brightness-95" : "border border-white/30 px-[11px] py-[8px] text-white hover:bg-white/10", split && "rounded-r-none")}
						onclick={() => onaction?.(action.id)}
					>
						{#if action.pending}<Spinner size={9} tone="current" />{/if}{action.label}
					</button>
					{#if split}
						<button
							type="button"
							disabled={busy || !!action.reason}
							aria-label={`More ways to ${action.label.toLowerCase()}`}
							aria-haspopup="menu"
							aria-expanded={moreOf?.id === action.id}
							data-done-more={action.id}
							class={cx(BTN, "grid w-[28px] place-items-center rounded-l-none border-l", action.primary ? "border-done/25 bg-fg text-done hover:brightness-95" : "border border-white/30 text-white hover:bg-white/10")}
							onclick={(event) => (moreOf = moreOf?.id === action.id ? null : { id: action.id, anchor: event.currentTarget })}
						>
							<Icon name="chevron-down" size={13} />
						</button>
					{/if}
				</div>
			{/each}
		</div>
		{#if reasons.length > 0}
			<ul class="m-0 flex list-none flex-col gap-[2px] p-0 text-[11.5px] leading-[1.45] text-done-fg" data-done-reasons>
				{#each reasons as action (action.id)}<li>{action.reason}</li>{/each}
			</ul>
		{/if}
	</div>
{/if}

{#if moreOf}
	<Menu anchor={moreOf.anchor} placement="top-end" label="More ways to finish" onclose={() => (moreOf = null)}>
		{#each moreItems as item (item.id)}
			<MenuItem onselect={() => onaction?.(item.id)}>{item.label}</MenuItem>
		{/each}
	</Menu>
{/if}
