<script lang="ts">
	import { tick, type Snippet } from "svelte";
	import type { ControlState } from "../Button.svelte";
	import Icon from "../Icon.svelte";
	import type { IconName } from "../icons.ts";
	import { platformKeys } from "../keys.ts";
	import { menuMove } from "./menu-keys.ts";

	interface Props {
		/** What choosing the row does. A row with a `submenu` opens it instead and needs none. */
		onselect?: () => void;
		tone?: "default" | "danger";
		/** Marks the row chosen in its group (`menuitemradio`, a dot in the check slot); pass `false` for the unchecked rows of the same group. */
		checked?: boolean;
		/** With `checked`: an on/off choice of its own (`menuitemcheckbox`, a check mark) instead of one of a group. */
		toggle?: boolean;
		disabled?: boolean;
		/** Avatar, icon or colour tile before the label. */
		leading?: Snippet;
		/** An icon before the label, when there is no `leading`. */
		icon?: IconName;
		/** Muted text at the end of the row: what the choice does ("Answers only"), its kind. */
		hint?: string;
		/** A shortcut at the end of the row, in the shortcut face ("⌘D"). */
		shortcut?: string;
		/**
		 * A cascade (Pane's `.p-sub-caret`): the rows of a menu beside this one ("Move to project ›"), drawn as
		 * `MenuItem`s. It opens on hover, Enter, Space or Right arrow; Left arrow closes it and focus comes back to this
		 * row (Escape closes the whole menu, as in a native menu). Choosing one of its rows closes the whole menu.
		 */
		submenu?: Snippet;
		/** The submenu's name for screen readers; the row's own text when unset. */
		submenuLabel?: string;
		/** The design system's state sheets: draw hover, pressed or focus without the pointer. */
		show?: ControlState;
		children: Snippet;
	}

	let { onselect, tone = "default", checked, toggle = false, disabled = false, leading, icon, hint, shortcut, submenu, submenuLabel, show, children }: Props = $props();

	const role = $derived(checked === undefined ? "menuitem" : toggle ? "menuitemcheckbox" : "menuitemradio");

	// ui-state: the submenu is open
	let open = $state(false);
	// ui-state: the submenu opens to the left, there is no room on the right
	let flip = $state(false);
	// ui-state: the row and its submenu, to place it and move focus
	let row = $state<HTMLButtonElement>();
	let sub = $state<HTMLDivElement>();
	let timer: ReturnType<typeof setTimeout> | undefined;

	const subItems = () => (sub ? [...sub.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([disabled]):not([aria-disabled="true"])')].filter((el) => el.closest('[role="menu"]') === sub) : []);

	async function openSub(focus: boolean) {
		clearTimeout(timer);
		if (disabled) return;
		open = true;
		await tick();
		if (sub && row) {
			const rect = row.getBoundingClientRect();
			flip = rect.right + sub.offsetWidth + 4 > window.innerWidth;
		}
		if (focus) subItems()[0]?.focus();
	}

	function closeSub(refocus: boolean) {
		clearTimeout(timer);
		open = false;
		if (refocus) row?.focus();
	}

	function press(event: MouseEvent) {
		if (!submenu) return onselect?.();
		// A row with a submenu is not a choice: the menu stays open.
		event.stopPropagation();
		if (open) closeSub(false);
		else void openSub(event.detail === 0);
	}

	function rowKey(event: KeyboardEvent) {
		if (!submenu) return;
		if (event.key === "ArrowRight" || event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			event.stopPropagation();
			void openSub(true);
		}
	}

	function subKey(event: KeyboardEvent) {
		// The submenu's keys are its own: the parent menu does not move too.
		event.stopPropagation();
		if (event.key === "ArrowLeft" || event.key === "Escape") {
			event.preventDefault();
			return closeSub(true);
		}
		if (event.key === "Tab") return;
		const list = subItems();
		const next = menuMove(event.key, list.indexOf(document.activeElement as HTMLElement), list.length);
		if (next < 0) return;
		event.preventDefault();
		list[next]?.focus();
	}

	/** Resting on the row opens its submenu; resting on another row of the same menu closes it. */
	function enter() {
		if (!submenu) return;
		clearTimeout(timer);
		timer = setTimeout(() => void openSub(false), 110);
	}

	function leave(event: PointerEvent) {
		if (!submenu) return;
		const to = event.relatedTarget;
		if (to instanceof Node && (row?.contains(to) || sub?.contains(to))) return;
		clearTimeout(timer);
		timer = setTimeout(() => (open = false), 220);
	}

	/** Focus moving to another row of the parent menu closes this submenu. */
	function focusOut(event: FocusEvent) {
		const to = event.relatedTarget;
		if (!open || (to instanceof Node && (row?.contains(to) || sub?.contains(to)))) return;
		if (to instanceof Element && to.closest('[role="menu"]')) open = false;
	}
</script>

{#snippet rowBody()}
	{#if checked !== undefined}<span class="p-mcheck" aria-hidden="true">{#if toggle}<Icon name="check" class="p-i" />{/if}</span>{/if}
	{#if leading}{@render leading()}{:else if icon}<Icon name={icon} class="p-i" />{/if}
	<span class="min-w-0 flex-1 truncate">{@render children()}</span>
	{#if shortcut}<span class="p-shortcut">{platformKeys(shortcut)}</span>{:else if hint}<span class="p-mi-meta">{hint}</span>{/if}
	{#if submenu}<Icon name="chevron-right" class="p-i p-sub-caret" />{/if}
{/snippet}

{#if submenu}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="p-sub-wrap" onpointerenter={enter} onpointerleave={leave} onfocusout={focusOut}>
		<button
			bind:this={row}
			type="button"
			role="menuitem"
			aria-haspopup="menu"
			aria-expanded={open}
			aria-disabled={disabled || undefined}
			{disabled}
			data-show-state={show}
			onclick={press}
			onkeydown={rowKey}
			class={["p-mi h-auto min-h-[26px] w-full py-1 text-left max-sm:min-h-10", tone === "danger" && "danger", show === "hover" && "is-hover", (show === "pressed" || show === "focus") && "is-active"]}
		>
			{@render rowBody()}
		</button>
		{#if open}
			<!-- svelte-ignore a11y_interactive_supports_focus -->
			<div bind:this={sub} role="menu" aria-label={submenuLabel ?? row?.textContent?.trim()} class={["p-menu is-open p-submenu", flip && "flip"]} onkeydown={subKey}>
				{@render submenu()}
			</div>
		{/if}
	</div>
{:else}
	<!-- Pane's menu row (.p-mi): the solid selection colour on hover and keyboard focus. 26px, 40px on a phone; a row of two lines grows. -->
	<button
		type="button"
		{role}
		aria-checked={checked}
		aria-disabled={disabled || undefined}
		{disabled}
		data-show-state={show}
		onclick={press}
		class={["p-mi h-auto min-h-[26px] w-full py-1 text-left max-sm:min-h-10", tone === "danger" && "danger", show === "hover" && "is-hover", (show === "pressed" || show === "focus") && "is-active"]}
	>
		{@render rowBody()}
	</button>
{/if}

<style>
	.p-sub-wrap {
		position: relative;
	}
	/* Beside its row, inside the parent menu (so a press in it is not a press outside the menu). */
	.p-submenu {
		position: absolute;
		left: calc(100% + 4px);
		top: -4px;
	}
	.p-submenu.flip {
		left: auto;
		right: calc(100% + 4px);
	}
	/* In a phone's bottom sheet there is no room beside: the rows open under their row, indented. */
	@media (max-width: 639px) {
		.p-submenu,
		.p-submenu.flip {
			position: static;
			box-shadow: none;
			padding: 0 0 0 var(--s4);
			min-width: 0;
			max-width: none;
			background: transparent;
			animation: none;
		}
	}
</style>
