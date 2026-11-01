<script lang="ts" module>
	/** One canvas (a "sheet" in code) this person may open, as a tab. */
	export interface SheetTab {
		/** Null for the first sheet, the workspace canvas itself. */
		id: string | null;
		name: string;
		/** Rename and move are offered. */
		canEdit: boolean;
		/** Delete is offered. */
		canManage: boolean;
		/** An investigation's tab: a search icon before its name. */
		investigation?: boolean;
	}
</script>

<script lang="ts">
	import { Icon, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import { tick } from "svelte";

	interface Props {
		tabs: SheetTab[];
		/** The open sheet; undefined when no canvas is on screen (the files, a project's other views). */
		active?: string | null;
		/** "+" is offered: the person edits the workspace and its runner is there. */
		canCreate: boolean;
		/** The tab whose name is being typed (a new sheet starts so). */
		renaming?: string | null;
		onselect: (id: string | null) => void;
		oncreate: () => void;
		onrenamestart: (id: string) => void;
		onrename: (id: string, name: string | null) => void;
		onmove: (id: string, by: -1 | 1) => void;
		ondelete: (id: string) => void;
		/** "Access…": who may open the tab (offered to whoever may manage it). */
		onaccess?: (id: string) => void;
		/** Blocks on the open tab, shown on it. */
		count?: number;
		/** "Find on all canvases", at the right end. */
		onfind?: () => void;
		/** The open tab holds stats: its menu offers "Run all stats again". */
		onrunstats?: () => void;
		/** On the strip along the bottom of a canvas: sheets with the open one's line on top, menus opening upwards. */
		dock?: boolean;
	}

	let { tabs, active, canCreate, renaming = null, onselect, oncreate, onrenamestart, onrename, onmove, ondelete, onaccess, count, onfind, onrunstats, dock = false }: Props = $props();

	/** The tab whose menu is open, and the button it hangs from. */
	let menu = $state<{ id: string; anchor: HTMLElement } | null>(null);
	let input = $state<HTMLInputElement | null>(null);

	const others = $derived(tabs.filter((tab) => tab.id !== null));
	/** The first tab has no id: its menu (it only has one while it holds stats) is kept under this. */
	const FIRST = "first";
	const menuTab = $derived(menu ? tabs.find((tab) => (tab.id ?? FIRST) === menu!.id) : undefined);
	/** A tab has a menu when it can be renamed, moved or managed, or when it is the open one and holds stats. */
	const hasMenu = (tab: SheetTab) => (!!tab.id && (tab.canEdit || tab.canManage)) || (!!onrunstats && tab.id === active);
	const place = (id: string) => others.findIndex((tab) => tab.id === id);

	$effect(() => {
		if (!renaming) return;
		void tick().then(() => {
			input?.focus();
			input?.select();
		});
	});

	function keydown(event: KeyboardEvent, id: string) {
		if (event.key === "Enter") {
			event.preventDefault();
			onrename(id, (event.currentTarget as HTMLInputElement).value.trim() || null);
		} else if (event.key === "Escape") {
			event.preventDefault();
			onrename(id, null);
		}
	}

	/** A menu entry: the menu closes first, then the entry runs for the tab it was opened on. */
	function choose(run: (id: string) => void) {
		const id = menu?.id;
		menu = null;
		if (id) run(id);
	}

	/** The menu key or Shift+F10 on a tab opens its menu, as the pointer's button beside it does. */
	function tabKeydown(event: KeyboardEvent, id: string) {
		if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
		event.preventDefault();
		const anchor = (event.currentTarget as HTMLElement).closest<HTMLElement>("[data-sheet-tab]") ?? (event.currentTarget as HTMLElement);
		menu = menu?.id === id ? null : { id, anchor };
	}

	function openMenu(event: MouseEvent, id: string) {
		event.preventDefault();
		const anchor = (event.currentTarget as HTMLElement).closest<HTMLElement>("[data-sheet-tab]") ?? (event.currentTarget as HTMLElement);
		menu = menu?.id === id ? null : { id, anchor };
	}
</script>

<!-- The canvases as tabs, first in the row at the top of a canvas; the open one has an olive line under it. -->
<!-- On a canvas they are a strip along the bottom instead (`dock`), as sheets of a spreadsheet: the open one raised, its line on top. -->
<!-- The tab list holds only the tabs: "New canvas" and "Find" sit beside it. Each tab's menu button is for the pointer; the keyboard opens the same menu with the menu key or Shift+F10. -->
<div class={["flex h-full flex-none items-stretch gap-0.5", dock && "px-2"]} data-sheet-tabs data-sheet-tabs-dock={dock ? "" : undefined}>
	<div class="flex flex-none items-stretch gap-0.5" role="tablist" aria-label="Canvases">
		{#each tabs as tab (tab.id ?? "first")}
			{@const selected = tab.id === active}
			<div
				class={["group relative flex flex-none items-center gap-1.5 pl-3 text-body transition-colors duration-150", dock ? (selected ? "bg-surface font-medium text-fg before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-accent-text" : "font-medium text-fg-muted hover:bg-surface-hover hover:text-fg") : selected ? "font-semibold text-fg after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-accent-text" : "text-fg hover:bg-surface-hover", hasMenu(tab) ? "pr-1" : "pr-3"]}
				data-sheet-tab={tab.id ?? "first"}
				data-active={selected ? "" : undefined}
			>
				{#if tab.id && renaming === tab.id}
					<input
						bind:this={input}
						class="w-[140px] rounded-control border border-focus bg-surface px-2 py-0.5 text-body text-fg"
						value={tab.name}
						maxlength={60}
						aria-label="Tab name"
						onkeydown={(event) => keydown(event, tab.id!)}
						onblur={(event) => onrename(tab.id!, (event.currentTarget as HTMLInputElement).value.trim() || null)}
						data-sheet-rename
					/>
				{:else}
					<button
						type="button"
						role="tab"
						aria-selected={selected}
						class="flex h-full max-w-[240px] items-center gap-1.5 overflow-hidden whitespace-nowrap border-none bg-transparent p-0 text-inherit [font:inherit] max-sm:max-w-[170px]"
						title={tab.name.length > 24 ? tab.name : undefined}
						onclick={() => !selected && onselect(tab.id)}
						ondblclick={() => tab.id && tab.canEdit && onrenamestart(tab.id)}
						aria-haspopup={hasMenu(tab) ? "menu" : undefined}
						aria-keyshortcuts={hasMenu(tab) ? "Shift+F10" : undefined}
						oncontextmenu={(event) => hasMenu(tab) && openMenu(event, tab.id ?? FIRST)}
						onkeydown={(event) => hasMenu(tab) && tabKeydown(event, tab.id ?? FIRST)}
					>
						{#if tab.investigation}<span class="text-fg-muted" title="Research project" data-sheet-investigation><Icon name="search" size={14} label="Research project" /></span>{/if}
						{tab.name}
						{#if selected && count !== undefined}<span class="text-small font-normal text-fg-muted" data-sheet-count>{count}</span>{/if}
					</button>
					{#if hasMenu(tab)}
						<button
							type="button"
							class={["grid size-6 place-items-center rounded-control text-fg-muted hover:bg-surface-active hover:text-fg", selected || menu?.id === (tab.id ?? FIRST) ? "visible" : "invisible group-hover:visible [@media(hover:none)]:visible"]}
							aria-label={`Tab ${tab.name}: more`}
							aria-hidden="true"
							tabindex="-1"
							aria-haspopup="menu"
							aria-expanded={menu?.id === (tab.id ?? FIRST)}
							onclick={(event) => openMenu(event, tab.id ?? FIRST)}
							data-sheet-menu-button
						>
							<Icon name="chevron-down" size={16} />
						</button>
					{/if}
				{/if}
			</div>
		{/each}
	</div>
	{#if canCreate}
		<button type="button" class="my-2 grid w-8 flex-none place-items-center rounded-control border-none bg-transparent text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg" aria-label="New canvas" onclick={() => oncreate()} data-sheet-add>
			<Icon name="plus" size={16} />
		</button>
	{/if}
	{#if onfind}
		<span class="min-w-2 flex-1"></span>
		<button type="button" class="my-1.5 flex flex-none items-center gap-2 rounded-control px-3 text-body text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg" data-sheet-find onclick={() => onfind()}>
			<Icon name="search" size={16} />Find on all canvases
		</button>
	{/if}
</div>

{#if menu && menuTab && hasMenu(menuTab)}
	{@const manageable = !!menuTab.id && (menuTab.canEdit || menuTab.canManage)}
	<Menu anchor={menu?.anchor ?? null} placement={dock ? "top-start" : "bottom-start"} width={210} label={`Tab ${menuTab?.name ?? ""}`} onclose={() => (menu = null)}>
		{#if onrunstats && menuTab.id === active}
			<MenuItem onselect={() => ((menu = null), onrunstats())}><span data-sheet-command="run-stats">Run all stats again</span></MenuItem>
			{#if manageable}<MenuDivider />{/if}
		{/if}
		{#if manageable && menuTab?.canEdit}
			<MenuItem onselect={() => choose(onrenamestart)}><span data-sheet-command="rename">Rename</span></MenuItem>
			<MenuItem disabled={place(menuTab.id!) <= 0} onselect={() => choose((id) => onmove(id, -1))}><span data-sheet-command="left">Move left</span></MenuItem>
			<MenuItem disabled={place(menuTab.id!) >= others.length - 1} onselect={() => choose((id) => onmove(id, 1))}><span data-sheet-command="right">Move right</span></MenuItem>
		{/if}
		{#if manageable && menuTab?.canManage}
			{#if onaccess}<MenuItem onselect={() => choose(onaccess)}><span data-sheet-command="access">Access…</span></MenuItem>{/if}
			{#if menuTab.canEdit || onaccess}<MenuDivider />{/if}
			<MenuItem tone="danger" onselect={() => choose(ondelete)}><span data-sheet-command="delete">Delete…</span></MenuItem>
		{/if}
	</Menu>
{/if}
