<script lang="ts">
	const SURFACES = ["bg-deep", "bg", "input", "header", "surface", "surface-2", "surface-3", "surface-4", "hover", "hover-2", "hover-3", "off"];
	const TEXT = ["fg", "fg-2", "fg-3", "fg-4", "fg-5", "fg-6", "fg-7"];
	const ACCENT = ["accent", "accent-strong", "accent-text", "accent-link"];
	const STATUS = ["green", "amber", "amber-solid", "red", "red-text", "red-solid", "star", "done"];
	const PAPER = ["paper", "paper-white", "ink", "ink-2", "ink-3", "ink-4", "ink-5", "paper-line", "paper-fill", "paper-check", "paper-selected", "paper-green", "paper-red", "paper-amber"];
	const LINES = ["line-dim", "line-faint", "line", "line-soft", "line-2", "line-3", "line-strong"];
	const SHADOWS = ["block", "toolbar", "menu", "popover", "dialog", "toast"];
	const TYPE = [
		["Hero", "font-semibold text-[40px] leading-[1.05] tracking-[-0.04em]", "Plan on a canvas."],
		["Page title", "font-semibold text-[28px] tracking-[-0.02em]", "Workspaces"],
		["Dialog title", "font-semibold text-[17px]", "Create spec"],
		["Card title", "font-semibold text-[15.5px]", "Asset library"],
		["Body", "text-[13.5px] leading-[1.55] text-fg-3", "One per project. The canvas persists like a design file."],
		["Caps label", "font-mono font-medium text-[10px] tracking-[0.06em] text-fg-4", "SELECTION · 2 BLOCKS"],
		["Mono", "font-mono text-[11.5px] text-fg-4", "runner · northport-gpu-01"],
	] as const;
</script>

{#snippet swatches(title: string, names: string[], border = false)}
	<div class="flex flex-col gap-[8px]">
		<h3 class="m-0 font-mono text-[12.5px] font-semibold text-fg">{title}</h3>
		<div class="flex flex-wrap gap-[10px]">
			{#each names as name (name)}
				<div class="flex w-[112px] flex-col gap-[5px]">
					{#if border}
						<span class="h-[44px] rounded-[9px] border-2 bg-surface-2" style="border-color:var(--color-{name})"></span>
					{:else}
						<span class="h-[44px] rounded-[9px] border border-line" style="background:var(--color-{name})"></span>
					{/if}
					<span class="font-mono text-[10.5px] text-fg-4">{name}</span>
				</div>
			{/each}
		</div>
	</div>
{/snippet}

<section id="Tokens" class="flex flex-col gap-[22px]">
	{@render swatches("Surfaces", SURFACES)}
	{@render swatches("Text", TEXT)}
	{@render swatches("Accent", ACCENT)}
	{@render swatches("Status", STATUS)}
	{@render swatches("Paper", PAPER)}
	{@render swatches("Borders", LINES, true)}

	<div class="flex flex-col gap-[8px]">
		<h3 class="m-0 font-mono text-[12.5px] font-semibold text-fg">Shadows</h3>
		<div class="flex flex-wrap gap-[26px] rounded-[12px] bg-bg p-[26px]">
			{#each SHADOWS as name (name)}
				<span class="grid h-[60px] w-[112px] place-items-center rounded-[10px] border border-line-soft bg-surface-3 font-mono text-[10.5px] text-fg-4" style="box-shadow:var(--shadow-{name})">{name}</span>
			{/each}
		</div>
	</div>

	<div class="flex flex-col gap-[8px]">
		<h3 class="m-0 font-mono text-[12.5px] font-semibold text-fg">Type — Geist and Geist Mono</h3>
		<div class="flex flex-col gap-[12px] rounded-[12px] border border-line bg-surface-2 p-[18px]">
			{#each TYPE as [label, klass, sample] (label)}
				<div class="flex items-baseline gap-[18px]">
					<span class="w-[96px] flex-none font-mono text-[10.5px] text-fg-5">{label}</span>
					<span class={klass}>{sample}</span>
				</div>
			{/each}
		</div>
	</div>
</section>
