<script lang="ts">
	// Every value lives in packages/shared/ui/tokens.css (docs/design/tokens.md is the contract).
	// Colour samples read the runtime variables (`var(--surface)`), so each copy follows its theme; type,
	// radius and shadow samples use the utilities.
	const BACKGROUNDS = [
		["--bg", "Page background"],
		["--bg-subtle", "Quiet areas, the public page's ground"],
		["--canvas", "The board's ground"],
		["--surface", "Panels, cards, fields, menus"],
		["--surface-hover", "Hover fill, menu tiles"],
		["--surface-active", "Pressed, selected tile"],
		["--scrim", "Behind a dialog or the phone drawer"],
		["--grid-dot", "The board's dot grid"],
	] as const;
	const LINES = [
		["--line", "Dividers and panel borders"],
		["--line-strong", "Control borders"],
		["--line-overlay", "The edge of what floats: menus, popovers, toasts"],
		["--focus", "Focus ring, a selection outline"],
	] as const;
	const TEXT = [
		["--text", "Text (text-fg)"],
		["--text-muted", "Secondary text (text-fg-muted)"],
		["--accent-text", "Olive on light: links, the selected tab, toggles"],
		["--logo-word", "The wordmark: granite on white, cream on stone and dark"],
	] as const;
	const ACCENT = [
		["--accent", "Lichen: the primary button, the current place"],
		["--accent-hover", "Its hover"],
		["--accent-pressed", "Its pressed fill"],
		["--accent-contrast", "Dark text on lichen"],
		["--accent-subtle", "A lichen wash: a chosen option"],
	] as const;
	/** Backyard '86: the logo's own colours, the same in every theme (logo and brand trim only). */
	const BRAND = [
		["--brand-sun", "Sun"],
		["--brand-orange", "Sunset orange"],
		["--brand-tomato", "Tomato: the wordmark's shadow"],
		["--brand-lichen", "Lichen lawn (also the accent)"],
		["--brand-turf", "Turf"],
		["--brand-pine", "Pine"],
		["--brand-cream", "Cream paper"],
		["--brand-ink", "Granite ink: the tile"],
	] as const;
	const STATUS = [
		["ok", "Running, done"],
		["warn", "Waiting, needs input"],
		["danger", "Failed, conflict"],
		["info", "Working, info"],
	] as const;
	const TYPE = [
		["text-small", "14 / 20", "The minimum: meta, code, table cells, tags"],
		["text-body", "16 / 24", "App default"],
		["text-reading", "18 / 28", "Docs, marketing, the spec"],
		["text-h3", "20 / 28", "Section headings"],
		["text-h2", "24 / 32", "Page sections"],
		["text-h1", "32 / 40", "Page titles"],
		["text-display", "44 / 52", "The landing hero only"],
	] as const;
	const RADII = [
		["rounded-control", "6px", "Buttons, fields, tags, tiles"],
		["rounded-panel", "12px", "Panels, cards, dialogs, menus"],
		["rounded-check", "4px", "A checkbox's 16px box only"],
		["rounded-full", "9999px", "Avatars and status dots only"],
	] as const;
	/** The stone scale, 1 to 12 (Radix steps): 1–2 backgrounds, 3–5 fills, 5–8 borders, 11 muted text, 12 text. */
	const GRAYS = Array.from({ length: 12 }, (_, i) => `--gray-${i + 1}`);
	const AVATARS = ["--avatar-1", "--avatar-2", "--avatar-3", "--avatar-4", "--avatar-5", "--avatar-6"] as const;
	/** The agents' marks: the only brand colours in the app. One-colour marks follow the text. */
	const MARKS = [
		["--logo-claude", "Claude"],
		["--logo-openai", "OpenAI (currentColor)"],
		["--logo-cursor", "Cursor (currentColor)"],
		["--logo-x", "X (currentColor)"],
	] as const;
	/** Syntax colours for highlight.js, Monaco and the terminal. */
	const CODE = [
		["--code-keyword", "return"],
		["--code-string", '"main"'],
		["--code-number", "42"],
		["--code-title", "deploy()"],
		["--code-tag", "<Button>"],
		["--code-comment", "// why"],
	] as const;
	const WEIGHTS = [
		["font-normal", "400", "Text"],
		["font-medium", "500", "Labels, tabs"],
		["font-semibold", "700", "Headings, the current place (renders as bold)"],
	] as const;
	/** The stone frame's aliases (`.frame-stone`), shown on granite. */
	const STONE = [
		["--surface", "Granite: the frame"],
		["--surface-hover", "Hover on stone"],
		["--line", "Lines on stone"],
		["--text-muted", "Muted text on stone"],
		["--warn-text", "Needs you, on stone"],
	] as const;
	/** The rules of Lichen and stone (docs/design/README.md). */
	const RULES = [
		"Lichen is a fill with dark text on it: the primary button, the current place.",
		"Never lichen text or lines on white. On light, links, the selected tab and the focus ring are olive.",
		"The frame is stone, the work is light: the board, chat and dialogs stay the brightest thing.",
		"No lichen in charts, statuses or tags. Status colours keep their word and icon.",
		"12px panels around 6px controls, flat; one shadow, for things that float.",
		"No gradients, glows or stone textures: granite is a flat colour.",
		"The brand colours (Backyard '86) are for the logo and the striped brand trim only, never for text, status or controls.",
	] as const;
	const THEMES = [
		["theme-light", "Light"],
		["theme-dark", "Dark"],
	] as const;
</script>

{#snippet heading(title: string)}
	<h3 class="m-0 text-h3 font-semibold text-fg">{title}</h3>
{/snippet}

{#snippet swatch(name: string, use: string, kind: "fill" | "border" | "text" = "fill")}
	<div class="flex w-40 flex-col gap-1.5">
		{#if kind === "border"}
			<span class="h-11 rounded-panel border-2 bg-surface" style="border-color: var({name})"></span>
		{:else if kind === "text"}
			<span class="grid h-11 place-items-center rounded-panel border border-line bg-surface text-h3 font-semibold" style="color: var({name})">Aa</span>
		{:else}
			<span class="h-11 rounded-panel border border-line" style="background: var({name})"></span>
		{/if}
		<span class="font-mono text-small text-fg">{name}</span>
		<span class="text-small text-fg-muted">{use}</span>
	</div>
{/snippet}

{#snippet group(title: string, items: readonly (readonly [string, string])[], kind: "fill" | "border" | "text" = "fill")}
	<div class="flex flex-col gap-2">
		<span class="text-small font-medium text-fg-muted">{title}</span>
		<div class="flex flex-wrap gap-4">
			{#each items as [name, use] (name)}
				{@render swatch(name, use, kind)}
			{/each}
		</div>
	</div>
{/snippet}

<section id="Tokens" class="flex flex-col gap-8">
	<div class="flex flex-col gap-3">
		{@render heading("Colour")}
		<p class="m-0 max-w-[72ch] text-body text-fg-muted">The semantic aliases, in both themes. Components use their utilities (bg-surface, text-fg-muted, border-line, …) and never raw values.</p>
		<div class="grid min-w-0 grid-cols-1 gap-3 xl:grid-cols-2">
			{#each THEMES as [klass, label] (klass)}
				<div class="flex min-w-0 flex-col gap-1">
					<span class="text-small text-fg-muted" aria-hidden={klass === "theme-dark" ? "true" : undefined}>{label}</span>
					<div class="{klass} flex min-w-0 flex-col gap-5 rounded-panel border border-line bg-bg p-4 text-fg" aria-hidden={klass === "theme-dark" ? "true" : undefined}>
						{@render group("Backgrounds", BACKGROUNDS)}
						{@render group("Lines", LINES, "border")}
						{@render group("Text", TEXT, "text")}
						{@render group("Accent", ACCENT)}
						{@render group("Brand (Backyard '86): the same in every theme", BRAND)}
						<div class="flex flex-col gap-2">
							<span class="text-small font-medium text-fg-muted">The stone scale: --gray-1 … --gray-12</span>
							<div class="grid min-w-0 grid-cols-6 gap-1 sm:grid-cols-12" data-gray-scale>
								{#each GRAYS as name, i (name)}
									<div class="flex min-w-0 flex-col gap-1">
										<span class="h-9 rounded-control border border-line" style="background: var({name})"></span>
										<span class="font-mono text-small text-fg-muted">{i + 1}</span>
									</div>
								{/each}
							</div>
						</div>
						<div class="flex flex-col gap-2">
							<span class="text-small font-medium text-fg-muted">People and agents: avatar tints with --avatar-fg, the agents' marks</span>
							<div class="flex flex-wrap items-center gap-2">
								{#each AVATARS as name, i (name)}
									<span class="grid size-9 place-items-center rounded-full text-small font-semibold" style="background: var({name}); color: var(--avatar-fg)" title={name}>{"MSAJKL"[i]}</span>
								{/each}
								<span class="mx-2 h-6 w-px bg-line"></span>
								{#each MARKS as [name, label] (name)}
									<span class="inline-flex items-center gap-1.5 rounded-control border border-line bg-surface px-2 py-1 text-small">
										<span class="size-3 flex-none rounded-full" style="background: var({name})"></span>
										<span class="font-mono">{name}</span>
										<span class="text-fg-muted">{label}</span>
									</span>
								{/each}
							</div>
						</div>
						<div class="flex flex-col gap-2">
							<span class="text-small font-medium text-fg-muted">Code: the syntax colours</span>
							<div class="flex flex-wrap gap-x-4 gap-y-1 rounded-control border border-line bg-bg-subtle p-3 font-mono text-small">
								{#each CODE as [name, sample] (name)}
									<span><span style="color: var({name})">{sample}</span> <span class="text-fg-muted">{name}</span></span>
								{/each}
							</div>
						</div>
						<div class="flex flex-col gap-2">
							<span class="text-small font-medium text-fg-muted">The stone frame (frame-stone): the same aliases, on granite</span>
							<div class="frame-stone flex flex-col gap-4 rounded-panel bg-bg p-4" data-stone-sample>
								<div class="flex flex-wrap gap-4">
									{#each STONE as [name, use] (name)}
										{@render swatch(name, use, name === "--text-muted" || name === "--warn-text" ? "text" : name === "--line" ? "border" : "fill")}
									{/each}
								</div>
								<div class="flex w-56 flex-col gap-0.5">
									<span class="flex h-9 items-center rounded-control bg-accent px-2.5 text-body font-semibold text-accent-contrast">Current place</span>
									<span class="flex h-9 items-center rounded-control bg-surface-hover px-2.5 text-body text-fg">Hover</span>
									<span class="flex h-9 items-center justify-between rounded-control px-2.5 text-body text-fg">Projects<span class="text-small font-medium text-warn-text">2 need you</span></span>
								</div>
							</div>
						</div>
						<div class="flex flex-col gap-2">
							<span class="text-small font-medium text-fg-muted">Status: the colour, its background and its text</span>
							<div class="flex flex-wrap gap-4">
								{#each STATUS as [name, use] (name)}
									<div class="flex w-40 flex-col gap-1.5">
										<span class="flex h-11 items-center gap-2 rounded-panel border border-line px-3 text-small font-medium" style="background: var(--{name}-bg); color: var(--{name}-text)">
											<span class="size-2.5 flex-none rounded-full" style="background: var(--{name})"></span>{use}
										</span>
										<span class="font-mono text-small text-fg">--{name}, --{name}-bg, --{name}-text</span>
									</div>
								{/each}
							</div>
						</div>
					</div>
				</div>
			{/each}
		</div>
	</div>

	<div class="flex flex-col gap-3">
		{@render heading("Lichen and stone: the rules")}
		<ol class="m-0 grid max-w-[960px] list-decimal gap-2 pl-6 text-body text-fg">
			{#each RULES as rule (rule)}<li>{rule}</li>{/each}
		</ol>
		<div class="grid min-w-0 grid-cols-1 gap-3 xl:grid-cols-2">
			{#each THEMES as [klass, label] (klass)}
				<div class="{klass} flex min-w-0 flex-wrap items-center gap-4 rounded-panel border border-line bg-bg p-4 text-fg" aria-hidden={klass === "theme-dark" ? "true" : undefined}>
					<span class="text-small text-fg-muted">{label}</span>
					<span class="inline-flex h-11 items-center rounded-control bg-accent px-4 text-body font-medium text-accent-contrast">Start work</span>
					<a href="#Tokens" class="text-body underline" tabindex={klass === "theme-dark" ? -1 : undefined}>A link in olive</a>
					<span class="flex h-10 items-center border-b-2 border-accent-text px-2 text-body font-semibold">Selected tab</span>
					<span class="inline-flex h-10 items-center rounded-control border border-accent-text bg-accent-subtle px-3 text-body">Chosen option</span>
				</div>
			{/each}
		</div>
	</div>

	<div class="flex flex-col gap-3">
		{@render heading("Type")}
		<p class="m-0 max-w-[72ch] text-body text-fg-muted">Atkinson Hyperlegible Next for the interface and reading (OpenDyslexic when Appearance, Font says so: <span class="font-mono">--font-ui</span>), Atkinson Hyperlegible Mono for code, paths, hashes and branches. Nothing is smaller than 14px.</p>
		<div class="flex flex-col gap-4 rounded-panel border border-line bg-surface p-5">
			{#each TYPE as [name, size, use] (name)}
				<div class="flex flex-col gap-1 border-b border-line pb-4 last:border-b-0 last:pb-0 md:flex-row md:items-baseline md:gap-5">
					<span class="w-56 flex-none text-small text-fg-muted"><span class="font-mono text-fg">{name}</span>, {size}</span>
					<span class="min-w-0 font-semibold {name}">{use}</span>
				</div>
			{/each}
			<div class="flex flex-col gap-1 md:flex-row md:items-baseline md:gap-5">
				<span class="w-56 flex-none text-small text-fg-muted"><span class="font-mono text-fg">font-mono</span>, 14 / 20</span>
				<span class="font-mono text-small text-fg">feat/bulk-select, 36cdd39, apps/web/src/lib</span>
			</div>
			{#each WEIGHTS as [name, value, use] (name)}
				<div class="flex flex-col gap-1 md:flex-row md:items-baseline md:gap-5">
					<span class="w-56 flex-none text-small text-fg-muted"><span class="font-mono text-fg">{name}</span>, {value}</span>
					<span class="min-w-0 text-body {name}">{use}</span>
				</div>
			{/each}
		</div>
	</div>

	<div class="flex flex-col gap-3">
		{@render heading("Radius, shadow, space and motion")}
		<div class="flex flex-wrap gap-6 rounded-panel border border-line bg-bg-subtle p-6">
			{#each RADII as [name, value, use] (name)}
				<div class="flex w-40 flex-col gap-1.5">
					<span class="h-16 w-full border border-line-strong bg-surface {name}"></span>
					<span class="font-mono text-small text-fg">{name}</span>
					<span class="text-small text-fg-muted">{value}. {use}</span>
				</div>
			{/each}
			<div class="flex w-40 flex-col gap-1.5">
				<span class="h-16 w-full rounded-panel border border-line bg-surface shadow-overlay"></span>
				<span class="font-mono text-small text-fg">shadow-overlay</span>
				<span class="text-small text-fg-muted">Overlays only: menus, dialogs, the palette, toasts</span>
			</div>
			<div class="flex w-40 flex-col gap-1.5">
				<span class="h-16 w-full rounded-panel border border-line bg-surface shadow-selected"></span>
				<span class="font-mono text-small text-fg">shadow-selected</span>
				<span class="text-small text-fg-muted">A selected block: a 2px focus outline, not a shadow</span>
			</div>
		</div>
		<p class="m-0 max-w-[72ch] text-body text-fg-muted">Space follows a 4px grid (Tailwind's 1 = 4px). Hover, press and select change colour over 140ms; menus, popovers and toasts rise in over 120ms (<span class="font-mono">animate-rise-in</span>); a spinner turns with <span class="font-mono">animate-spin-fast</span>. Reduced motion turns them off.</p>
	</div>
</section>
