<script lang="ts" module>
	/** Where a prototype is used: a doc that places it, its spec, the project made from it. */
	export interface PrototypeUsedIn {
		id: string;
		kind: "doc" | "spec" | "project";
		label: string;
		/** A project's chip is tinted in this tone (its status), so it reads apart from a doc. */
		tone?: "ok" | "warn" | "danger" | "info" | "neutral";
	}

	/** Where the prototype stands: "In review", "Making round 4", "Spec written", "In a project", "Done". */
	export interface PrototypeStage {
		label: string;
		tone: "ok" | "warn" | "danger" | "info" | "neutral";
		/** Said beside it: "Board rethink · PR #12 merged", "2 comments to send with Refine". */
		detail?: string;
		/** A `usedIn` id it opens when pressed (the project). */
		target?: string;
	}
</script>

<script lang="ts">
	/*
	 * The head of a prototype's page: its name, "Prototype · 4 of 6 screens kept · made from Launch and 3 images", where
	 * it stands ("In a project · Board rethink · Working"), the round switcher "‹ Round 24 of 24 ▾ ›", where it is used, and Insert into a doc, Start work and Write spec. On a
	 * phone the name is in the page's own header: one row with the round, what is kept, and the actions as icons.
	 */
	import Button from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import IconButton from "../IconButton.svelte";
	import Menu from "../controls/Menu.svelte";
	import MenuItem from "../controls/MenuItem.svelte";
	import Status from "../Status.svelte";

	interface Props {
		title: string;
		/** "Prototype · 4 of 6 screens kept · made from Launch and 3 images". */
		subtitle: string;
		/** On a phone: "4 of 6 kept · 4 comments". */
		short?: string;
		/** The round shown. */
		round: number;
		/** Every round there is, oldest first, the one being made included. */
		rounds: number[];
		/** The round being made, if one is. */
		making?: number | null;
		/** Where it stands. */
		stage?: PrototypeStage | null;
		usedIn: PrototypeUsedIn[];
		/** "Insert into Launch". */
		insertLabel?: string;
		canEdit?: boolean;
		phone?: boolean;
		onround: (round: number) => void;
		onused?: (id: string) => void;
		oninsert?: () => void;
		onstart?: () => void;
		/** "Start work" (or "Refine or start work"): opens the work composer with this prototype as a chip. */
		oncompose?: () => void;
		composeLabel?: string;
		onspec?: () => void;
		/** "Refine with N comments": the next round, from the open comments (a review opened over a board or in a project). */
		onrefine?: () => void;
		refineLabel?: string;
		/** A refine is being sent. */
		refining?: boolean;
		/** "Files": the round's folder. */
		onfiles?: () => void;
		/** "Delete": the page asks first. */
		ondelete?: () => void;
	}

	let { title, subtitle, short, round, rounds, making = null, stage = null, usedIn, insertLabel = "Insert into a doc", canEdit = true, phone = false, onround, onused, oninsert, onstart, oncompose, composeLabel = "New project", onspec, onrefine, refineLabel = "Refine", refining = false, onfiles, ondelete }: Props = $props();

	let menu = $state<HTMLElement | null>(null);
	const at = $derived(rounds.indexOf(round));
	const last = $derived(rounds.at(-1) ?? round);
	const ICON = { doc: "file-text", spec: "file-text", project: "layers" } as const;
	/** A project's chip, tinted in its tone so it reads apart from a doc. */
	const TINT = { ok: "border-ok bg-ok-bg text-ok-text", warn: "border-warn bg-warn-bg text-warn-text", danger: "border-danger bg-danger-bg text-danger-text", info: "border-info bg-info-bg text-info-text", neutral: "border-line bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg" } as const;
</script>

{#snippet switcher()}
	<div class="flex flex-none items-center gap-0.5" data-round-switcher>
		{#if !phone}<IconButton label="Previous round" disabled={at <= 0} onclick={() => onround(rounds[at - 1]!)}><Icon name="chevron-left" size={16} /></IconButton>{/if}
		<button type="button" class="inline-flex h-8 items-center gap-1.5 rounded-control border border-line-strong bg-surface px-2.5 text-small font-medium text-fg hover:bg-surface-hover" aria-haspopup="menu" data-round={round} onclick={(event) => (menu = event.currentTarget as HTMLElement)}>
			{#if making === round}<Icon name="loader" size={14} class="animate-spin text-fg-muted" />{:else}<Icon name="history" size={14} class="text-fg-muted" />{/if}
			Round {round}<span class="font-normal text-fg-muted">of {last}</span><Icon name="chevron-down" size={14} class="text-fg-muted" />
		</button>
		{#if !phone}<IconButton label="Next round" disabled={at < 0 || at >= rounds.length - 1} onclick={() => onround(rounds[at + 1]!)}><Icon name="chevron-right" size={16} /></IconButton>{/if}
	</div>
{/snippet}

{#snippet stageDetail()}
	{#if stage?.detail}
		{#if stage.target && onused}
			{@const target = stage.target}
			<button type="button" class="min-w-0 truncate border-none bg-transparent p-0 text-left text-small text-fg hover:underline" title={stage.detail} data-stage-open onclick={() => onused(target)}>{stage.detail}</button>
		{:else}
			<span class="min-w-0 truncate text-small text-fg-muted" title={stage.detail}>{stage.detail}</span>
		{/if}
	{/if}
{/snippet}

{#if phone}
	<div class="flex items-center gap-2 px-3 py-2" data-prototype-header>
		{@render switcher()}
		{#if stage}<span class="flex flex-none" data-prototype-stage={stage.label}><Status label={stage.label} tone={stage.tone} title={stage.detail} /></span>{/if}
		<span class="min-w-0 flex-1 truncate text-small text-fg-muted">{short ?? subtitle}</span>
		{#if canEdit && oninsert}<IconButton label={insertLabel} size={36} onclick={oninsert}><Icon name="plus" size={16} /></IconButton>{/if}
		{#if canEdit && oncompose}<IconButton label={composeLabel} size={36} onclick={oncompose}><Icon name="play" size={16} /></IconButton>{/if}
		{#if canEdit && onstart}<IconButton label="New project" size={36} onclick={onstart}><Icon name="play" size={16} /></IconButton>{/if}
		{#if canEdit && onrefine}<IconButton label={refineLabel} size={36} disabled={refining} onclick={onrefine}><Icon name="refresh" size={16} /></IconButton>{/if}
		{#if onfiles}<IconButton label="Files" size={36} onclick={onfiles}><Icon name="folder" size={16} /></IconButton>{/if}
		{#if canEdit && ondelete}<IconButton label="Delete prototype" size={36} onclick={ondelete}><Icon name="trash" size={16} /></IconButton>{/if}
	</div>
{:else}
	<div class="flex flex-col gap-3" data-prototype-header>
		<div class="flex min-w-0 items-center gap-3">
			<span class="grid size-9 flex-none place-items-center rounded-control border border-line bg-surface"><Icon name="grid" size={18} class="text-accent-text" /></span>
			<span class="flex min-w-0 flex-1 flex-col">
				<span class="flex min-w-0 items-center gap-2">
					<h1 class="m-0 min-w-0 truncate text-h3 font-bold" data-prototype-title>{title}</h1>
					{#if stage}<span class="flex flex-none" data-prototype-stage={stage.label}><Status label={stage.label} tone={stage.tone} title={stage.detail} /></span>{/if}
				</span>
				<span class="truncate text-small text-fg-muted" data-prototype-subtitle title={subtitle}>{subtitle}</span>
				{#if stage?.detail}<span class="flex min-w-0" data-prototype-stage-detail>{@render stageDetail()}</span>{/if}
			</span>
			{@render switcher()}
		</div>
		<div class="flex min-w-0 flex-wrap items-center gap-2">
			<span class="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden whitespace-nowrap text-small text-fg-muted" data-used-in>
				{#if usedIn.length}
					Used in
					{#each usedIn as used (used.id)}
						<button type="button" class={["inline-flex h-7 min-w-0 max-w-[180px] flex-none items-center gap-1.5 rounded-control border px-2 text-small", used.kind === "project" ? TINT[used.tone ?? "info"] : "border-line bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg"]} data-used={used.kind} data-used-tone={used.kind === "project" ? (used.tone ?? "info") : undefined} onclick={() => onused?.(used.id)}>
							<Icon name={ICON[used.kind]} size={14} class="flex-none" /><span class="truncate">{used.label}</span>
						</button>
					{/each}
				{:else}
					Not used in a doc yet
				{/if}
			</span>
			{#if onfiles}<Button size="sm" onclick={onfiles}><Icon name="folder" size={16} class="text-fg-muted" />Files</Button>{/if}
			{#if canEdit}
				{#if onrefine}<span class="inline-flex" data-prototype-refine><Button size="sm" variant="primary" loading={refining} onclick={onrefine}><Icon name="refresh" size={16} />{refineLabel}</Button></span>{/if}
				{#if oninsert}<Button size="sm" title={insertLabel} onclick={oninsert}><Icon name="plus" size={16} class="text-fg-muted" />Insert into a doc</Button>{/if}
				{#if oncompose}<span class="inline-flex" data-start-work><Button size="sm" variant="primary" onclick={oncompose}><Icon name="play" size={16} />{composeLabel}</Button></span>{/if}
				{#if onstart}<Button size="sm" onclick={onstart}><Icon name="play" size={16} class="text-fg-muted" />New project</Button>{/if}
				{#if onspec}<Button size="sm" onclick={onspec}><Icon name="file-text" size={16} class="text-fg-muted" />Write spec</Button>{/if}
				{#if ondelete}<Button size="sm" onclick={ondelete}><Icon name="trash" size={16} class="text-fg-muted" />Delete</Button>{/if}
			{/if}
		</div>
	</div>
{/if}

{#if menu}
	<Menu anchor={menu} placement="bottom-end" width={200} label="Rounds" onclose={() => (menu = null)}>
		{#each [...rounds].reverse() as n (n)}
			<MenuItem checked={n === round} onselect={() => ((menu = null), onround(n))}>Round {n}{n === making ? " · in the making" : n === last ? " · newest" : ""}</MenuItem>
		{/each}
	</Menu>
{/if}
