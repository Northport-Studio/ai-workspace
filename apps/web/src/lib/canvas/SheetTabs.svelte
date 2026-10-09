<script lang="ts" module>
	/** One tab: a sheet of the workspace canvas this person may open. */
	export interface SheetTab {
		/** Null for the first sheet, the workspace canvas itself. */
		id: string | null;
		name: string;
		restricted: boolean;
		/** Rename and move are offered. */
		canEdit: boolean;
		/** Access and delete are offered. */
		canManage: boolean;
	}
</script>

<script lang="ts">
	import { Icon, Menu, MenuDivider, MenuItem } from "@yard/shared/ui";
	import { tick } from "svelte";

	interface Props {
		tabs: SheetTab[];
		/** The open sheet; undefined when no board is on screen (the files, a project's other views). */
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
		onaccess: (id: string) => void;
		ondelete: (id: string) => void;
		/** Blocks on the open board, shown on its tab. */
		count?: number;
		/** "Find on all boards", at the right end. */
		onfind?: () => void;
	}

	let { tabs, active, canCreate, renaming = null, onselect, oncreate, onrenamestart, onrename, onmove, onaccess, ondelete, count, onfind }: Props = $props();

	/** The tab whose menu is open, and the button it hangs from. */
	let menu = $state<{ id: string; anchor: HTMLElement } | null>(null);
	let input = $state<HTMLInputElement | null>(null);

	const others = $derived(tabs.filter((tab) => tab.id !== null));
	const menuTab = $derived(menu ? tabs.find((tab) => tab.id === menu!.id) : undefined);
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

<!-- Like a spreadsheet's sheets: the boards of the workspace, on the left of the bottom bar; the open one has an orange line on top. -->
<!-- The tab list holds only the tabs: "New board" and "Find" sit beside it. Each tab's menu button is for the pointer; the keyboard opens the same menu with the menu key or Shift+F10. -->
<div class="flex h-full flex-none items-stretch gap-0.5 px-2" data-sheet-tabs>
	<div class="flex flex-none items-stretch gap-0.5" role="tablist" aria-label="Boards">
		{#each tabs as tab (tab.id ?? "first")}
			{@const selected = tab.id === active}
			<div
				class={["group relative flex flex-none items-center gap-1.5 pl-3 text-body font-medium transition-colors duration-150", selected ? "bg-surface text-fg before:absolute before:inset-x-0 before:top-0 before:h-0.5 before:bg-accent" : "text-fg-muted hover:bg-surface-hover hover:text-fg", tab.id && (tab.canEdit || tab.canManage) ? "pr-1" : "pr-3"]}
				data-sheet-tab={tab.id ?? "first"}
				data-active={selected ? "" : undefined}
			>
				{#if tab.id && renaming === tab.id}
					<input
						bind:this={input}
						class="w-[140px] rounded-control border border-focus bg-surface px-2 py-0.5 text-body text-fg"
						value={tab.name}
						maxlength={60}
						aria-label="Board name"
						onkeydown={(event) => keydown(event, tab.id!)}
						onblur={(event) => onrename(tab.id!, (event.currentTarget as HTMLInputElement).value.trim() || null)}
						data-sheet-rename
					/>
				{:else}
					<button
						type="button"
						role="tab"
						aria-selected={selected}
						class="flex items-center gap-1.5 whitespace-nowrap py-[3px]"
						onclick={() => !selected && onselect(tab.id)}
						ondblclick={() => tab.id && tab.canEdit && onrenamestart(tab.id)}
						aria-haspopup={tab.id && (tab.canEdit || tab.canManage) ? "menu" : undefined}
						aria-keyshortcuts={tab.id && (tab.canEdit || tab.canManage) ? "Shift+F10" : undefined}
						oncontextmenu={(event) => tab.id && (tab.canEdit || tab.canManage) && openMenu(event, tab.id)}
						onkeydown={(event) => tab.id && (tab.canEdit || tab.canManage) && tabKeydown(event, tab.id)}
					>
						{#if tab.restricted}<span class="text-fg-muted" title="Only some people can open this board" data-sheet-locked><Icon name="lock" size={14} label="Private" /></span>{/if}
						{tab.name}
						{#if selected && count !== undefined}<span class="text-small font-normal text-fg-muted" data-sheet-count>{count}</span>{/if}
					</button>
					{#if tab.id && (tab.canEdit || tab.canManage)}
						<button
							type="button"
							class={["grid size-6 place-items-center rounded-control text-fg-muted hover:bg-surface-active hover:text-fg", selected || menu?.id === tab.id ? "visible" : "invisible group-hover:visible [@media(hover:none)]:visible"]}
							aria-label={`Board ${tab.name}: more`}
							aria-hidden="true"
							tabindex="-1"
							aria-haspopup="menu"
							aria-expanded={menu?.id === tab.id}
							onclick={(event) => openMenu(event, tab.id!)}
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
		<button type="button" class="my-1.5 grid w-8 flex-none place-items-center rounded-control text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg" aria-label="New board" onclick={() => oncreate()} data-sheet-add>
			<Icon name="plus" size={16} />
		</button>
	{/if}
	{#if onfind}
		<span class="min-w-2 flex-1"></span>
		<button type="button" class="my-1.5 flex flex-none items-center gap-2 rounded-control px-3 text-body text-fg-muted transition-colors duration-150 hover:bg-surface-hover hover:text-fg" data-sheet-find onclick={() => onfind()}>
			<Icon name="search" size={16} />Find on all boards
		</button>
	{/if}
</div>

{#if menu && menuTab?.id}
	<Menu anchor={menu?.anchor ?? null} placement="top-start" width={190} label={`Board ${menuTab?.name ?? ""}`} onclose={() => (menu = null)}>
		{#if menuTab?.canEdit}
			<MenuItem onselect={() => choose(onrenamestart)}><span data-sheet-command="rename">Rename</span></MenuItem>
			<MenuItem disabled={place(menuTab.id!) <= 0} onselect={() => choose((id) => onmove(id, -1))}><span data-sheet-command="left">Move left</span></MenuItem>
			<MenuItem disabled={place(menuTab.id!) >= others.length - 1} onselect={() => choose((id) => onmove(id, 1))}><span data-sheet-command="right">Move right</span></MenuItem>
		{/if}
		<MenuItem onselect={() => choose(onaccess)}><span data-sheet-command="access">Access</span></MenuItem>
		{#if menuTab?.canManage}
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => choose(ondelete)}><span data-sheet-command="delete">Delete</span></MenuItem>
		{/if}
	</Menu>
{/if}
