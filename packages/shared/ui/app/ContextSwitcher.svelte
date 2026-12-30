<script lang="ts" module>
	import type { NavMenuAction, NavMenuItem } from "./NavMenu.svelte";

	/** One organisation in the switcher's left column. */
	export interface ContextOrg {
		id: string;
		name: string;
		href: string;
		/** "Admin · 6 workspaces". */
		detail?: string;
		current?: boolean;
	}

	export type { NavMenuAction as ContextAction, NavMenuItem as ContextWorkspace };
</script>

<script lang="ts">
	import type { Snippet } from "svelte";
	import { tick } from "svelte";
	import type { IconName } from "../icons.ts";
	import { portal } from "../anchor.ts";
	import Avatar from "../Avatar.svelte";
	import { floating } from "../controls/floating.ts";
	import { cx } from "../cx.ts";
	import Dot from "../Dot.svelte";
	import Icon from "../Icon.svelte";
	import Logo from "../Logo.svelte";
	import Spinner from "../Spinner.svelte";
	import Status from "../Status.svelte";
	import Sheet from "./Sheet.svelte";

	interface Props {
		/**
		 * Which level the button switches. A breadcrumb segment of the top bar switches one level: `"org"` lists the
		 * organisations, `"workspace"` this organisation's workspaces. `"both"` (a phone) is one button and one sheet for the two.
		 */
		part?: "both" | "org" | "workspace";
		/** An `"org"` segment that names a place instead of the organisation: "Instance admin", with its icon. */
		title?: { label: string; icon: IconName };
		/** The organisation you are in; its tile leads the button. */
		org: { id: string; name: string };
		/** The open workspace's name; "All workspaces" on the organisation's own pages. */
		workspace: string;
		/** The organisation's home is the page shown: an olive underline and `aria-current`. */
		current?: boolean;
		open: boolean;
		ontoggle: (open: boolean) => void;
		orgs: ContextOrg[];
		/** Under the organisations: New organisation, Organisation settings. */
		orgActions?: NavMenuAction[];
		workspaces: NavMenuItem[];
		/** Where "All workspaces" goes (the previewed organisation's home while one is previewed). */
		allHref: string;
		/** The organisation whose workspaces show at the right instead of yours (hovered, not opened); `workspaces` are then its. */
		preview?: string | null;
		/** An organisation was hovered or focused in the panel: show its workspaces without going there. */
		onpreview?: (org: ContextOrg) => void;
		/** Under the workspaces: New workspace, Workspace settings, Repositories. A phone has the first two as buttons at the foot of its sheet, the rest as rows. */
		actions?: NavMenuAction[];
		query: string;
		onquery: (query: string) => void;
		onaction?: (action: NavMenuAction) => void;
		loading?: boolean;
		/** A phone: a two-line button and a full-screen sheet instead of the panel. */
		phone?: boolean;
		/** Under the workspaces, in the panel and the phone's sheet: the workspace's runner. */
		more?: Snippet<[close: () => void]>;
		/** The sidebar's button: the logo and the workspace's name, with a status dot. */
		sidebar?: { dot?: "ok" | "warn" | "danger"; dotLabel?: string };
		class?: string;
	}

	let { sidebar, part = "both", title, org, workspace, current = false, open, ontoggle, orgs, orgActions = [], workspaces, allHref, preview = null, onpreview, actions = [], query, onquery, onaction, loading = false, phone = false, more, class: klass = "" }: Props = $props();

	const uid = $props.id();
	const showOrgs = $derived(part !== "workspace");
	const showWorkspaces = $derived(part !== "org");
	/** What the button's name and the search field say, by the level it switches. */
	const buttonLabel = $derived(part === "org" ? `${title?.label ?? org.name}, switch organisation` : part === "workspace" ? `${workspace}, switch workspace` : `${org.name} / ${workspace}, switch organisation or workspace`);
	const searchLabel = $derived(part === "org" ? "Find an organisation" : part === "workspace" ? "Find a workspace" : "Find a workspace or organisation");
	let trigger = $state<HTMLButtonElement | null>(null);
	let panel = $state<HTMLDivElement | null>(null);
	let search = $state<HTMLInputElement | null>(null);

	$effect(() => {
		if (!open || phone) return;
		void tick().then(() => search?.focus());
	});

	function close(focusTrigger = true) {
		ontoggle(false);
		if (focusTrigger) trigger?.focus();
	}

	/** Where each stop comes in the arrow keys' order: the search field, the workspaces, their actions, then the organisations. */
	const rank = (el: HTMLElement) => (el.tagName === "INPUT" ? 0 : el.hasAttribute("data-nav-item") ? 1 : el.closest("[data-context-orgs]") ? 3 : 2);

	/** Arrow keys, Home and End move through the panel; `/` goes back to the search field. */
	function keydown(event: KeyboardEvent) {
		if (!panel) return;
		const stops = [...panel.querySelectorAll<HTMLElement>("[data-nav-stop]")].map((el, i) => ({ el, i })).sort((a, b) => rank(a.el) - rank(b.el) || a.i - b.i).map(({ el }) => el);
		const at = stops.indexOf(document.activeElement as HTMLElement);
		const step = (delta: number) => {
			event.preventDefault();
			const next = at === -1 ? (delta > 0 ? 0 : stops.length - 1) : Math.min(stops.length - 1, Math.max(0, at + delta));
			stops[next]?.focus();
		};
		if (event.key === "ArrowDown") step(1);
		else if (event.key === "ArrowUp") step(-1);
		else if (event.key === "Home" && at > 0) step(-at);
		else if (event.key === "End" && at > -1) step(stops.length - 1 - at);
		else if (event.key === "/" && document.activeElement !== search) {
			event.preventDefault();
			search?.focus();
		}
	}

	function act(action: NavMenuAction) {
		onaction?.(action);
		close(false);
	}

	const currentOrg = $derived(orgs.find((o) => o.current));
	/** The organisation whose workspaces are shown: the previewed one, else yours. */
	const shownOrg = $derived((preview ? orgs.find((o) => o.id === preview) : null) ?? currentOrg);
	const previewing = $derived(!!shownOrg && shownOrg.id === preview && !shownOrg.current);

	// A pointer that only crosses an organisation on its way to the workspaces does not switch the list: it has to rest a moment.
	const HOVER_MS = 120;
	let hover: ReturnType<typeof setTimeout> | null = null;
	function hoverOrg(item: ContextOrg) {
		leaveOrg();
		hover = setTimeout(() => {
			hover = null;
			onpreview?.(item);
		}, HOVER_MS);
	}
	function leaveOrg() {
		if (hover) clearTimeout(hover);
		hover = null;
	}
	$effect(() => {
		if (!open) leaveOrg();
		return leaveOrg;
	});
</script>

<button
	bind:this={trigger}
	type="button"
	class={cx(
		"relative inline-flex min-w-0 items-center gap-2 rounded-(--r-2) border text-(length:--text-md)/(--lh) transition-colors duration-150",
		sidebar ? (phone ? "h-11 w-full px-2" : "h-9 w-full px-2") : phone ? "h-11 px-1.5" : "h-10 px-2",
		open ? "border-line-strong bg-(--press)" : "border-transparent hover:bg-(--hover)",
		current && "after:absolute after:inset-x-2 after:-bottom-2 after:h-0.5 after:bg-accent-text",
		klass,
	)}
	aria-haspopup="dialog"
	aria-expanded={open}
	aria-controls={open && !phone ? `${uid}-panel` : undefined}
	aria-current={current ? "page" : undefined}
	aria-label={buttonLabel}
	data-context-switcher={part === "org" ? undefined : ""}
	data-tip={sidebar ? "Switch workspace" : undefined}
	data-org-switcher={part === "org" ? (title ? "admin" : "") : undefined}
	onclick={() => ontoggle(!open)}
>
	{#if sidebar}
		<Logo markOnly size={22} />
		<span class="min-w-0 flex-1 truncate text-left text-(length:--text-md)/(--lh) font-bold text-fg">{workspace}</span>
		{#if sidebar.dot}<Dot tone={sidebar.dot} label={sidebar.dotLabel} data-runner-dot={sidebar.dot} />{/if}
	{:else if part === "org" && title}
		<Icon name={title.icon} size={16} class="flex-none text-(--text-2)" />
		<span class="min-w-0 truncate font-semibold text-fg">{title.label}</span>
	{:else if part === "org"}
		<Avatar name={org.name} seed={org.id} size={24} square letters={1} />
		<span class="min-w-0 truncate text-(--text-2)">{org.name}</span>
	{:else if part === "workspace"}
		<span class="min-w-0 truncate font-semibold text-fg">{workspace}</span>
	{:else}
	<Avatar name={org.name} seed={org.id} size={phone ? 28 : 24} square letters={1} />
	{/if}
	{#if part !== "both" || sidebar}
		<!-- A breadcrumb segment, or the sidebar's button: its name is above. -->
	{:else if phone}
		<span class="flex min-w-0 flex-col items-start text-left leading-tight">
			<span class="max-w-full truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{org.name}</span>
			<span class="max-w-full truncate font-semibold text-fg">{workspace}</span>
		</span>
	{:else}
		<span class="min-w-0 truncate text-(--text-2)">{org.name}</span>
		<span class="flex-none text-(--text-2)" aria-hidden="true">/</span>
		<span class="min-w-0 truncate font-medium text-fg">{workspace}</span>
	{/if}
	<Icon name="chevron-down" size={16} class="flex-none text-(--text-2)" />
</button>

{#snippet searchField()}
	<label data-field="box" class="flex h-10 items-center gap-2 rounded-(--r-2) border border-(--text-3) bg-(--panel) px-3">
		<Icon name="search" size={16} class="flex-none text-(--text-2)" />
		<span class="sr-only">{searchLabel}</span>
		<input
			bind:this={search}
			type="search"
			class="min-w-0 flex-1 border-none bg-transparent text-(length:--text-md)/(--lh) text-fg outline-none! placeholder:text-(--text-2)"
			placeholder={searchLabel}
			value={query}
			oninput={(e) => onquery(e.currentTarget.value)}
			data-nav-stop
		/>
		{#if !phone}<kbd class="flex-none rounded-(--r-2) border border-line-strong px-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)" aria-hidden="true">/</kbd>{/if}
	</label>
{/snippet}

{#snippet workspaceCard(item: NavMenuItem)}
	<a
		href={item.href}
		class={cx(
			"flex min-h-14 min-w-0 flex-col justify-center gap-0.5 rounded-(--r-2) px-3 py-2 text-(length:--text-md)/(--lh) text-fg no-underline transition-colors duration-150",
			item.current ? "bg-(--press)" : phone ? "hover:bg-(--hover)" : "bg-bg-subtle hover:bg-(--hover)",
		)}
		aria-current={item.current ? "page" : undefined}
		data-nav-stop
		data-nav-item={item.id}
		onclick={() => close(false)}
	>
		<span class="flex min-w-0 items-center gap-2">
			<span class="min-w-0 flex-1 truncate font-medium">{item.name}</span>
			{#if item.current}
				{#if phone}<Icon name="check" size={16} class="flex-none text-fg" />{:else}<span class="flex-none text-(length:--text-sm)/(--lh) font-medium text-fg">Open</span>{/if}
			{:else if item.status}<Status label={item.status.label} tone={item.status.tone} />{/if}
		</span>
		{#if item.detail}<span class="min-w-0 truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{item.detail}</span>{/if}
		{#if item.meta}<span class={cx("flex min-w-0 items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)", item.mono && "font-mono")}><Icon name="server" size={14} class="flex-none" /><span class="truncate">{item.meta}</span></span>{/if}
	</a>
{/snippet}

{#snippet workspaceList()}
	{#if loading && workspaces.length === 0}
		<div class="flex items-center gap-2 px-2 py-4 text-(length:--text-sm)/(--lh) text-(--text-2)"><Spinner size={14} />Loading</div>
	{:else if workspaces.length === 0}
		<p class="m-0 px-2 py-4 text-(length:--text-sm)/(--lh) text-(--text-2)" data-nav-empty>{query ? "No workspaces match." : "No workspaces yet."}</p>
	{:else}
		<ul class={cx("m-0 grid list-none gap-1 p-0", phone ? "grid-cols-1" : "grid-cols-1 min-[560px]:grid-cols-2")} aria-labelledby="{uid}-ws">
			{#each workspaces as item (item.id)}
				<li class="min-w-0">{@render workspaceCard(item)}</li>
			{/each}
		</ul>
	{/if}
{/snippet}

{#snippet actionLink(action: NavMenuAction, klass: string, short = false)}
	{#if action.href}
		<a href={action.href} class={klass} data-nav-stop data-nav-action={action.id} onclick={() => act(action)}>
			{#if action.icon}<Icon name={action.icon} size={16} class="flex-none text-(--text-2)" />{/if}<span class="truncate">{short ? (action.short ?? action.label) : action.label}</span>
		</a>
	{:else}
		<button type="button" class={cx(klass, "border-none bg-transparent text-left")} data-nav-stop data-nav-action={action.id} onclick={() => act(action)}>
			{#if action.icon}<Icon name={action.icon} size={16} class="flex-none text-(--text-2)" />{/if}<span class="truncate">{short ? (action.short ?? action.label) : action.label}</span>
		</button>
	{/if}
{/snippet}

{#if open && !phone}
	<div
		bind:this={panel}
		use:portal
		use:floating={{ anchor: trigger, placement: "bottom-start", gap: 8, onoutside: (event) => !(event.target as Element | null)?.closest?.("[data-context-layer]") && close(false), onescape: () => close() }}
		id="{uid}-panel"
		role="dialog"
		aria-label={part === "org" ? "Switch organisation" : part === "workspace" ? "Switch workspace" : "Switch organisation or workspace"}
		tabindex="-1"
		class={cx(
			"z-[70] flex flex-col overflow-hidden rounded-(--r-3) border border-line bg-(--panel) text-fg shadow-overlay",
			part === "org" ? "max-h-[min(600px,calc(100dvh-80px))] w-[min(340px,calc(100vw-16px))]" : part === "workspace" ? "h-[min(520px,calc(100dvh-80px))] w-[min(580px,calc(100vw-16px))]" : "h-[min(520px,calc(100dvh-80px))] w-[min(760px,calc(100vw-16px))]",
		)}
		data-nav-panel={part === "org" ? "orgs" : "context"}
		onkeydown={keydown}
	>
		<div class="flex-none p-3 pb-2">{@render searchField()}</div>
		<div class="flex min-h-0 flex-1 border-t border-line max-[560px]:flex-col">
			{#if showOrgs}
			<div class={cx("flex flex-none flex-col gap-1 overflow-y-auto p-3", part === "org" ? "w-full" : "w-[240px] bg-bg-subtle max-[560px]:w-full")} data-context-orgs>
				<h3 class="m-0 px-2 pb-1 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Organisations</h3>
				{#each orgs as item (item.id)}
					<a
						href={item.href}
						class={cx("flex items-center gap-2.5 rounded-(--r-2) px-2 py-2 text-fg no-underline transition-colors duration-150", item.current ? "bg-(--press)" : previewing && item.id === shownOrg?.id ? "bg-(--hover)" : "hover:bg-(--hover)")}
						aria-current={item.current ? "page" : undefined}
						aria-controls="{uid}-ws-list"
						aria-expanded={item.id === shownOrg?.id}
						data-nav-stop
						data-nav-org={item.id}
						data-nav-preview={previewing && item.id === shownOrg?.id ? "" : undefined}
						onpointerenter={(e) => showWorkspaces && e.pointerType === "mouse" && hoverOrg(item)}
						onpointerleave={leaveOrg}
						onfocus={() => showWorkspaces && onpreview?.(item)}
						onclick={() => close(false)}
					>
						<Avatar name={item.name} seed={item.id} size={28} square letters={1} />
						<span class="flex min-w-0 flex-1 flex-col">
							<span class="truncate font-medium">{item.name}</span>
							{#if item.detail}<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{item.detail}</span>{/if}
						</span>
						{#if !showWorkspaces}{#if item.current}<Icon name="check" size={16} class="flex-none text-fg" />{/if}{:else if item.id === shownOrg?.id}<Icon name="chevron-right" size={16} class="flex-none text-(--text-2)" />{/if}
					</a>
				{/each}
				{#if orgActions.length}
					<span class="my-1 h-px flex-none bg-line" aria-hidden="true"></span>
					{#each orgActions as action (action.id)}
						{@render actionLink(action, "flex h-9 items-center gap-2 rounded-(--r-2) px-2 text-(length:--text-md)/(--lh) text-fg no-underline transition-colors duration-150 hover:bg-(--hover)")}
					{/each}
				{/if}
			</div>
			{/if}
			{#if showWorkspaces}
			<div id="{uid}-ws-list" class="flex min-h-0 min-w-0 flex-1 flex-col p-3" data-context-workspaces={shownOrg?.id ?? org.id}>
				<div class="flex flex-none items-center gap-2 px-2 pb-2">
					<h3 id="{uid}-ws" class="m-0 min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Workspaces in {shownOrg?.name ?? org.name}</h3>
					<a href={allHref} class="flex-none text-(length:--text-sm)/(--lh) font-medium text-accent-text no-underline hover:underline" data-nav-stop data-nav-action="all" onclick={() => close(false)}>All workspaces</a>
				</div>
				<div class="min-h-0 flex-1 overflow-y-auto" aria-busy={loading || undefined}>{@render workspaceList()}</div>
				{#if actions.length && !previewing}
					<div class="mt-3 flex flex-none flex-wrap items-center gap-1 border-t border-line px-1 pt-3">
						{#each actions as action (action.id)}
							{@render actionLink(action, "flex h-9 items-center gap-2 rounded-(--r-2) px-2 text-(length:--text-md)/(--lh) text-fg no-underline transition-colors duration-150 hover:bg-(--hover)")}
						{/each}
					</div>
				{/if}
			</div>
			{/if}
		</div>
		{#if more}<div class="max-h-[50vh] flex-none overflow-y-auto border-t border-line p-3" data-context-more>{@render more(() => close(false))}</div>{/if}
	</div>
{/if}

{#if open && phone}
	<Sheet title="Switch workspace" onclose={() => close()} data={{ "data-nav-panel": "context" }}>
		<div bind:this={panel} class="flex min-h-0 flex-1 flex-col overflow-y-auto" role="presentation" onkeydown={keydown}>
			<div class="flex flex-col gap-3 px-3 pt-3">
				{@render searchField()}
				<div class="flex flex-col gap-1.5">
					<h3 class="m-0 px-1 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Organisation</h3>
					<div class="-mx-3 flex gap-2 overflow-x-auto px-3 pb-1" data-context-orgs>
						{#each orgs as item (item.id)}
							<a
								href={item.href}
								class={cx("flex h-12 max-w-[220px] flex-none items-center gap-2 rounded-(--r-2) border px-2 text-fg no-underline", item.current ? "border-line-strong bg-(--press)" : "border-line hover:bg-(--hover)")}
								aria-current={item.current ? "page" : undefined}
								data-nav-stop
								data-nav-org={item.id}
								onclick={() => close(false)}
							>
								<Avatar name={item.name} seed={item.id} size={28} square letters={1} />
								<span class="flex min-w-0 flex-col leading-tight">
									<span class="truncate font-medium">{item.name}</span>
									{#if item.detail}<span class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{item.detail.split(" · ")[0]}</span>{/if}
								</span>
							</a>
						{/each}
					</div>
				</div>
			</div>
			<div class="mt-2 flex flex-col border-t border-line px-1 pt-2">
				<div class="flex items-center gap-2 px-3 pb-1">
					<h3 id="{uid}-ws" class="m-0 min-w-0 flex-1 truncate text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Workspaces in {currentOrg?.name ?? org.name}</h3>
					<a href={allHref} class="flex min-h-11 flex-none items-center text-(length:--text-sm)/(--lh) font-medium text-accent-text no-underline" data-nav-action="all" onclick={() => close(false)}>All</a>
				</div>
				<div aria-busy={loading || undefined}>{@render workspaceList()}</div>
			</div>
			{@render more?.(() => close(false))}
			{#if orgActions.length || actions.length > 2}
				<div class="mt-2 flex flex-col border-t border-line p-1 pt-2">
					{#each [...actions.slice(2), ...orgActions] as action (action.id)}
						{@render actionLink(action, "flex min-h-11 items-center gap-2 rounded-(--r-2) px-3 text-(length:--text-md)/(--lh) text-fg no-underline hover:bg-(--hover)")}
					{/each}
				</div>
			{/if}
		</div>
		{#if actions.length}
			<div class="flex flex-none gap-2 border-t border-line p-3">
				{#each actions.slice(0, 2) as action (action.id)}
					{@render actionLink(action, "flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-(--r-2) border border-line-strong bg-(--panel) px-3 text-(length:--text-md)/(--lh) font-medium text-fg no-underline hover:bg-(--hover)", true)}
				{/each}
			</div>
		{/if}
	</Sheet>
{/if}
