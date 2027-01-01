<script lang="ts">
	// Pane (packages/pane, tokens/tokens.json) is the source of every value; docs/design/tokens.md has the alias table.
	// Samples read Pane's variables (`var(--panel)`) inside `.p-light` / `.p-dark`, so each copy shows its theme;
	// the type ladder sits in `data-scale` boxes, so Compact and Comfortable show side by side.
	import { EmptyState, Icon, ICON_NAMES, type IconName } from "@yard/shared/ui";

	const SURFACES = [
		["--bg", "Page and the work"],
		["--panel", "Panels, the sidebar, cards"],
		["--sunken", "Wells, tracks"],
		["--raised", "What floats: menus, dialogs"],
		["--hover", "Hover: neutral grey, never blue"],
		["--press", "Pressed"],
		["--scrim", "Behind a dialog"],
	] as const;
	const LINES = [
		["--line", "Hairlines that separate meaning"],
		["--line-strong", "Control borders"],
	] as const;
	const TEXT = [
		["--text", "Text"],
		["--text-2", "Secondary text"],
		["--text-3", "Hints, meta"],
		["--accent-text", "Links"],
	] as const;
	const ACCENT = [
		["--accent", "Primary button, focus"],
		["--accent-hover", "Its hover"],
		["--accent-press", "Its press"],
		["--accent-soft", "Soft selection, a chosen option"],
		["--select", "Selection with focus"],
		["--select-soft", "Selection without focus"],
	] as const;
	const STATUS = [
		["success", "Done, running"],
		["warning", "Waiting, needs you"],
		["danger", "Failed, conflict"],
		["info", "Working, info"],
	] as const;
	const SYNTAX = [
		["--syn-kw", "return"],
		["--syn-str", '"main"'],
		["--syn-num", "42"],
		["--syn-fn", "deploy()"],
		["--syn-type", "Button"],
		["--syn-com", "// why"],
	] as const;
	const BRAND = ["--brand-sun", "--brand-orange", "--brand-tomato", "--brand-lichen", "--brand-turf", "--brand-pine", "--brand-cream", "--brand-ink"] as const;
	const TYPE = [
		// tokens-allow: the specimen names the 11px step it documents.
		["text-tiny", "--text-xs", "Counts, badges, keys, the status bar"],
		["text-(length:--text-sm)/(--lh)", "--text-sm", "Meta, table cells, tags"],
		["text-(length:--text-md)/(--lh)", "--text-md", "The app's default"],
		["text-h3", "--text-lg", "Section headings, reading"],
		["text-h2", "--text-xl", "Page sections"],
		["text-h1", "--text-2xl", "Page titles"],
		["text-display", "--text-3xl", "The landing hero only"],
	] as const;
	const SCALES = [
		["compact", "Compact, 13px (new accounts)"],
		["comfortable", "Comfortable, 14px"],
	] as const;
	const SPACE = ["--s-1", "--s0", "--s1", "--s2", "--s3", "--s4", "--s5", "--s6"] as const;
	const RADII = [
		["--r-1", "2px: checkboxes"],
		["--r-2", "3px: buttons, fields, tags"],
		["--r-3", "5px: panels, cards, dialogs"],
	] as const;
	const SHADOWS = [
		["--shadow-1", "A card on the page"],
		["--shadow-2", "Menus, dialogs, toasts"],
		["--focus", "The focus ring"],
		["--focus-in", "A field's focus, inside"],
	] as const;
	const THEMES = [
		["p-light", "Light"],
		["p-dark", "Dark"],
	] as const;

	let iconQuery = $state(""); // ui-state: the icon grid's search box
	const needle = $derived(iconQuery.trim().toLowerCase());
	const icons = $derived<readonly IconName[]>(needle ? ICON_NAMES.filter((n) => n.includes(needle)) : ICON_NAMES);
</script>

{#snippet heading(title: string)}
	<h3 class="m-0 text-h3 font-semibold text-fg">{title}</h3>
{/snippet}

{#snippet swatches(title: string, items: readonly (readonly [string, string])[], kind: "fill" | "line" | "text" = "fill")}
	<div class="flex flex-col gap-2">
		<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{title}</span>
		<div class="flex flex-wrap gap-3">
			{#each items as [name, use] (name)}
				<div class="flex w-36 flex-col gap-1">
					{#if kind === "line"}
						<span class="h-10 rounded-(--r-3) border-2 bg-bg" style="border-color: var({name})"></span>
					{:else if kind === "text"}
						<span class="grid h-10 place-items-center rounded-(--r-3) border border-line bg-bg text-h3 font-semibold" style="color: var({name})">Aa</span>
					{:else}
						<span class="h-10 rounded-(--r-3) border border-line" style="background: var({name})"></span>
					{/if}
					<span class="font-mono text-(length:--text-sm)/(--lh) text-fg">{name}</span>
					<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{use}</span>
				</div>
			{/each}
		</div>
	</div>
{/snippet}

<section id="Foundations" class="flex flex-col gap-8">
	<div class="flex flex-col gap-3">
		{@render heading("Colour")}
		<p class="m-0 max-w-[72ch] text-(length:--text-md)/(--lh) text-(--text-2)">Pane's tokens in both themes. Components use the utilities that read them (bg-(--panel), text-(--text-2), border-line, ...) and never raw values.</p>
		<div class="grid min-w-0 grid-cols-1 gap-3 xl:grid-cols-2" data-foundations-colour>
			{#each THEMES as [klass, label] (klass)}
				<div class="{klass} flex min-w-0 flex-col gap-5 rounded-(--r-3) border border-line bg-bg p-4 text-fg" data-theme-copy={klass === "p-dark" ? "dark" : "light"} aria-hidden={klass === "p-dark" ? "true" : undefined}>
					<span class="text-(length:--text-sm)/(--lh) font-medium text-fg">{label}</span>
					{@render swatches("Surfaces", SURFACES)}
					{@render swatches("Lines", LINES, "line")}
					{@render swatches("Text", TEXT, "text")}
					{@render swatches("Accent and selection", ACCENT)}
					<div class="flex flex-col gap-2">
						<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Status: the colour, its soft fill and its text</span>
						<div class="flex flex-wrap gap-3">
							{#each STATUS as [name, use] (name)}
								<div class="flex w-36 flex-col gap-1">
									<span class="flex h-10 items-center gap-2 rounded-(--r-3) px-3 text-(length:--text-sm)/(--lh) font-medium" style="background: var(--{name}-soft); color: var(--{name}-text)">
										<span class="size-2 flex-none rounded-full" style="background: var(--{name})"></span>{use}
									</span>
									<span class="font-mono text-(length:--text-sm)/(--lh) text-fg">--{name}</span>
								</div>
							{/each}
						</div>
					</div>
					<div class="flex flex-col gap-2">
						<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Code: the syntax colours (highlight.js, Monaco, the terminal)</span>
						<div class="flex flex-wrap gap-x-4 gap-y-1 rounded-(--r-2) border border-line bg-(--panel) p-3 font-mono text-(length:--text-sm)/(--lh)">
							{#each SYNTAX as [name, sample] (name)}
								<span><span style="color: var({name})">{sample}</span> <span class="text-(--text-2)">{name}</span></span>
							{/each}
						</div>
					</div>
					<div class="flex flex-col gap-2">
						<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">Brand: the logo and the brand trim only, the same in both themes</span>
						<div class="flex flex-wrap gap-1">
							{#each BRAND as name (name)}<span class="size-8 rounded-(--r-2) border border-line" style="background: var({name})" title={name}></span>{/each}
						</div>
					</div>
				</div>
			{/each}
		</div>
	</div>

	<div class="flex flex-col gap-3">
		{@render heading("Type")}
		<p class="m-0 max-w-[72ch] text-(length:--text-md)/(--lh) text-(--text-2)">Geist for the interface, Geist Mono for code, paths and hashes. Weights 400, 500 and 600. Appearance picks the scale: Compact (13px) for new accounts, Comfortable (14px) for accounts that had the old 14px default.</p>
		<div class="grid min-w-0 grid-cols-1 gap-3 xl:grid-cols-2">
			{#each SCALES as [scale, label] (scale)}
				<div class="flex min-w-0 flex-col gap-3 rounded-(--r-3) border border-line bg-(--panel) p-4" data-scale={scale} data-type-scale={scale}>
					<span class="text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{label}</span>
					{#each TYPE as [utility, variable, use] (utility)}
						<div class="flex min-w-0 flex-col gap-0.5 border-b border-line pb-2 last:border-b-0 last:pb-0">
							<span class="text-(length:--text-sm)/(--lh) text-(--text-2)"><span class="font-mono text-fg">{utility}</span> ({variable})</span>
							<span class="min-w-0 truncate {utility}">{use}</span>
						</div>
					{/each}
					<span class="font-mono text-(length:--text-sm)/(--lh) text-fg">feat/bulk-select, 36cdd39, apps/web/src/lib</span>
				</div>
			{/each}
		</div>
	</div>

	<div class="flex flex-col gap-3">
		{@render heading("Space, radii, shadows and focus")}
		<div class="flex flex-col gap-4 rounded-(--r-3) border border-line bg-(--panel) p-4">
			<div class="flex flex-wrap items-end gap-4" data-space-ladder>
				{#each SPACE as name (name)}
					<div class="flex flex-col items-start gap-1">
						<span class="h-6 bg-accent" style="width: var({name})"></span>
						<span class="font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{name}</span>
					</div>
				{/each}
			</div>
			<div class="flex flex-wrap gap-4">
				{#each RADII as [name, use] (name)}
					<div class="flex w-36 flex-col gap-1">
						<span class="h-14 border border-line-strong bg-bg" style="border-radius: var({name})"></span>
						<span class="font-mono text-(length:--text-sm)/(--lh) text-fg">{name}</span>
						<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{use}</span>
					</div>
				{/each}
				{#each SHADOWS as [name, use] (name)}
					<div class="flex w-36 flex-col gap-1">
						<span class="h-14 rounded-(--r-3) bg-bg" style="box-shadow: var({name})"></span>
						<span class="font-mono text-(length:--text-sm)/(--lh) text-fg">{name}</span>
						<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{use}</span>
					</div>
				{/each}
			</div>
		</div>
	</div>

	<div class="flex flex-col gap-3">
		{@render heading("Icons")}
		<p class="m-0 max-w-[72ch] text-(length:--text-md)/(--lh) text-(--text-2)">One set: Lucide shapes from Pane's sprite. The icon for a meaning is fixed (packages/pane/docs/icons.md).</p>
		<input type="search" placeholder="Search icons" aria-label="Search icons" bind:value={iconQuery} class="h-8 w-64 max-w-full rounded-(--r-2) border border-line bg-(--panel) px-2.5 text-(length:--text-sm)/(--lh) text-fg placeholder:text-(--text-2)" />
		{#if icons.length}
			<div class="grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-1" data-icon-grid>
				{#each icons as name (name)}
					<div class="flex flex-col items-center gap-1 rounded-(--r-2) p-2 text-fg hover:bg-(--hover)" title={name}>
						<Icon {name} size={20} />
						<!-- A long name wraps at its hyphens rather than losing its end: the name is what people copy. -->
						<span class="max-w-full text-center [overflow-wrap:anywhere] font-mono text-(length:--text-sm)/(--lh) text-(--text-2)">{name}</span>
					</div>
				{/each}
			</div>
		{:else}
			<EmptyState title="No icon matches">Try another word: the names are Lucide's.</EmptyState>
		{/if}
	</div>

	<div class="flex flex-col gap-3">
		{@render heading("Motion")}
		<p class="m-0 max-w-[72ch] text-(length:--text-md)/(--lh) text-(--text-2)">Hover, press and select change colour over <span class="font-mono">--t</span> (120ms) with <span class="font-mono">--ease</span>; <span class="font-mono">--t-fast</span> (80ms) for small toggles. Menus, popovers and toasts rise in (<span class="font-mono">animate-rise-in</span>) and leave at once. Reduced motion turns them off.</p>
	</div>
</section>
