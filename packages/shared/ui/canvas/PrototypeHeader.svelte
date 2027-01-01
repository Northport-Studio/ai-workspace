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
	import MenuDivider from "../controls/MenuDivider.svelte";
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
		/** Open comments on the round, said beside the name: "10 open comments". */
		comments?: number;
		/** "Compare with today": the screens beside the capture of the page as it is today. Absent: the round has no capture. */
		oncompare?: () => void;
	}

	let { title, subtitle, short, round, rounds, making = null, stage = null, usedIn, insertLabel = "Insert into a doc", canEdit = true, phone = false, onround, onused, oninsert, onstart, oncompose, composeLabel = "New project", onspec, onrefine, refineLabel = "Refine", refining = false, onfiles, ondelete, comments, oncompare }: Props = $props();

	let menu = $state<HTMLElement | null>(null);
	/** "More prototype actions": what the head keeps out of its row. */
	let more = $state<HTMLElement | null>(null);
	const hasMore = $derived(!!onfiles || (canEdit && (!!oninsert || !!onstart || !!onspec || !!ondelete)));
	const pick = (run?: () => void) => ((more = null), run?.());
	const at = $derived(rounds.indexOf(round));
	const last = $derived(rounds.at(-1) ?? round);
	const ICON = { doc: "file-text", spec: "file-text", project: "layers" } as const;
	/** A project's chip, tinted in its tone so it reads apart from a doc. */
	const TINT = { ok: "border-ok bg-ok-bg text-ok-text", warn: "border-warn bg-warn-bg text-warn-text", danger: "border-danger bg-danger-bg text-danger-text", info: "border-info bg-info-bg text-info-text", neutral: "border-line bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg" } as const;
</script>

{#snippet switcher()}
	<div class="flex flex-none items-center gap-0.5" data-round-switcher>
		{#if !phone}<IconButton label="Previous round" disabled={at <= 0} onclick={() => onround(rounds[at - 1]!)}><Icon name="chevron-left" size={16} /></IconButton>{/if}
		<button type="button" class={["inline-flex items-center gap-2 rounded-(--r-2) border border-line-strong bg-(--panel) px-3 text-(length:--text-sm)/(--lh) font-medium text-fg hover:bg-(--hover)", phone ? "h-8" : "h-9"]} aria-haspopup="menu" aria-expanded={!!menu} data-round={round} onclick={(event) => (menu = menu ? null : (event.currentTarget as HTMLElement))}>
			{#if making === round}<Icon name="loader-circle" size={14} class="animate-spin text-(--text-2)" />{:else}<Icon name="history" size={14} class="text-(--text-2)" />{/if}
			Round {round}<span class="font-normal text-(--text-2)">of {last}</span><Icon name="chevron-down" size={14} class="text-(--text-2)" />
		</button>
		{#if !phone}<IconButton label="Next round" disabled={at < 0 || at >= rounds.length - 1} onclick={() => onround(rounds[at + 1]!)}><Icon name="chevron-right" size={16} /></IconButton>{/if}
	</div>
{/snippet}

{#snippet stageDetail()}
	{#if stage?.detail}
		{#if stage.target && onused}
			{@const target = stage.target}
			<button type="button" class="min-w-0 truncate border-none bg-transparent p-0 text-left text-(length:--text-sm)/(--lh) text-fg hover:underline" title={stage.detail} data-stage-open onclick={() => onused(target)}>{stage.detail}</button>
		{:else}
			<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)" title={stage.detail}>{stage.detail}</span>
		{/if}
	{/if}
{/snippet}

{#if phone}
	<div class="flex items-center gap-2 px-3 py-2" data-prototype-header>
		{@render switcher()}
		{#if stage}<span class="flex flex-none" data-prototype-stage={stage.label}><Status label={stage.label} tone={stage.tone} title={stage.detail} /></span>{/if}
		<span class="min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{short ?? subtitle}</span>
		{#if canEdit && oninsert}<IconButton label={insertLabel} size={36} onclick={oninsert}><Icon name="plus" size={16} /></IconButton>{/if}
		{#if canEdit && oncompose}<IconButton label={composeLabel} size={36} onclick={oncompose}><Icon name="play" size={16} /></IconButton>{/if}
		{#if canEdit && onstart}<IconButton label="New project" size={36} onclick={onstart}><Icon name="play" size={16} /></IconButton>{/if}
		{#if oncompare}<span class="inline-flex" data-prototype-compare><IconButton label="Compare with today" size={36} onclick={oncompare}><Icon name="eye" size={16} /></IconButton></span>{/if}
		{#if canEdit && onrefine}<IconButton label={refineLabel} size={36} disabled={refining} onclick={onrefine}><Icon name="refresh-cw" size={16} /></IconButton>{/if}
		{#if onfiles}<IconButton label="Files" size={36} onclick={onfiles}><Icon name="folder" size={16} /></IconButton>{/if}
		{#if canEdit && ondelete}<IconButton label="Delete prototype" size={36} onclick={ondelete}><Icon name="trash-2" size={16} /></IconButton>{/if}
	</div>
{:else}
	<div class="flex flex-col gap-2" data-prototype-header>
		<!-- The page head: the name and its open comments, then the round, the next step and the rest under More. -->
		<div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
			<h1 class="m-0 min-w-0 truncate text-h2 font-bold" data-prototype-title>{title}</h1>
			{#if stage}<span class="flex flex-none" data-prototype-stage={stage.label}><Status label={stage.label} tone={stage.tone} title={stage.detail} /></span>{/if}
			{#if comments !== undefined}
				<span class="inline-flex flex-none items-center gap-2 text-(length:--text-sm)/(--lh) text-(--text-2)" data-prototype-comments={comments}><Icon name="message-square" size={16} />{comments === 0 ? "No open comments" : comments === 1 ? "1 open comment" : `${comments} open comments`}</span>
			{/if}
			<span class="flex-1"></span>
			<span class="flex flex-none flex-wrap items-center gap-2">
				{@render switcher()}
				{#if oncompare}<span class="inline-flex" data-prototype-compare><Button variant="secondary" onclick={oncompare}><Icon name="eye" size={16} />Compare with today</Button></span>{/if}
				{#if canEdit}
					{#if oncompose}<span class="inline-flex" data-start-work><Button variant={onrefine ? "secondary" : "primary"} onclick={oncompose}><Icon name="layers" size={16} />{composeLabel}</Button></span>{/if}
					{#if onrefine}<span class="inline-flex" data-prototype-refine><Button variant="primary" loading={refining} label={refineLabel} onclick={onrefine}>Refine with comments</Button></span>{/if}
				{/if}
				{#if hasMore}<IconButton label="More prototype actions" variant="outline" size={36} haspopup="menu" expanded={!!more} onclick={(event) => (more = more ? null : (event.currentTarget as HTMLElement))}><Icon name="ellipsis" size={16} /></IconButton>{/if}
			</span>
		</div>
		<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)" data-prototype-subtitle title={subtitle}>{subtitle}</span>
		{#if stage?.detail}<span class="flex min-w-0" data-prototype-stage-detail>{@render stageDetail()}</span>{/if}
		<div class="flex min-w-0 flex-wrap items-center gap-2">
			<span class="flex min-w-0 flex-1 items-center gap-2 overflow-hidden whitespace-nowrap text-(length:--text-sm)/(--lh) text-(--text-2)" data-used-in>
				{#if usedIn.length}
					Used in
					{#each usedIn as used (used.id)}
						<button type="button" class={["inline-flex h-7 min-w-0 max-w-[180px] flex-none items-center gap-1.5 rounded-(--r-2) border px-2 text-(length:--text-sm)/(--lh)", used.kind === "project" ? TINT[used.tone ?? "info"] : "border-line bg-transparent text-(--text-2) hover:bg-(--hover) hover:text-fg"]} data-used={used.kind} data-used-tone={used.kind === "project" ? (used.tone ?? "info") : undefined} onclick={() => onused?.(used.id)}>
							<Icon name={ICON[used.kind]} size={14} class="flex-none" /><span class="truncate">{used.label}</span>
						</button>
					{/each}
				{:else}
					Not used in a doc yet
				{/if}
			</span>
		</div>
	</div>
{/if}

{#if more}
	<Menu anchor={more} placement="bottom-end" width={240} label="More prototype actions" onclose={() => (more = null)}>
		{#if canEdit && oninsert}<MenuItem onselect={() => pick(oninsert)}><span data-prototype-command="insert" title={insertLabel}>{insertLabel}</span></MenuItem>{/if}
		{#if canEdit && onspec}<MenuItem onselect={() => pick(onspec)}><span data-prototype-command="spec">Write spec</span></MenuItem>{/if}
		{#if canEdit && onstart}<MenuItem onselect={() => pick(onstart)}><span data-prototype-command="start">New project</span></MenuItem>{/if}
		{#if onfiles}<MenuItem onselect={() => pick(onfiles)}><span data-prototype-command="files">Files</span></MenuItem>{/if}
		{#if canEdit && ondelete}<MenuDivider /><MenuItem tone="danger" onselect={() => pick(ondelete)}><span data-prototype-command="delete">Delete…</span></MenuItem>{/if}
	</Menu>
{/if}

{#if menu}
	<Menu anchor={menu} placement="bottom-end" width={200} label="Rounds" onclose={() => (menu = null)}>
		{#each [...rounds].reverse() as n (n)}
			<MenuItem checked={n === round} onselect={() => ((menu = null), onround(n))}>Round {n}{n === making ? " · in the making" : n === last ? " · newest" : ""}</MenuItem>
		{/each}
	</Menu>
{/if}
