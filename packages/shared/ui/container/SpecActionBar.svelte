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
	import Status from "../Status.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		state: SpecActionState;
		worktreeCount?: number;
		/** Working state: "Step 3 of 6: Selection state". */
		stepText?: string;
		/** Working state: a test of a run still going failed. The step text, which says how many failed, takes the failing colour. */
		failing?: boolean;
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
		/**
		 * The footer of a section (a project's Spec section) instead of a card of its own: no border, no corners, no
		 * fill, and on a phone the primary button takes the full width under the sentence.
		 */
		flat?: boolean;
	}

	let { state: mode, worktreeCount = 1, stepText = "", failing = false, doneHead = "Done", doneText = "", actions = [], busy = false, onstart, ondiscard, onstop, onaction, onmore, flat = false }: Props = $props();

	const reasons = $derived(actions.filter((action) => action.reason));
	/** The caret a step's dropdown hangs from, while it is open. */
	let moreOf = $state<{ id: string; anchor: HTMLElement } | null>(null);
	const moreItems = $derived(moreOf ? (actions.find((action) => action.id === moreOf!.id)?.more ?? []) : []);

	const BAR = $derived(cx("flex flex-wrap items-center gap-2.5 px-4 py-3 text-fg", !flat && "rounded-panel border border-line"));
	/** The fill of a card; a footer takes its section's. */
	const fill = (tone: string) => (flat ? "" : tone);
	const TEXT = "min-w-[160px] flex-1 text-body";
	const BTN = "flex flex-none items-center gap-1.5 rounded-control px-3.5 text-body font-medium transition-colors duration-150 disabled:opacity-55";
	/** The primary action is 44px tall, as everywhere; the others 36px. */
	const PRIMARY = "h-11 border border-accent bg-accent text-accent-contrast hover:border-accent-hover hover:bg-accent-hover";
	/** A footer's primary button on a phone: a row of its own (`WIDE`), which the button fills (`GROW`). */
	const WIDE = $derived(flat ? "max-sm:w-full" : "");
	const GROW = $derived(flat ? "max-sm:flex-1 max-sm:justify-center" : "");
	const SECONDARY = "h-9 border border-line-strong bg-surface text-fg hover:bg-surface-hover";
	const STOP = cx(BTN, "h-9 border border-danger bg-surface text-danger-text hover:bg-danger-bg");
</script>

{#if mode === "draft"}
	<div class={cx(BAR, fill("bg-bg-subtle"))} data-spec-bar="draft">
		<span class={TEXT}>The project agent plans and implements <span class="font-mono text-small">spec.md</span> {worktreeCount === 0 ? "in this project's files (no repository attached)" : `in ${worktreeCount} worktree${worktreeCount === 1 ? "" : "s"}`}.</span>
		<button type="button" disabled={busy} class={cx(BTN, SECONDARY)} onclick={() => ondiscard?.()}>Discard</button>
		<span class={cx("flex flex-none", WIDE)}><button type="button" disabled={busy} class={cx(BTN, PRIMARY, GROW)} onclick={() => onstart?.()}>Start work</button></span>
	</div>
{:else if mode === "working"}
	<div class={cx(BAR, fill("bg-bg-subtle"))} data-spec-bar="working">
		<Spinner size={14} />
		<span class={TEXT} data-working-failing={failing || undefined}><b class="font-semibold">Agent working</b>{#if stepText}: <span class={failing ? "text-danger-text" : undefined} data-working-step>{stepText}</span>{/if}</span>
		<button type="button" disabled={busy} class={STOP} onclick={() => onstop?.()}>Stop</button>
	</div>
{:else if mode === "needs-input"}
	<div class={cx(BAR, "bg-warn-bg")} data-spec-bar="needs-input">
		<Status variant="plain" tone="warn" label="Needs your input" />
		<span class={TEXT}>Answer the agent's questions in the chat.</span>
		<button type="button" disabled={busy} class={STOP} onclick={() => onstop?.()}>Stop</button>
	</div>
{:else}
	<!-- The sentence says what comes next; the buttons follow the road; a button that cannot be pressed says why underneath. -->
	<div class={cx("flex flex-col gap-2.5 px-4 py-3 text-fg", !flat && "rounded-panel border border-line", fill("bg-ok-bg"))} data-spec-bar="done">
		<div class="flex items-start gap-2.5">
			<span class="flex min-w-0 flex-1 flex-col gap-0.5 text-body"><b class="font-semibold text-ok-text">{doneHead}</b>{#if doneText}<span class="text-fg">{doneText}</span>{/if}</span>
			{#if onmore}
				<button type="button" aria-label="More actions" aria-haspopup="menu" data-tip="More actions" class="-mt-1 -mr-1.5 grid h-8 w-8 flex-none place-items-center rounded-control text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg" onclick={(event) => onmore(event.currentTarget)}><Icon name="dots" size={16} /></button>
			{/if}
		</div>
		<div class="flex flex-wrap items-center justify-end gap-2">
			{#each actions as action (action.id)}
				{@const split = !!action.more?.length}
				<div class={cx("flex flex-none items-stretch", action.primary && WIDE)}>
					<button
						type="button"
						disabled={busy || !!action.reason}
						data-done-action={action.id}
						data-primary={action.primary ? "" : undefined}
						data-pending={action.pending ? "" : undefined}
						class={cx(BTN, action.primary ? cx(PRIMARY, GROW) : SECONDARY, split && "rounded-r-none")}
						onclick={() => onaction?.(action.id)}
					>
						{#if action.pending}<Spinner size={12} tone="current" />{/if}{action.label}
					</button>
					{#if split}
						<button
							type="button"
							disabled={busy || !!action.reason}
							aria-label={`More ways to ${action.label.toLowerCase()}`}
							aria-haspopup="menu"
							aria-expanded={moreOf?.id === action.id}
							data-done-more={action.id}
							class={cx(BTN, "w-9 justify-center rounded-l-none border-l-0 px-0", action.primary ? cx(PRIMARY, "border-l border-l-accent-hover") : SECONDARY)}
							onclick={(event) => (moreOf = moreOf?.id === action.id ? null : { id: action.id, anchor: event.currentTarget })}
						>
							<Icon name="chevron-down" size={16} />
						</button>
					{/if}
				</div>
			{/each}
		</div>
		{#if reasons.length > 0}
			<ul class="m-0 flex list-none flex-col gap-0.5 p-0 text-small text-fg" data-done-reasons>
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
