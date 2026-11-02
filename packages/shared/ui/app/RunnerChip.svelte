<script lang="ts" module>
	/**
	 * How the runner in the top bar is doing: fine (`ok`), away, the connection to it lagging, near a limit, or not the
	 * organisation's default. Offline and lagging make the workspace read-only, and the pill says so.
	 */
	export type RunnerChipKind = "ok" | "offline" | "lagging" | "busy" | "elsewhere";

	/** Another runner of the organisation, in the card under the one shown (or every runner, on organisation pages). */
	export interface RunnerChipOther {
		id: string;
		name: string;
		online: boolean;
		/** "Idle", "GPU · 1 workspace". */
		detail?: string;
		/** Its settings, over the page on screen. */
		href?: string;
	}
</script>

<script lang="ts">
	import Button from "../Button.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";
	import Popover from "../controls/Popover.svelte";
	import Sheet from "./Sheet.svelte";

	interface Props {
		kind: RunnerChipKind;
		/** The runner's name (`debian-runner-hel-1`), or how many there are on organisation pages ("3 runners"). */
		name: string;
		/** After the pill's word: "4 min" offline, "no reply for 18 s" lagging, "CPU" busy. */
		detail?: string;
		/** Instead of the kind's own word after the name: "1 offline" for the runners of an organisation. */
		word?: string;
		/** Under the name in the card: "Connected · replies in 12 ms", "Offline since 10:42, 4 minutes ago". */
		since?: string;
		/** One or two sentences on what it means for the person. */
		explanation?: string;
		/** How busy its machine is: CPU, Memory, Disk, each with its share 0–100. */
		meters?: { label: string; value: string; percent: number }[];
		/** Label and value lines in the card: Hosting, Workspaces on it, Storage. */
		facts?: { label: string; value: string }[];
		/** "Check again": asks for the runner's state now. */
		onretry?: () => void;
		retrying?: boolean;
		/** "Move workspace…": to another runner. */
		onmove?: () => void;
		/** "Runner settings", over the page on screen. */
		settingsHref?: string;
		/** The organisation's other runners (or all of them on organisation pages), under `othersLabel`. */
		others?: RunnerChipOther[];
		othersLabel?: string;
		/** "All runners →": the organisation's runners page. */
		allHref?: string;
		/** "Connect a runner", for an organisation's admins. */
		connectHref?: string;
		/** What the pill's tip says it is: "The runner this workspace runs on". */
		tip?: string;
		/** A phone: a strip under the top bar and a sheet from the bottom instead of a pill and a card. */
		phone?: boolean;
		/** Only the card, in another panel (the workspace switcher): no pill of its own. */
		embedded?: boolean;
		open: boolean;
		ontoggle: (open: boolean) => void;
	}

	let { kind, name, detail, word: wordProp, since, explanation, meters = [], facts = [], onretry, retrying = false, onmove, settingsHref, others = [], othersLabel = "Other runners", allHref, connectHref, tip, phone = false, embedded = false, open, ontoggle }: Props = $props();

	let anchor = $state<HTMLButtonElement | null>(null);

	/** The pill's word after the name; a phone's strip says it in full. */
	const WORD: Record<RunnerChipKind, string> = { ok: "", offline: "Offline", lagging: "Lagging", busy: "Busy", elsewhere: "" };
	const LONG: Record<RunnerChipKind, string> = { ok: "Runner", offline: "Runner offline", lagging: "Connection lagging", busy: "Runner busy", elsewhere: "Runner" };
	const word = $derived(wordProp ?? WORD[kind]);
	const label = $derived(phone ? (kind === "elsewhere" || kind === "ok" ? name : LONG[kind]) : name);
	/** Nothing can be changed while it shows: the pill says "Read-only" in so many words, not only by its colour. */
	const readOnly = $derived(kind === "offline" || kind === "lagging");
	const tone = $derived(kind === "offline" ? "danger" : kind === "busy" || kind === "lagging" ? "warn" : kind === "elsewhere" ? "info" : "ok");
	const icon = $derived(kind === "offline" ? ("x-circle" as const) : kind === "lagging" ? ("clock" as const) : kind === "busy" ? ("activity" as const) : ("server" as const));
	const TONE = { danger: "bg-danger-bg text-danger-text", warn: "bg-warn-bg text-warn-text", info: "bg-info-bg text-info-text", ok: "bg-ok-bg text-ok-text" };
	const BORDER = { danger: "border-danger", warn: "border-warn", info: "border-info", ok: "border-line" };
	const DOT = { danger: "bg-danger", warn: "bg-warn", info: "bg-info", ok: "bg-ok" };
	const SINCE = { danger: "text-danger-text", warn: "text-warn-text", info: "text-fg-muted", ok: "text-ok-text" };
	/** A meter's fill: olive while there is room, yellow then red near the limit. */
	const fill = (percent: number) => (percent >= 97 ? "bg-danger" : percent >= 90 ? "bg-warn" : "bg-accent");
</script>

{#snippet otherRow(other: RunnerChipOther)}
	<span class={cx("size-2 flex-none rounded-full", other.online ? "bg-ok" : "bg-danger")} aria-label={other.online ? "Online" : "Offline"} role="img"></span>
	<span class="min-w-0 flex-1 truncate font-mono">{other.name}</span>
	{#if other.detail}<span class="flex-none text-fg-muted">{other.detail}</span>{/if}
{/snippet}

{#snippet card()}
	<div class="flex flex-col gap-3 p-1" data-runner-card={kind}>
		<div class="flex items-start gap-3">
			<span class={cx("grid size-10 flex-none place-items-center rounded-control", TONE[tone])}><Icon name="server" size={20} /></span>
			<div class="min-w-0 flex-1">
				<p class="m-0 truncate font-mono font-semibold text-fg">{name}</p>
				{#if since}<p class={cx("m-0 text-small", SINCE[tone])}>{since}</p>{/if}
			</div>
		</div>
		{#if readOnly}
			<p class={cx("m-0 flex items-center gap-2 rounded-control px-2.5 py-1.5 text-small font-medium", TONE[tone])} data-runner-readonly>
				<Icon name="lock" size={14} class="flex-none" />{kind === "offline" ? "Read-only until the runner is back" : "Read-only until the connection recovers"}
			</p>
		{/if}
		{#if explanation}<p class="m-0 text-small text-fg-muted">{explanation}</p>{/if}
		{#if meters.length}
			<div class="flex flex-col gap-2.5" data-runner-meters>
				{#each meters as meter (meter.label)}
					<div class="flex flex-col gap-1 text-small">
						<span class="flex items-center justify-between gap-2"><span class="text-fg-muted">{meter.label}</span><span class="text-fg">{meter.value}</span></span>
						<span class="h-1.5 overflow-hidden rounded-full bg-surface-active" role="meter" aria-label={meter.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(meter.percent)}>
							<span class={cx("block h-full rounded-full", fill(meter.percent))} style="width:{Math.min(100, Math.max(0, meter.percent))}%"></span>
						</span>
					</div>
				{/each}
			</div>
		{/if}
		{#if facts.length}
			<dl class={cx("m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-small", meters.length > 0 && "border-t border-line pt-3")}>
				{#each facts as fact (fact.label)}<dt class="text-fg-muted">{fact.label}</dt><dd class="m-0 text-right text-fg">{fact.value}</dd>{/each}
			</dl>
		{/if}
		{#if settingsHref || onmove || onretry || connectHref}
			<div class="flex flex-wrap gap-2">
				{#if settingsHref}<Button variant="secondary" size="md" href={settingsHref} onclick={() => ontoggle(false)}><Icon name="gear" size={16} />Runner settings</Button>{/if}
				{#if onmove}<Button variant="secondary" size="md" onclick={() => (ontoggle(false), onmove())}><Icon name="server" size={16} />{phone ? "Move" : "Move workspace…"}</Button>{/if}
				{#if connectHref}<Button variant="secondary" size="md" href={connectHref} onclick={() => ontoggle(false)}><Icon name="plus" size={16} />Connect a runner</Button>{/if}
				{#if onretry}<Button variant={kind === "offline" ? "primary" : "secondary"} size="md" loading={retrying} onclick={onretry}><Icon name="refresh" size={16} />Check again</Button>{/if}
			</div>
		{/if}
		{#if others.length || allHref}
			<div class="flex flex-col gap-0.5 border-t border-line pt-3" data-runner-others>
				{#if others.length}<p class="m-0 px-1 pb-1 text-small font-semibold text-fg-muted">{othersLabel}</p>{/if}
				{#each others as other (other.id)}
					{#if other.href}
						<a href={other.href} class="flex min-h-8 items-center gap-2 rounded-control px-1 text-small text-fg no-underline hover:bg-surface-hover max-sm:min-h-11" data-runner-other={other.id} data-online={other.online} onclick={() => ontoggle(false)}>{@render otherRow(other)}</a>
					{:else}
						<div class="flex min-h-8 items-center gap-2 px-1 text-small text-fg max-sm:min-h-11" data-runner-other={other.id} data-online={other.online}>{@render otherRow(other)}</div>
					{/if}
				{/each}
				{#if allHref}<a href={allHref} class="flex min-h-6 items-center px-1 pt-1 text-small font-medium text-accent-text no-underline hover:underline max-sm:min-h-11" data-runner-all onclick={() => ontoggle(false)}>All runners →</a>{/if}
			</div>
		{/if}
	</div>
{/snippet}

{#if embedded}
	{@render card()}
{:else if phone}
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
		<!-- The read-only badge says what matters most; "changes are kept" is in the sheet it opens. -->
		<span class="min-w-0 flex-1 truncate">{label}{#if detail}<span class="font-normal">{` · ${detail}`}</span>{/if}</span>
		{#if readOnly}<span class="flex flex-none items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-small font-semibold" data-runner-readonly><Icon name="lock" size={12} />Read-only</span>{/if}
		<Icon name="chevron-right" size={16} class="flex-none" />
	</button>
	{#if open}
		<Sheet title={LONG[kind]} placement="bottom" onclose={() => ontoggle(false)} data={{ "data-runner-sheet": kind }}>
			<div class="px-4 pb-4">{@render card()}</div>
		</Sheet>
	{/if}
{:else}
	<button
		bind:this={anchor}
		type="button"
		class={cx(
			"inline-flex h-8 min-w-0 max-w-full items-center gap-2 rounded-full border px-3 text-small transition-colors duration-150",
			tone === "ok" ? (open ? "bg-surface-active" : "hover:bg-surface-hover") : TONE[tone],
			tone === "ok" && !open ? "border-line" : BORDER[tone],
		)}
		aria-haspopup="dialog"
		aria-expanded={open}
		aria-label="{name}{word ? `, ${word.toLowerCase()}` : ''}{detail ? ` ${detail}` : ''}{readOnly ? ', read-only' : ''}"
		data-tip={tip}
		data-runner-chip={kind}
		onclick={() => ontoggle(!open)}
	>
		<span class={cx("size-2 flex-none rounded-full", DOT[tone])} aria-hidden="true"></span>
		<Icon name="server" size={14} class="flex-none" />
		<span class="truncate font-mono">{name}</span>
		{#if word}<span class="flex-none font-semibold">{word}{detail ? ` · ${detail}` : ""}</span>{/if}
		{#if readOnly}<span class="flex flex-none items-center gap-1 rounded-full bg-surface px-2 py-0.5 font-semibold" data-runner-readonly><Icon name="lock" size={12} />Read-only</span>{/if}
	</button>
	{#if open}
		<Popover {anchor} placement="bottom-start" width={376} padding={12} gap={8} label={name} onclose={() => ontoggle(false)}>
			{@render card()}
		</Popover>
	{/if}
{/if}
