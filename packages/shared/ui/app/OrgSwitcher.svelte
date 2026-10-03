<script lang="ts" module>
	export interface OrgOption {
		id: string;
		name: string;
		/** Accent (violet) tile instead of a hue derived from the id. */
		accent?: boolean;
	}
</script>

<script lang="ts">
	import { clickOutside } from "../anchor.ts";
	import Avatar from "../Avatar.svelte";
	import { cx } from "../cx.ts";
	import Icon from "../Icon.svelte";

	interface Props {
		orgs: OrgOption[];
		currentId: string;
		open: boolean;
		ontoggle: () => void;
		onselect: (id: string) => void;
		oncreate: () => void;
	}

	let { orgs, currentId, open, ontoggle, onselect, oncreate }: Props = $props();

	let trigger: HTMLButtonElement | undefined = $state();
	let menu: HTMLDivElement | undefined = $state();

	const current = $derived(orgs.find((o) => o.id === currentId));

	// Tile colours go by position in the list, so the first organization is violet as in the design.
	const TILES = ["bg-org-1!", "bg-org-2!", "bg-org-3!", "bg-org-4!", "bg-org-5!"];
	const tile = (id: string) => TILES[Math.max(0, orgs.findIndex((o) => o.id === id)) % TILES.length]!;

	// Move focus into the menu when it opens.
	$effect(() => {
		if (open && menu) (menu.querySelector<HTMLElement>("[aria-checked=true]") ?? menu.querySelector<HTMLElement>("[role^=menuitem]"))?.focus();
	});

	function close() {
		ontoggle();
		trigger?.focus();
	}

	function menuKeydown(event: KeyboardEvent & { currentTarget: HTMLElement }) {
		if (event.key === "Escape") {
			event.preventDefault();
			close();
			return;
		}
		if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
		event.preventDefault();
		const items = [...event.currentTarget.querySelectorAll<HTMLElement>("[role^=menuitem]")];
		const at = items.indexOf(document.activeElement as HTMLElement);
		const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : event.key === "ArrowDown" ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
		items[next]?.focus();
	}
</script>

<div class="relative flex flex-col" use:clickOutside={() => open && ontoggle()}>
	<button
		bind:this={trigger}
		type="button"
		aria-haspopup="menu"
		aria-expanded={open}
		onclick={ontoggle}
		class={cx("flex items-center gap-[10px] rounded-[9px] border-none p-[8px] text-left text-fg transition-colors duration-100", open ? "bg-hover" : "bg-transparent hover:bg-white/4")}
	>
		<Avatar name={current?.name ?? "?"} seed={currentId} accent square letters={1} size={26} class={cx("!text-[12px]", !current?.accent && tile(currentId))} />
		<span class="min-w-0 flex-1 truncate text-[14px] font-semibold">{current?.name ?? "Select organization"}</span>
		<Icon name="chevron-down" size={11} class={cx("flex-none text-fg-4 transition-transform duration-100", open && "rotate-180")} />
	</button>
	{#if open}
		<div
			bind:this={menu}
			role="menu"
			tabindex="-1"
			aria-label="Organizations"
			onkeydown={menuKeydown}
			class="absolute left-0 right-0 top-full z-10 mt-[2px] flex flex-col rounded-[10px] border border-line-3 bg-surface-4 p-[5px] shadow-menu"
		>
			{#each orgs as org (org.id)}
				<button
					type="button"
					role="menuitemradio"
					aria-checked={org.id === currentId}
					onclick={() => onselect(org.id)}
					class="flex items-center gap-[9px] rounded-[7px] border-none bg-transparent px-[8px] py-[7px] text-left text-[13px] text-fg transition-colors duration-100 hover:bg-hover-3 focus-visible:bg-hover-3"
				>
					<Avatar name={org.name} seed={org.id} accent square letters={1} size={20} class={cx("!text-[10px]", !org.accent && tile(org.id))} />
					<span class="min-w-0 flex-1 truncate">{org.name}</span>
					<span class="w-[12px] flex-none text-accent-text" aria-hidden="true">{#if org.id === currentId}<Icon name="check" size={12} />{/if}</span>
				</button>
			{/each}
			<div class="my-[4px] h-px bg-line"></div>
			<button
				type="button"
				role="menuitem"
				onclick={oncreate}
				class="rounded-[7px] border-none bg-transparent px-[8px] py-[7px] text-left text-[13px] text-fg-2 transition-colors duration-100 hover:bg-hover-3 hover:text-fg focus-visible:bg-hover-3"
			>
				+ New organization
			</button>
		</div>
	{/if}
</div>
