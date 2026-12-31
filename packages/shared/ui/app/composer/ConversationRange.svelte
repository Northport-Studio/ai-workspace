<script lang="ts" module>
	/** One channel message the picker lists: who, when, the start of its text, and how many replies it has. */
	export interface RangeOption {
		id: string;
		seq: number;
		threadRootId: null;
		/** ISO time. */
		createdAt: string;
		author: string;
		text: string;
		replies: number;
	}
</script>

<script lang="ts">
	/*
	 * Which messages of a conversation dropped on a composer go in as context: the last N, today's, from one message
	 * on, picked ones, one thread, or between two days. Stateless: the range being chosen and its size come in, each
	 * change goes out. Enter (or Add) adds it, Escape (or Cancel) takes the conversation back out.
	 */
	import { plural } from "../../../src/format.ts";
	import { dayOf, dayTime, RANGE_CHOICES, RANGE_MAX, rangeOfChoice, rangeReady, rangeWords, type ConversationRange, type ConversationRangeKind } from "../../../src/entity/index.ts";
	import Button from "../../Button.svelte";
	import Checkbox from "../../Checkbox.svelte";
	import Segmented from "../../controls/Segmented.svelte";
	import Icon from "../../Icon.svelte";
	import Spinner from "../../Spinner.svelte";

	interface Props {
		/** The conversation's name: "#design", "Mia Chen". */
		name: string;
		range: ConversationRange;
		/** Its channel messages, oldest first (the latest page of them). */
		messages: RangeOption[];
		/** How many messages the range holds, replies counted. */
		size: number;
		/** The messages are still being read. */
		loading?: boolean;
		/** Reopened from the chip: the button says "Update". */
		editing?: boolean;
		/** What "today" means: now, unless a story fixes it. */
		now?: Date;
		onchange: (range: ConversationRange) => void;
		onadd: () => void;
		oncancel: () => void;
		/** "Choose in the chat": tick messages (or set where it starts) in the conversation itself, docked beside. */
		onchooseinchat?: () => void;
	}

	let { name, range, messages, size, loading = false, editing = false, now, onchange, onadd, oncancel, onchooseinchat }: Props = $props();

	let root = $state<HTMLElement>();
	$effect(() => root?.focus());

	const ready = $derived(rangeReady(range) && !loading);
	const today = $derived(dayOf((now ?? new Date()).toISOString()));
	const words = $derived(rangeWords(range, size));
	const listed = $derived(range.kind === "thread" ? messages.filter((m) => m.replies > 0) : messages);
	const time = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

	function keydown(event: KeyboardEvent) {
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			oncancel();
		} else if (event.key === "Enter" && !event.shiftKey && !(event.target instanceof HTMLButtonElement)) {
			event.preventDefault();
			if (ready) onadd();
		}
	}

	function choose(kind: string) {
		onchange(rangeOfChoice(kind as ConversationRangeKind, messages, range, now));
	}

	function toggle(seq: number, on: boolean) {
		if (range.kind !== "selected") return;
		onchange({ kind: "selected", seqs: on ? [...range.seqs, seq].sort((a, b) => a - b) : range.seqs.filter((s) => s !== seq) });
	}

	const picked = (m: RangeOption): boolean => {
		switch (range.kind) {
			case "from":
				return m.seq === range.seq;
			case "thread":
				return m.seq === range.seq;
			case "selected":
				return range.seqs.includes(m.seq);
			default:
				return false;
		}
	};
</script>

<!-- Enter and Escape anywhere in it add or cancel; it takes focus when it opens. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex a11y_no_noninteractive_element_interactions -->
<section bind:this={root} tabindex="-1" class="flex min-w-0 flex-col gap-2 rounded-(--r-2) border border-line bg-bg-subtle p-2.5 outline-none" aria-label="Messages of {name} to add" data-conversation-range={range.kind} onkeydown={keydown}>
	<div class="flex min-w-0 items-center gap-2">
		<Icon name="message-square" size={16} class="flex-none text-(--text-2)" />
		<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) font-semibold text-fg">{name}</span>
		<span class="ml-auto flex-none text-(length:--text-sm)/(--lh) text-(--text-2)" data-range-size={size}>{loading ? "Reading…" : words.includes("message") ? words : `${words} · ${plural(size, "message")}`}</span>
	</div>
	<Segmented items={RANGE_CHOICES.map((c) => ({ value: c.kind, label: c.label, data: { "data-range-choice": c.kind } }))} value={range.kind} onchange={choose} role="radio" size="sm" label="Which messages" class="max-w-full overflow-x-auto" />

	{#if loading}
		<p class="flex items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner size={12} />Reading the conversation…</p>
	{:else if range.kind === "recent"}
		<label class="flex items-center gap-2 text-(length:--text-sm)/(--lh) text-fg">
			The last
			<input
				type="number"
				min="1"
				max={RANGE_MAX}
				value={range.count}
				class="h-7 w-20 rounded-(--r-2) border border-line bg-(--panel) px-2 text-(length:--text-sm)/(--lh) text-fg"
				data-range-count
				oninput={(event) => {
					const n = Math.round(Number(event.currentTarget.value));
					if (n >= 1) onchange({ kind: "recent", count: Math.min(n, RANGE_MAX) });
				}}
			/>
			messages, with their threads
		</label>
	{:else if range.kind === "today"}
		<p class="text-(length:--text-sm)/(--lh) text-fg">Everything said today, from midnight your time.</p>
	{:else if range.kind === "dates"}
		<div class="flex flex-wrap items-center gap-2 text-(length:--text-sm)/(--lh) text-fg">
			From
			<input type="date" value={dayOf(range.from)} max={today} class="h-7 rounded-(--r-2) border border-line bg-(--panel) px-2 text-(length:--text-sm)/(--lh) text-fg" data-range-from oninput={(event) => event.currentTarget.value && range.kind === "dates" && onchange({ kind: "dates", from: dayTime(event.currentTarget.value), to: range.to })} />
			to
			<input type="date" value={dayOf(new Date(Date.parse(range.to) - 1).toISOString())} max={today} class="h-7 rounded-(--r-2) border border-line bg-(--panel) px-2 text-(length:--text-sm)/(--lh) text-fg" data-range-to oninput={(event) => event.currentTarget.value && range.kind === "dates" && onchange({ kind: "dates", from: range.from, to: dayTime(event.currentTarget.value, true) })} />
		</div>
	{:else}
		<p class="text-(length:--text-sm)/(--lh) text-(--text-2)">{range.kind === "from" ? "Start at a message: it and everything after it." : range.kind === "thread" ? "One thread: the message and its replies." : "Pick messages: each comes with its thread."}</p>
		<ul class="flex max-h-48 min-w-0 flex-col overflow-y-auto rounded-(--r-2) border border-line bg-(--panel)" role="listbox" aria-multiselectable={range.kind === "selected"} aria-label="Messages">
			{#each listed as m (m.id)}
				{@const on = picked(m)}
				<li role="option" aria-selected={on} class={["flex min-w-0 items-center gap-2 border-b border-line px-2 py-1.5 last:border-b-0", on && "bg-accent-subtle"]} data-range-message={m.seq}>
					{#if range.kind === "selected"}
						<Checkbox checked={on} label="Pick {m.author}'s message" onchange={(checked) => toggle(m.seq, checked)} />
					{/if}
					<button type="button" class="flex min-w-0 flex-1 items-baseline gap-2 border-none bg-transparent p-0 text-left text-(length:--text-sm)/(--lh)" onclick={() => (range.kind === "selected" ? toggle(m.seq, !on) : onchange({ kind: range.kind as "from" | "thread", seq: m.seq }))}>
						<span class="flex-none font-semibold text-fg">{m.author}</span>
						<span class="min-w-0 flex-1 truncate text-fg">{m.text || "(no text)"}</span>
						{#if m.replies}<span class="flex-none text-(--text-2)">{m.replies} repl{m.replies === 1 ? "y" : "ies"}</span>{/if}
						<span class="flex-none text-(--text-2)">{time(m.createdAt)}</span>
					</button>
				</li>
			{:else}
				<li class="px-2 py-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">{range.kind === "thread" ? "No threads in the latest messages." : "No messages yet."}</li>
			{/each}
		</ul>
	{/if}

	<div class="flex flex-wrap items-center justify-end gap-2">
		{#if onchooseinchat && (range.kind === "from" || range.kind === "selected")}
			<Button size="sm" variant="ghost" onclick={onchooseinchat} data-range-in-chat><Icon name="panel-right" size={13} />Choose in the chat</Button>
		{/if}
		<span class="mr-auto whitespace-nowrap text-(length:--text-sm)/(--lh) text-(--text-2)">Enter to add · Esc to cancel</span>
		<Button size="sm" variant="ghost" onclick={oncancel} data-range-cancel>Cancel</Button>
		<Button size="sm" variant="primary" disabled={!ready} onclick={onadd} data-range-add>{editing ? "Update" : "Add"}</Button>
	</div>
</section>
