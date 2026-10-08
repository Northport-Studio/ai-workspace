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
		/** The open sheet. */
		active: string | null;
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
	}

	let { tabs, active, canCreate, renaming = null, onselect, oncreate, onrenamestart, onrename, onmove, onaccess, ondelete }: Props = $props();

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

	function openMenu(event: MouseEvent, id: string) {
		event.preventDefault();
		const anchor = (event.currentTarget as HTMLElement).closest<HTMLElement>("[data-sheet-tab]") ?? (event.currentTarget as HTMLElement);
		menu = menu?.id === id ? null : { id, anchor };
	}
</script>

<!-- Like a spreadsheet's: the sheets of the workspace canvas, along its bottom edge. -->
<div class="flex h-[38px] flex-none items-stretch gap-[2px] overflow-x-auto border-t border-line bg-bg px-[8px]" role="tablist" aria-label="Sheets" data-sheet-tabs>
	{#each tabs as tab (tab.id ?? "first")}
		{@const selected = tab.id === active}
		<div
			class={["group my-[5px] flex flex-none items-center gap-[6px] rounded-control pl-[10px] text-small transition-colors duration-100", selected ? "bg-surface-active text-fg" : "text-fg-muted hover:bg-surface-hover hover:text-fg", tab.id && (tab.canEdit || tab.canManage) ? "pr-[3px]" : "pr-[10px]"]}
			data-sheet-tab={tab.id ?? "first"}
			data-active={selected ? "" : undefined}
		>
			{#if tab.id && renaming === tab.id}
				<input
					bind:this={input}
					class="w-[120px] rounded-control bg-bg px-[6px] py-[2px] text-small text-fg outline-none ring-1 ring-accent"
					value={tab.name}
					maxlength={60}
					aria-label="Sheet name"
					onkeydown={(event) => keydown(event, tab.id!)}
					onblur={(event) => onrename(tab.id!, (event.currentTarget as HTMLInputElement).value.trim() || null)}
					data-sheet-rename
				/>
			{:else}
				<button
					type="button"
					role="tab"
					aria-selected={selected}
					class="flex items-center gap-[6px] whitespace-nowrap py-[3px]"
					onclick={() => !selected && onselect(tab.id)}
					ondblclick={() => tab.id && tab.canEdit && onrenamestart(tab.id)}
					oncontextmenu={(event) => tab.id && (tab.canEdit || tab.canManage) && openMenu(event, tab.id)}
				>
					{#if tab.restricted}<span class="text-fg-muted" title="Only some people can open this sheet" data-sheet-locked><Icon name="lock" size={12} /></span>{/if}
					{tab.name}
				</button>
				{#if tab.id && (tab.canEdit || tab.canManage)}
					<button
						type="button"
						class={["grid h-[20px] w-[20px] place-items-center rounded-control text-fg-muted hover:bg-surface-hover hover:text-fg", selected || menu?.id === tab.id ? "visible" : "invisible group-hover:visible"]}
						aria-label={`Sheet ${tab.name}: more`}
						aria-haspopup="menu"
						aria-expanded={menu?.id === tab.id}
						onclick={(event) => openMenu(event, tab.id!)}
						data-sheet-menu-button
					>
						<Icon name="chevron-down" size={12} />
					</button>
				{/if}
			{/if}
		</div>
	{/each}
	{#if canCreate}
		<button type="button" class="my-[5px] grid w-[28px] flex-none place-items-center rounded-control text-fg-muted transition-colors duration-100 hover:bg-surface-hover hover:text-fg" aria-label="Add a sheet" title="Add a sheet" onclick={() => oncreate()} data-sheet-add>
			<Icon name="plus" size={14} />
		</button>
	{/if}
</div>

{#if menu && menuTab?.id}
	<Menu anchor={menu?.anchor ?? null} placement="top-start" width={190} label={`Sheet ${menuTab?.name ?? ""}`} onclose={() => (menu = null)}>
		{#if menuTab?.canEdit}
			<MenuItem onselect={() => choose(onrenamestart)}><span data-sheet-command="rename">Rename</span></MenuItem>
			<MenuItem disabled={place(menuTab.id!) <= 0} onselect={() => choose((id) => onmove(id, -1))}><span data-sheet-command="left">Move left</span></MenuItem>
			<MenuItem disabled={place(menuTab.id!) >= others.length - 1} onselect={() => choose((id) => onmove(id, 1))}><span data-sheet-command="right">Move right</span></MenuItem>
		{/if}
		<MenuItem onselect={() => choose(onaccess)}><span data-sheet-command="access">Access…</span></MenuItem>
		{#if menuTab?.canManage}
			<MenuDivider />
			<MenuItem tone="danger" onselect={() => choose(ondelete)}><span data-sheet-command="delete">Delete…</span></MenuItem>
		{/if}
	</Menu>
{/if}
