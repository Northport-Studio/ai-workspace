<script lang="ts">
	const SURFACES = ["bg-deep", "bg", "input", "header", "surface", "surface-2", "surface-3", "surface-4", "hover", "hover-2", "hover-3", "off"];
	const TEXT = ["fg", "fg-2", "fg-3", "fg-4", "fg-5", "fg-6", "fg-7"];
	const ACCENT = ["accent", "accent-strong", "accent-text", "accent-link"];
	const STATUS = ["green", "amber", "amber-solid", "red", "red-text", "red-solid", "star", "done"];
	const PAPER = ["paper", "paper-white", "ink", "ink-2", "ink-3", "ink-4", "ink-5", "paper-line", "paper-fill", "paper-check", "paper-selected", "paper-green", "paper-red", "paper-amber"];
	const LINES = ["line-dim", "line-faint", "line", "line-soft", "line-2", "line-3", "line-strong"];
	const SHADOWS = ["block", "toolbar", "menu", "popover", "dialog", "toast"];
	const TYPE = [
		["Hero", "font-semibold text-display leading-none", "Plan on a canvas."],
		["Page title", "font-semibold text-h2", "Workspaces"],
		["Dialog title", "font-semibold text-body", "Create spec"],
		["Card title", "font-semibold text-body", "Asset library"],
		["Body", "text-small text-fg-muted", "One per project. The canvas persists like a design file."],
		["Caps label", "font-mono font-medium text-small text-fg-muted", "SELECTION · 2 BLOCKS"],
		["Mono", "font-mono text-small text-fg-muted", "runner · northport-gpu-01"],
	] as const;
</script>

{#snippet swatches(title: string, names: string[], border = false)}
	<div class="flex flex-col gap-[8px]">
		<h3 class="m-0 font-mono text-small font-semibold text-fg">{title}</h3>
		<div class="flex flex-wrap gap-[10px]">
			{#each names as name (name)}
				<div class="flex w-[112px] flex-col gap-[5px]">
					{#if border}
						<span class="h-[44px] rounded-panel border-2 bg-surface" style="border-color:var(--color-{name})"></span>
					{:else}
						<span class="h-[44px] rounded-panel border border-line" style="background:var(--color-{name})"></span>
					{/if}
					<span class="font-mono text-small text-fg-muted">{name}</span>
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
		<h3 class="m-0 font-mono text-small font-semibold text-fg">Shadows</h3>
		<div class="flex flex-wrap gap-[26px] rounded-panel bg-bg p-[26px]">
			{#each SHADOWS as name (name)}
				<span class="grid h-[60px] w-[112px] place-items-center rounded-panel border border-line bg-surface font-mono text-small text-fg-muted" style="box-shadow:var(--shadow-{name})">{name}</span>
			{/each}
		</div>
	</div>

	<div class="flex flex-col gap-[8px]">
		<h3 class="m-0 font-mono text-small font-semibold text-fg">Type — Geist and Geist Mono</h3>
		<div class="flex flex-col gap-[12px] rounded-panel border border-line bg-surface p-[18px]">
			{#each TYPE as [label, klass, sample] (label)}
				<div class="flex items-baseline gap-[18px]">
					<span class="w-[96px] flex-none font-mono text-small text-fg-muted">{label}</span>
					<span class={klass}>{sample}</span>
				</div>
			{/each}
		</div>
	</div>
</section>
