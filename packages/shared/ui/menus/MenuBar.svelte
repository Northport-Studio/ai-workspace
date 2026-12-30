<script lang="ts" module>
	import type { ContextMenuItem } from "./ContextMenu.svelte";

	/** One menu of the bar (File, Edit, View) and its rows, as data (Pane's `MenuItem`). */
	export interface MenuBarMenu {
		label: string;
		items: ContextMenuItem[];
	}
</script>

<script lang="ts">
	import Icon from "../Icon.svelte";
	import { focusesMenuBar, menuBarKey } from "./palette-keys.ts";

	interface Props {
		menus: MenuBarMenu[];
		onSelect: (id: string) => void;
		/** The bar's accessible name. */
		label?: string;
		/** F10 (and Alt alone) focus the bar from anywhere on the page. */
		global?: boolean;
		class?: string;
	}

	let { menus, onSelect, label = "Menu bar", global = false, class: klass = "" }: Props = $props();

	let menu = $state(0); // ui-state: the menu with focus (one Tab stop)
	let open = $state(-1); // ui-state: the open menu, -1 for none
	let item = $state(-1); // ui-state: the focused row of the open menu
	let buttons = $state<HTMLButtonElement[]>([]); // ui-state: the bar's buttons, for roving focus
	let rows = $state<HTMLElement[]>([]); // ui-state: the open menu's rows

	const actionable = (m: number) => (menus[m]?.items ?? []).map((it, i) => ({ it, i })).filter(({ it }) => !it.separator && !it.heading && !it.disabled);

	function show(m: number, o: boolean, first = false) {
		menu = m;
		open = o ? m : -1;
		item = o && first ? (actionable(m)[0]?.i ?? -1) : -1;
		queueMicrotask(() => (o && item >= 0 ? rows[item] : buttons[m])?.focus());
	}

	function run(id: string) {
		const m = menu;
		show(m, false);
		onSelect(id);
	}

	function keydown(e: KeyboardEvent) {
		const list = actionable(menu);
		const at = list.findIndex((x) => x.i === item);
		const act = menuBarKey(e.key, { menu, menus: menus.length, open: open >= 0, item: at, items: list.length });
		if (!act) return;
		e.preventDefault();
		e.stopPropagation();
		if (act.kind === "focus") show(act.menu, act.open, act.open);
		else if (act.kind === "item") {
			item = list[act.index]!.i;
			rows[item]?.focus();
		} else if (act.kind === "run") run(list[act.index]!.it.id);
		else show(menu, false);
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (global && focusesMenuBar(e)) {
			e.preventDefault();
			buttons[menu]?.focus();
		}
	}}
/>

<div class="p-menubar text-(length:--text-md)/(--lh) {klass}" role="menubar" aria-label={label} tabindex="-1" onkeydown={keydown} onfocusout={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && (open = -1)}>
	{#each menus as m, mi (m.label)}
		<div class="relative">
			<button
				bind:this={buttons[mi]}
				type="button"
				class="p-mbtn"
				role="menuitem"
				aria-haspopup="menu"
				aria-expanded={open === mi}
				tabindex={mi === menu ? 0 : -1}
				onclick={() => show(mi, open !== mi)}
				onpointerenter={() => open >= 0 && open !== mi && show(mi, true)}>{m.label}</button
			>
			{#if open === mi}
				<div class="p-menu static" role="menu" aria-label={m.label} style:position="absolute" style:top="calc(100% + 4px)" style:left="0" style:z-index="60">
					{#each m.items as it, i (it.id)}
						{#if it.separator}
							<div class="p-msep" role="separator"></div>
						{:else if it.heading}
							<div class="p-mhead" role="presentation">{it.label}</div>
						{:else}
							<!-- svelte-ignore a11y_click_events_have_key_events -->
							<div
								bind:this={rows[i]}
								class="p-mi"
								class:danger={it.danger}
								role={it.checked === undefined ? "menuitem" : "menuitemcheckbox"}
								aria-checked={it.checked}
								aria-disabled={it.disabled || undefined}
								tabindex="-1"
								onpointermove={() => (item = i)}
								onclick={() => !it.disabled && run(it.id)}
							>
								{#if it.checked !== undefined}<span class="p-mcheck"><Icon name="check" size={14} class="p-i" /></span>{/if}
								{#if it.icon}<Icon name={it.icon} size={16} class="p-i" />{/if}
								<span>{it.label}</span>
								{#if it.meta}<span class="p-mi-meta">{it.meta}</span>{/if}
								{#if it.shortcut}<span class="p-shortcut">{it.shortcut}</span>{/if}
							</div>
						{/if}
					{/each}
				</div>
			{/if}
		</div>
	{/each}
</div>
