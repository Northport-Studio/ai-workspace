<script lang="ts">
	/*
	 * A step of a run, on the run page's timeline: a status icon on the line at the left (check, cross, a spinner, a clock
	 * while it waits, its number while it has not run), the name with its status in words at the right ("3 m 12 s",
	 * "Failed after 1 m 6 s", "not run"), its summary, the files it made with their sizes, and its events: sign-ins and
	 * waits ("Steam Guard confirmed by Henrik · waited 57 s"). Pressing it shows its log beside the timeline.
	 */
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import Spinner from "../Spinner.svelte";
	import type { StatusTone } from "../Status.svelte";
	import { TONE_TEXT } from "../tone.ts";
	import CodeChip from "./CodeChip.svelte";

	type State = "pending" | "running" | "waiting" | "passed" | "failed" | "skipped" | "not_run";

	interface Props {
		number: number;
		title: string;
		state: State;
		/** The status in words, at the right. */
		status: { label: string; tone: StatusTone };
		summary?: string | null;
		/** Files it made: `files/builds/0.9.3/windows · 412 MB`. */
		outputs?: { path: string; size: string }[];
		events?: { kind: "info" | "ok" | "wait" | "error"; text: string }[];
		last?: boolean;
		selected?: boolean;
		onselect?: () => void;
	}

	let { number, title, state, status, summary = null, outputs = [], events = [], last = false, selected = false, onselect }: Props = $props();

	const RING: Record<State, string> = {
		passed: "border-ok text-ok-text bg-ok-bg",
		failed: "border-danger text-danger-text bg-danger-bg",
		running: "border-info text-info-text bg-info-bg",
		waiting: "border-warn text-warn-text bg-warn-bg",
		skipped: "border-line text-(--text-2) bg-(--panel)",
		not_run: "border-line text-(--text-2) bg-(--panel)",
		pending: "border-line text-(--text-2) bg-(--panel)",
	};
	const MARK: Partial<Record<State, IconName>> = { passed: "check", failed: "close", waiting: "clock", skipped: "minus" };
	/** A step that passed is quiet: only what needs a look takes its tone. */
	const TEXT: Record<StatusTone, string> = { ...TONE_TEXT, ok: "text-(--text-2)" };
	const EVENT: Record<string, { icon: IconName; class: string }> = {
		ok: { icon: "check", class: "text-ok-text" },
		wait: { icon: "shield", class: "text-ok-text" },
		error: { icon: "x", class: "text-danger-text" },
		info: { icon: "info", class: "text-(--text-2)" },
	};
</script>

<div class="flex min-w-0 gap-3" data-run-step={number} data-run-step-state={state}>
	<div class="relative flex w-8 flex-none flex-col items-center">
		<span class={cx("z-[1] mt-3 grid size-8 flex-none place-items-center rounded-full border text-(length:--text-sm)/(--lh) font-semibold", RING[state])} role="img" aria-label={status.label}>
			{#if state === "running"}<Spinner size={12} />{:else if MARK[state]}<Icon name={MARK[state]!} size={14} />{:else}{number}{/if}
		</span>
		{#if !last}<span class="absolute bottom-[-12px] top-11 w-px bg-line" aria-hidden="true"></span>{/if}
	</div>
	<button
		type="button"
		class={cx("flex min-w-0 flex-1 flex-col gap-2 rounded-(--r-3) border bg-(--panel) px-4 py-3 text-left text-fg", selected ? "border-accent shadow-[var(--shadow-selected)]" : "border-line hover:border-line-strong", !onselect && "cursor-default")}
		aria-pressed={onselect ? selected : undefined}
		onclick={onselect}
	>
		<span class="flex min-w-0 flex-wrap items-center gap-2">
			<span class="min-w-0 flex-1 text-(length:--text-md)/(--lh) font-semibold">{title}</span>
			<span class={cx("text-(length:--text-sm)/(--lh) font-semibold", state === "failed" ? "rounded-(--r-2) bg-danger-bg px-2 py-0.5 text-danger-text" : TEXT[status.tone])} data-run-step-status>{status.label}</span>
		</span>
		{#if summary}<span class="min-w-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{summary}</span>{/if}
		{#if outputs.length}
			<span class="flex min-w-0 flex-wrap gap-1.5">{#each outputs as file (file.path)}<CodeChip text={`${file.path} · ${file.size}`} writes />{/each}</span>
		{/if}
		{#if events.length}
			<span class="flex min-w-0 flex-col gap-1 rounded-(--r-2) border border-dashed border-line px-2.5 py-2" data-run-step-events>
				{#each events as event, i (i)}
					<span class={cx("flex min-w-0 items-start gap-1.5 text-(length:--text-sm)/(--lh)", EVENT[event.kind]?.class)}><Icon name={EVENT[event.kind]?.icon ?? "info"} size={12} class="mt-1 flex-none" /><span class="min-w-0">{event.text}</span></span>
				{/each}
			</span>
		{/if}
	</button>
</div>
