<script lang="ts">
	import { cx, portal } from "@yard/shared/ui";
	import type { SlashMenuOpen, SlashOption } from "./editor-menus.svelte.ts";

	interface Props {
		/** Where the "/…" is and what follows the "/". */
		slash: SlashMenuOpen;
		options: SlashOption[];
		/** The row highlighted. */
		index: number;
		/** In a doc: wider, with Blocks and Text sections and a line of keys under them. */
		page: boolean;
		onchoose: (option: SlashOption) => void;
	}

	let { slash, options, index, page, onchoose }: Props = $props();

	let panel = $state<HTMLDivElement>(); // ui-state: the slash menu's element

	// The arrows can walk past what fits: the chosen row stays in view.
	$effect(() => {
		const at = index;
		panel?.querySelectorAll("[role='option']")[at]?.scrollIntoView({ block: "nearest" });
	});
</script>

<!-- The editor keeps focus: arrows, Enter and Escape are read there. -->
<div
	use:portal
	role="listbox"
	aria-label={slash.pos === null ? "Mention" : "Turn this line into"}
	tabindex="-1"
	data-nodrag="1"
	data-slash-menu
	bind:this={panel}
	class="fixed z-[60] flex max-h-[min(392px,calc(100dvh-24px))] {page ? 'w-[300px]' : 'w-[208px]'} flex-col overflow-y-auto rounded-(--r-3) border border-line-strong bg-(--panel) p-[5px] text-fg shadow-overlay"
	style="left:{Math.max(8, Math.min(slash.left, window.innerWidth - 216))}px;{slash.top + 400 > window.innerHeight && slash.top > 420 ? `bottom:${window.innerHeight - slash.top + 28}px` : `top:${slash.top + 6}px`}"
	onmousedown={(event) => event.preventDefault()}
>
	{#each options as option, i (option.id)}
		{#if page && i === 0 && option.section}<span class="px-[7px] pb-[2px] pt-[4px] text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)" role="presentation" data-slash-section="blocks">Blocks</span>{/if}
		{#if page && i > 0 && !option.section && options[i - 1]?.section}<span class="px-[7px] pb-[2px] pt-[8px] text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)" role="presentation" data-slash-section="text">Text</span>{/if}
		<button
			type="button"
			role="option"
			aria-selected={i === index}
			tabindex="-1"
			class={cx("flex items-center gap-[9px] rounded-(--r-2) border-none p-[7px] text-left text-(length:--text-sm)/(--lh) text-fg hover:bg-(--hover)", i === index ? "bg-(--press)" : "bg-transparent")}
			data-slash-option={option.id}
			onclick={() => onchoose(option)}
		>
			<span class={cx("grid h-[20px] flex-none place-items-center rounded-(--r-2)", option.badge ? "min-w-[24px] bg-accent-subtle px-[3px] text-accent-text" : "w-[24px] bg-(--press) text-(--text-2)", /^[\w.<>/:]+$/.test(option.glyph) ? "font-mono text-(length:--text-sm)/(--lh)" : "text-(length:--text-sm)/(--lh) leading-none")} aria-hidden="true">{option.glyph}</span>
			{#if option.description}
				<span class="flex min-w-0 flex-1 flex-col"><span class="truncate font-medium">{option.label}</span><span class="text-(length:--text-sm)/(--lh) leading-4 text-(--text-2)">{option.description}</span></span>
				{#if option.badge}<span class="flex-none self-center text-(length:--text-sm)/(--lh) font-semibold text-accent-text" data-slash-badge>{option.badge}</span>{/if}
			{:else}
				<span class="min-w-0 flex-1 truncate">{option.label}</span>
			{/if}
		</button>
	{/each}
	{#if page}<span class="mt-[4px] border-t border-line px-[7px] pb-[2px] pt-[6px] text-(length:--text-sm)/(--lh) text-(--text-2)" role="presentation" data-slash-foot>↵ insert · Esc keep it as text</span>{/if}
</div>
