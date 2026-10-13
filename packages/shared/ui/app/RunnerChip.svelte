<script lang="ts" module>
	/** Why the top bar shows the runner at all: it is away, it is near a limit, or it is not the organisation's default. */
	export type RunnerChipKind = "offline" | "busy" | "elsewhere";
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Popover from "../controls/Popover.svelte";
	import Sheet from "./Sheet.svelte";

	interface Props {
		kind: RunnerChipKind;
		/** The runner's name: `debian-runner-hel-1`. */
		name: string;
		/** After the chip's word: "4 min" offline, "CPU 94%" busy. */
		detail?: string;
		/** Under the name in the card: "Offline since 10:42, 4 minutes ago". */
		since?: string;
		/** One or two sentences on what it means for the person. */
		explanation?: string;
		/** Label and value lines in the card: Last seen, Storage. */
		facts?: { label: string; value: string }[];
		/** "Check again": asks for the runner's state now. */
		onretry?: () => void;
		retrying?: boolean;
		/** "Move workspace": to another runner. */
		onmove?: () => void;
		settingsHref?: string;
		/** A phone: a strip under the top bar and a sheet from the bottom instead of a chip and a card. */
		phone?: boolean;
		open: boolean;
		ontoggle: (open: boolean) => void;
	}

	let { kind, name, detail, since, explanation, facts = [], onretry, retrying = false, onmove, settingsHref, phone = false, open, ontoggle }: Props = $props();

	let anchor = $state<HTMLButtonElement | null>(null);

	const WORD: Record<RunnerChipKind, string> = { offline: "Runner offline", busy: "Runner busy", elsewhere: "" };
	const label = $derived(kind === "elsewhere" ? name : WORD[kind]);
	const tone = $derived(kind === "offline" ? "danger" : kind === "busy" ? "warn" : "info");
	const icon = $derived(kind === "offline" ? ("x-circle" as const) : kind === "busy" ? ("activity" as const) : ("server" as const));
	const TONE = { danger: "bg-danger-bg text-danger-text", warn: "bg-warn-bg text-warn-text", info: "bg-info-bg text-info-text" };
</script>

{#snippet card()}
	<div class="flex flex-col gap-3 p-1" data-runner-card={kind}>
		<div class="flex items-start gap-3">
			<span class={cx("grid size-10 flex-none place-items-center rounded-control", TONE[tone])}><Icon name="server" size={20} /></span>
			<div class="min-w-0 flex-1">
				<p class="m-0 truncate font-semibold text-fg">{name}</p>
				{#if since}<p class={cx("m-0 text-small", kind === "offline" ? "text-danger-text" : kind === "busy" ? "text-warn-text" : "text-fg-muted")}>{since}</p>{/if}
			</div>
		</div>
		{#if explanation}<p class="m-0 text-small text-fg-muted">{explanation}</p>{/if}
		{#if facts.length}
			<dl class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-small">
				{#each facts as fact (fact.label)}<dt class="text-fg-muted">{fact.label}</dt><dd class="m-0 text-fg">{fact.value}</dd>{/each}
			</dl>
		{/if}
		{#if onretry || onmove}
			<div class="flex gap-2">
				{#if onretry}<Button variant="secondary" size="md" class="flex-1" loading={retrying} onclick={onretry}><Icon name="refresh" size={16} />Check again</Button>{/if}
				{#if onmove}<Button variant="secondary" size="md" class="flex-1" onclick={() => (ontoggle(false), onmove())}><Icon name="server" size={16} />{phone ? "Move" : "Move workspace"}</Button>{/if}
			</div>
		{/if}
		{#if settingsHref}<a href={settingsHref} class="flex min-h-6 items-center text-small font-medium text-accent-text no-underline hover:underline max-sm:min-h-11" onclick={() => ontoggle(false)}>Open runner settings</a>{/if}
	</div>
{/snippet}

{#if phone}
	<button
		bind:this={anchor}
		type="button"
		class={cx("flex min-h-11 w-full flex-none items-center gap-2 border-none px-4 text-left text-small font-medium", TONE[tone])}
		aria-haspopup="dialog"
		aria-expanded={open}
		data-runner-chip={kind}
		onclick={() => ontoggle(!open)}
	>
		<Icon name={icon} size={16} class="flex-none" />
		<span class="min-w-0 flex-1 truncate">{label}{#if detail}<span class="font-normal"> · {detail}</span>{/if}{#if kind === "offline"}<span class="font-normal"> · changes are kept</span>{/if}</span>
		<Icon name="chevron-right" size={16} class="flex-none" />
	</button>
	{#if open}
		<Sheet title={kind === "elsewhere" ? "Runner" : WORD[kind]} placement="bottom" onclose={() => ontoggle(false)} data={{ "data-runner-sheet": kind }}>
			<div class="px-4 pb-4">{@render card()}</div>
		</Sheet>
	{/if}
{:else}
	<button
		bind:this={anchor}
		type="button"
		class={cx(
			"inline-flex h-10 min-w-0 flex-none items-center gap-1.5 rounded-control border px-3 text-small font-medium transition-colors duration-150",
			TONE[tone],
			open || kind === "offline" ? (kind === "offline" ? "border-danger" : kind === "busy" ? "border-warn" : "border-info") : "border-transparent",
		)}
		aria-haspopup="dialog"
		aria-expanded={open}
		data-runner-chip={kind}
		onclick={() => ontoggle(!open)}
	>
		<Icon name={icon} size={16} class="flex-none" />
		<span class="truncate">{label}</span>
		{#if detail}<span class="flex-none font-normal">· {detail}</span>{/if}
	</button>
	{#if open}
		<Popover {anchor} placement="bottom-start" width={336} padding={12} gap={8} {label} onclose={() => ontoggle(false)}>
			{@render card()}
		</Popover>
	{/if}
{/if}
