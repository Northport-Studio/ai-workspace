<script lang="ts">
	/* The "/" menu (Pane's `.p-menu`, plan A28): Blocks, then Text, each row its glyph, name and what it makes. */
	import { portal } from "@yard/shared/ui";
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
	class={["p-menu is-open slash", page && "wide"]}
	style="left:{Math.max(8, Math.min(slash.left, window.innerWidth - 216))}px;{slash.top + 400 > window.innerHeight && slash.top > 420 ? `bottom:${window.innerHeight - slash.top + 28}px` : `top:${slash.top + 6}px`}"
	onmousedown={(event) => event.preventDefault()}
>
	{#each options as option, i (option.id)}
		{#if page && i === 0 && option.section}<div class="p-mhead" role="presentation" data-slash-section="blocks">Blocks</div>{/if}
		{#if page && i > 0 && !option.section && options[i - 1]?.section}<div class="p-msep" role="presentation"></div><div class="p-mhead" role="presentation" data-slash-section="text">Text</div>{/if}
		<!-- svelte-ignore a11y_click_events_have_key_events (the editor reads the keys: arrows, Enter, Escape) -->
		<div
			role="option"
			aria-selected={i === index}
			tabindex="-1"
			class={["p-mi", option.description && "tall", i === index && "is-active"]}
			data-slash-option={option.id}
			onclick={() => onchoose(option)}
		>
			<span class={["glyph", option.badge && "badge", /^[\w.<>/:]+$/.test(option.glyph) && "mono"]} aria-hidden="true">{option.glyph}</span>
			{#if option.description}
				<span class="text"><span class="label">{option.label}</span><span class="desc">{option.description}</span></span>
				{#if option.badge}<span class="p-mi-meta" data-slash-badge>{option.badge}</span>{/if}
			{:else}
				<span class="label">{option.label}</span>
			{/if}
		</div>
	{/each}
	{#if page}<div class="p-msep" role="presentation"></div><div class="p-mhead" role="presentation" data-slash-foot>↵ insert · Esc keep it as text</div>{/if}
</div>

<style>
	.slash {
		display: flex;
		flex-direction: column;
		width: 208px;
		max-height: min(392px, calc(100dvh - 24px));
		overflow-y: auto;
	}
	.slash.wide {
		width: 300px;
		max-width: 300px;
	}
	.p-mi {
		flex: none;
		cursor: default;
	}
	.p-mi.tall {
		height: auto;
		padding-top: var(--s1);
		padding-bottom: var(--s1);
	}
	.glyph {
		display: grid;
		flex: none;
		place-items: center;
		width: 22px;
		height: 20px;
		border-radius: var(--r-2);
		background: var(--sunken);
		color: var(--text-2);
		font-size: var(--text-sm);
		line-height: 1;
	}
	.glyph.mono {
		font-family: var(--font-mono);
	}
	.glyph.badge {
		width: auto;
		min-width: 22px;
		padding: 0 3px;
		background: var(--accent-soft);
		color: var(--accent-text);
	}
	.text {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
	}
	.label {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.desc {
		color: var(--text-3);
		font-size: var(--text-sm);
		line-height: 1.3;
	}
</style>
