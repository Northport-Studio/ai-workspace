<script lang="ts" module>
	import type { IconName } from "./icons.ts";

	export interface SplitItem {
		id: string;
		label: string;
		icon?: IconName;
		hint?: string;
		danger?: boolean;
		disabled?: boolean;
	}
</script>

<script lang="ts">
	import Button, { buttonClass, type ButtonSize } from "./Button.svelte";
	import Menu from "./controls/Menu.svelte";
	import MenuItem from "./controls/MenuItem.svelte";
	import { cx } from "./cx.ts";
	import Icon from "./Icon.svelte";

	interface Props {
		/** Pane's `.p-split`: the main action and a caret with the other ways to do it ("Run" / "Run in a new container"). */
		label: string;
		icon?: IconName;
		variant?: "primary" | "secondary" | "danger";
		size?: Extract<ButtonSize, "sm" | "md">;
		items: SplitItem[];
		/** The caret's name. */
		menuLabel?: string;
		disabled?: boolean;
		loading?: boolean;
		onclick: () => void;
		onselect: (id: string) => void;
		class?: string;
	}

	let { label, icon, variant = "secondary", size = "md", items, menuLabel = "More options", disabled = false, loading = false, onclick, onselect, class: klass = "" }: Props = $props();

	// ui-state: the caret button, the menu hangs off it.
	let caret = $state<HTMLButtonElement | null>(null);
	// ui-state: whether the caret's menu is open.
	let open = $state(false);
</script>

<div class={cx("p-split", size === "sm" && "sm", klass)}>
	<Button {variant} {size} {icon} {disabled} {loading} {onclick}>{label}</Button>
	<button
		bind:this={caret}
		type="button"
		class={cx(...buttonClass(variant, size), "caret", "icon")}
		aria-label={menuLabel}
		aria-haspopup="menu"
		aria-expanded={open}
		disabled={disabled || loading}
		onclick={() => (open = !open)}
	>
		<Icon name="chevron-down" class="p-i" />
	</button>
</div>
{#if open}
	<Menu anchor={caret} placement="bottom-end" label={menuLabel} onclose={() => (open = false)}>
		{#each items as item (item.id)}
			<MenuItem icon={item.icon} hint={item.hint} tone={item.danger ? "danger" : "default"} disabled={item.disabled} onselect={() => { open = false; onselect(item.id); }}>{item.label}</MenuItem>
		{/each}
	</Menu>
{/if}
