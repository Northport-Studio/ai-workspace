<script lang="ts" module>
	export type SpecActionState = "draft" | "working" | "needs-input" | "done";
	export type SpecPrState = "none" | "open" | "merged";
</script>

<script lang="ts">
	import Spinner from "../Spinner.svelte";
	import StatusDot from "../StatusDot.svelte";
	import { cx } from "../cx.ts";

	interface Props {
		state: SpecActionState;
		worktreeCount?: number;
		/** Working state: "step 3/6 · Selection state". */
		stepText?: string;
		/** Done state: which pull-request buttons to show. */
		pr?: SpecPrState;
		/** Done state: bold lead; defaults to Done / PRs open / Merged. */
		doneHead?: string;
		/** Done state: overrides the sentence after the lead. */
		doneText?: string;
		/** A request is in flight: buttons are disabled. */
		busy?: boolean;
		/** Done state: nothing to push (already pushed, or no commits). */
		pushDisabled?: boolean;
		/** Done state: the PR button does not apply yet (nothing pushed to open a PR for). */
		primaryDisabled?: boolean;
		onstart?: () => void;
		ondiscard?: () => void;
		onstop?: () => void;
		onpush?: () => void;
		/** The PR button: Open PRs → / Merge PRs / View merged PRs. */
		onprimary?: () => void;
		ondelete?: () => void;
	}

	let { state, worktreeCount = 1, stepText = "", pr = "none", doneHead, doneText, busy = false, pushDisabled = false, primaryDisabled = false, onstart, ondiscard, onstop, onpush, onprimary, ondelete }: Props = $props();

	const DONE: Record<SpecPrState, { head: string; text: string; label: string }> = {
		none: { head: "Done", text: "All steps finished. Push the branches and open pull requests.", label: "Open PRs →" },
		open: { head: "PRs open", text: "Waiting for review.", label: "Merge PRs" },
		merged: { head: "Merged", text: "Branches merged. You can delete the container now.", label: "View merged PRs" },
	};

	const BAR = "flex flex-wrap items-center gap-[10px] rounded-[12px] px-[14px] py-[12px] text-white";
	const TEXT = "min-w-[160px] flex-1 text-[12.5px]";
	const BTN = "flex-none rounded-[7px] text-[12.5px] transition-[filter,background-color] duration-100 disabled:opacity-55";
	const STOP = "flex-none rounded-[7px] border border-red-tint/40 bg-transparent px-[11px] py-[7px] text-[12px] text-red-soft transition-colors duration-100 hover:bg-red-tint/10 disabled:opacity-55";
</script>

{#if state === "draft"}
	<div class={cx(BAR, "bg-ink")}>
		<span class={cx(TEXT, "text-fg-2")}><b class="font-bold text-white">Start working</b> · the container agent plans and implements spec.md in {worktreeCount} worktree{worktreeCount === 1 ? "" : "s"}</span>
		<button type="button" disabled={busy} class={cx(BTN, "border border-white/18 px-[11px] py-[8px] text-fg-2 hover:bg-white/8")} onclick={() => ondiscard?.()}>Discard</button>
		<button type="button" disabled={busy} class={cx(BTN, "bg-accent-strong px-[13px] py-[8px] font-semibold text-white hover:brightness-110")} onclick={() => onstart?.()}>Start working →</button>
	</div>
{:else if state === "working"}
	<div class={cx(BAR, "bg-ink")}>
		<Spinner />
		<span class={cx(TEXT, "text-fg-2")}><b class="font-bold text-white">Agent working</b>{stepText ? ` · ${stepText}` : ""}</span>
		<button type="button" disabled={busy} class={STOP} onclick={() => onstop?.()}>Stop</button>
	</div>
{:else if state === "needs-input"}
	<div class={cx(BAR, "border border-amber-tint/35 bg-ink")}>
		<StatusDot tone="amber" size={8} />
		<span class={cx(TEXT, "text-fg-2")}><b class="font-bold text-amber">Needs your input</b> · answer the agent's questions in the chat</span>
		<button type="button" disabled={busy} class={STOP} onclick={() => onstop?.()}>Stop</button>
	</div>
{:else}
	<div class={cx(BAR, "bg-done")}>
		<span class={cx(TEXT, "text-done-fg")}><b class="font-bold text-white">{doneHead ?? DONE[pr].head}</b> · {doneText ?? DONE[pr].text}</span>
		{#if pr === "none"}
			<button type="button" disabled={busy || pushDisabled} class={cx(BTN, "border border-white/30 px-[11px] py-[8px] text-white hover:bg-white/10")} onclick={() => onpush?.()}>Push changes</button>
		{/if}
		{#if pr === "merged"}
			<button type="button" disabled={busy} class={cx(BTN, "border border-white/30 px-[11px] py-[8px] text-done-fg hover:bg-white/10")} onclick={() => ondelete?.()}>Delete container</button>
		{/if}
		<button type="button" disabled={busy || primaryDisabled} class={cx(BTN, "bg-fg px-[13px] py-[8px] font-semibold text-done hover:brightness-95")} onclick={() => onprimary?.()}>{DONE[pr].label}</button>
	</div>
{/if}
