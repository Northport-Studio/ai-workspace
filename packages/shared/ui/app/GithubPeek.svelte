<script lang="ts">
	import { portal } from "../anchor.ts";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Status, { type StatusTone } from "../Status.svelte";
	import { TONE_TEXT } from "../tone.ts";
	import Tag from "../Tag.svelte";
	import Skeleton from "../controls/Skeleton.svelte";
	import { floating } from "../controls/floating.ts";
	import { GITHUB_PILL_ICONS, type GithubPillKind, type GithubPillState } from "../github-pill.ts";
	import type { FilePeekLine } from "./FilePeek.svelte";

	interface Props {
		/** The link the card belongs to. */
		anchor: HTMLElement | null;
		kind: GithubPillKind;
		/** What it is called: a pull request's or issue's title, a commit's first line, a file's name. */
		heading: string;
		/** Where it is: `Northport-Studio/ai-workspace, #12`, or a file's path. */
		context: string;
		state?: GithubPillState | null;
		/** Short facts: author, branches, changed lines, labels, when. */
		details?: string[];
		/** More text (a commit message's body), at most a few lines. */
		body?: string;
		/** A file's excerpt. */
		lines?: FilePeekLine[];
		mark?: number;
		status: "loading" | "ready" | "error";
		error?: string;
		/** What a click does: "Click to open in Yard", "Click to open on GitHub". */
		hint?: string;
		/** Drawn where it stands instead of floating next to `anchor` (the design-system catalog). */
		inline?: boolean;
		onenter?: () => void;
		onleave?: () => void;
	}

	let { anchor, kind, heading, context, state = null, details = [], body, lines = [], mark, status, error, hint, inline = false, onenter, onleave }: Props = $props();

	const CARD = "w-[380px] max-w-[calc(100vw-16px)] overflow-hidden rounded-(--r-3) border border-line-strong bg-(--panel) text-fg shadow-overlay";
	const STATE: Record<GithubPillState, { text: string; tone: StatusTone }> = {
		open: { text: "Open", tone: "info" },
		draft: { text: "Draft", tone: "neutral" },
		merged: { text: "Merged", tone: "ok" },
		closed: { text: "Closed", tone: "neutral" },
	};

</script>

{#snippet card()}
	<div class="flex min-w-0 items-start gap-[8px] border-b border-line px-[10px] py-[8px]">
		<Icon name={GITHUB_PILL_ICONS[kind]} size={16} class={cx("mt-1 flex-none", state ? TONE_TEXT[STATE[state].tone] : "text-(--text-2)")} />
		<div class="flex min-w-0 flex-1 flex-col gap-[2px]">
			{#if status === "loading" && !heading}
				<Skeleton width="80%" />
			{:else}
				<span class={cx("min-w-0 text-fg", kind === "file" || kind === "tree" ? "truncate font-mono text-(length:--text-sm)/(--lh)" : "line-clamp-2 text-(length:--text-md)/(--lh)")}>{heading}</span>
			{/if}
			<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)" title={context}>{context}</span>
		</div>
		{#if state}<Status tone={STATE[state].tone} label={STATE[state].text} />{/if}
	</div>
	{#if status === "loading"}
		<div class="flex flex-col gap-[6px] px-[10px] py-[10px]">
			<Skeleton width="70%" />
			<Skeleton width="45%" />
		</div>
	{:else if status === "error"}
		<p class="m-0 px-[10px] py-[10px] text-(length:--text-sm)/(--lh) text-(--text-2)">{error || "Could not load it from GitHub."}</p>
	{:else}
		{#if details.length}
			<div class="flex flex-wrap gap-[4px] px-[10px] pt-[8px]">
				{#each details as detail (detail)}<Tag>{detail}</Tag>{/each}
			</div>
		{/if}
		{#if body}<p class="m-0 line-clamp-4 whitespace-pre-line px-[10px] pt-[8px] text-(length:--text-sm)/(--lh) text-(--text-2)">{body}</p>{/if}
		{#if lines.length}
			<pre class="hljs-host m-0 mt-[6px] max-h-[180px] overflow-hidden py-[6px] font-mono text-(length:--text-sm)/(--lh)"><code class="flex flex-col">{#each lines as line (line.n)}<span class={cx("flex min-w-0 gap-[10px] px-[10px]", line.n === mark && "bg-accent-subtle")}><span class="w-[28px] flex-none select-none text-right text-(--text-2)">{line.n}</span><span class="min-w-0 whitespace-pre text-fg"><!-- eslint-disable-next-line svelte/no-at-html-tags -- escaped or highlighted by the caller -->{@html line.html}</span></span>{/each}</code></pre>
		{/if}
		<div class="h-[8px]"></div>
	{/if}
	{#if hint}<div class="border-t border-line px-[10px] py-[5px] text-(length:--text-sm)/(--lh) text-(--text-2)">{hint}</div>{/if}
{/snippet}

{#if inline}
	<div class={CARD} data-github-peek>{@render card()}</div>
{:else}
	<div use:portal use:floating={{ anchor, placement: "top-start", gap: 6 }} role="tooltip" data-github-peek class={cx("z-[80]", CARD)} onpointerenter={onenter} onpointerleave={onleave}>
		{@render card()}
	</div>
{/if}
