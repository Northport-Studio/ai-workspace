<script lang="ts">
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import { tick } from "svelte";
	import { Button, Icon, ICON_NAMES, Logo, Segmented, Tag, Toggle } from "@yard/shared/ui";
	import "@yard/shared/ui/specimen.css";
	import { CATALOG, resolveSection } from "#lib/catalog/registry.ts";
	import { argsFromParams, collectStories, type Args, type Story } from "#lib/catalog/story.ts";

	const STORIES = collectStories();
	/** `?c=` opens one story per component: the one titled as the component, not a variant titled "Picker: branches". */
	const byName = new Map<string, Story>();
	for (const s of STORIES) if (s.title === s.component || byName.get(s.component)?.title !== s.component) byName.set(s.component, s);

	/** The section a component is shown in: the one whose `covers` lists it, else its story's (old ids resolve). */
	const coveredIn = new Map<string, string>();
	for (const section of CATALOG) for (const name of section.covers) coveredIn.set(name, section.id);
	const sectionOf = (s: Story) => coveredIn.get(s.component) ?? resolveSection(s.section);

	/** Tree: section → components, each driven by its story's controls. */
	const TREE = CATALOG.map((section) => {
		const names = [...new Set([...section.covers, ...STORIES.filter((s) => sectionOf(s) === section.id).map((s) => s.component)])].sort();
		return { section, items: names.map((name) => ({ name, story: byName.get(name) })) };
	});
	const PRESENTED = TREE.flatMap((t) => t.items).length;

	const q = $derived(page.url.searchParams);
	const pickedName = $derived(q.get("c"));
	/** `?section=` takes an old section id too (`primitives`, `tokens`, ...). */
	const sectionId = $derived(q.get("section") ? resolveSection(q.get("section")!) : null);
	const scale = $derived(q.get("scale") === "comfortable" ? "comfortable" : "compact");
	const tab = $derived((q.get("tab") ?? "canvas") as "canvas" | "states" | "docs");
	const viewport = $derived(q.get("vp") ?? "fit");
	const background = $derived((q.get("bg") ?? "surface") as "surface" | "bg" | "paper" | "canvas");

	const pickedSection = $derived(sectionId ? CATALOG.find((s) => s.id === sectionId) : undefined);
	const owner = $derived(pickedName ? TREE.find((t) => t.items.some((i) => i.name === pickedName)) : undefined);
	const story = $derived(pickedName ? byName.get(pickedName) : undefined);
	/** A whole section: every story of it with its default args (`?section=`, as `bun run capture` reads it). */
	const shownSection = $derived(story ? undefined : (owner?.section ?? pickedSection));
	/** A whole section on its own shows both themes unless one is picked. */
	const theme = $derived((q.get("theme") ?? (pickedSection && !pickedName ? "both" : "light")) as "light" | "dark" | "both");

	const args = $derived<Args>(story ? argsFromParams(story, q) : {});
	/** Overlay "Open" actions are state of this page view only: never in the URL, so a reload never opens one. */
	let actions = $state<Record<string, boolean>>({});
	$effect(() => {
		pickedName;
		actions = {};
	});
	const props = $derived({ ...args, ...actions });

	let search = $state("");
	let treeOpen = $state(false);
	const needle = $derived(search.trim().toLowerCase());
	const filtered = $derived(
		TREE.map((t) => ({
			...t,
			items: needle && !t.section.title.toLowerCase().includes(needle) ? t.items.filter((i) => i.name.toLowerCase().includes(needle)) : t.items,
		})).filter((t) => t.items.length > 0 || (!needle && t.section.covers.length === 0)),
	);

	function go(params: Record<string, string | null>, keep = true) {
		const next = new URLSearchParams(keep ? q.toString() : "");
		for (const [k, v] of Object.entries(params)) {
			if (v === null || v === "") next.delete(k);
			else next.set(k, v);
		}
		const qs = next.toString();
		return goto(`/design-system${qs ? `?${qs}` : ""}`, { replace: keep, reset: false });
	}
	const pick = (name: string) => {
		treeOpen = false;
		return goto(`/design-system?c=${encodeURIComponent(name)}${theme !== "light" ? `&theme=${theme}` : ""}${scale !== "compact" ? `&scale=${scale}` : ""}`, { reset: true });
	};
	function setArg(key: string, value: string | number | boolean) {
		if (!story) return;
		void go({ [key]: String(value) === String(story.args[key]) ? null : String(value) });
	}
	async function act(key: string) {
		actions[key] = false;
		await tick();
		actions[key] = true;
	}
	const merged = (preset: Args): Args => ({ ...(story?.args ?? {}), ...preset });

	const WIDTHS: Record<string, number | null> = { phone: 390, tablet: 768, desktop: 1280, fit: null };
	const SURFACE: Record<string, string> = { surface: "bg-(--panel)", bg: "bg-bg", paper: "bg-(--panel) paper", canvas: "bg-bg canvas-dots" };
	const frameWidth = $derived(WIDTHS[viewport] ?? null);
	const surface = $derived(background !== "surface" ? background : (story?.surface === "deep" ? "bg" : story?.surface === "dark" || !story?.surface ? "surface" : story.surface));
	const boxClass = $derived(`rounded-(--r-3) border border-line p-4 text-fg ${SURFACE[surface] ?? "bg-(--panel)"}`);
	const themes = $derived(theme === "both" ? (["light", "dark"] as const) : ([theme] as const));

	const SCALE_ITEMS = [
		{ value: "compact", label: "Compact 13" },
		{ value: "comfortable", label: "Comfortable 14" },
	];
	const THEME_ITEMS = [
		{ value: "light", label: "Light" },
		{ value: "dark", label: "Dark" },
		{ value: "both", label: "Side by side" },
	];
	const VIEWPORT_ITEMS = [
		{ value: "phone", label: "Phone 390" },
		{ value: "tablet", label: "Tablet 768" },
		{ value: "desktop", label: "Desktop 1280" },
		{ value: "fit", label: "Fit" },
	];
	const BG_ITEMS = [
		{ value: "surface", label: "Surface" },
		{ value: "bg", label: "Background" },
		{ value: "paper", label: "Paper" },
		{ value: "canvas", label: "Canvas dots" },
	];
	const TABS = [
		{ value: "canvas", label: "Canvas" },
		{ value: "states", label: "All states" },
		{ value: "docs", label: "Docs" },
	];
	const title = $derived(story?.title ?? pickedName ?? pickedSection?.title ?? "Overview");
</script>

<svelte:head><title>{title}, Design system, Yard</title></svelte:head>

{#snippet toolbarSelect(label: string, value: string, items: { value: string; label: string }[], key: string)}
	<label class="flex min-w-0 items-center gap-1.5 text-(length:--text-sm)/(--lh) text-(--text-2)">
		{label}
		<select
			class="h-8 min-w-0 rounded-(--r-2) border border-line bg-(--panel) px-2 text-(length:--text-sm)/(--lh) text-fg"
			{value}
			onchange={(e) => go({ [key]: e.currentTarget.value === (key === "vp" ? "fit" : key === "bg" ? "surface" : key === "scale" ? "compact" : "light") ? null : e.currentTarget.value })}
		>
			{#each items as item (item.value)}<option value={item.value}>{item.label}</option>{/each}
		</select>
	</label>
{/snippet}

{#snippet preview(s: Story, p: Args, copy: "light" | "dark", width: number | null)}
	{@const Render = s.render}
	<div class="p-{copy} min-w-0 max-w-full overflow-x-auto {boxClass}" style:width={width ? `${width}px` : undefined} data-theme-copy={copy} data-component={s.component}>
		<!-- Grows while a dialog is open in it, so the dialog is seen whole instead of cut to the frame. -->
		<!-- A story with a frame height draws from the top, so a short card is not left floating mid-frame. -->
		<div class="relative flex min-h-[96px] flex-wrap items-center justify-start gap-3 [transform:translateZ(0)] overflow-hidden has-[[role=dialog]]:min-h-[640px] {s.frame?.height ? 'content-start' : ''}" data-portal-root style:width={s.frame?.width ? `${s.frame.width}px` : undefined} style:max-width={s.frame?.width ? "100%" : undefined} style:min-height={s.frame?.height ? `${s.frame.height}px` : undefined}>
			<Render {...p} />
		</div>
	</div>
{/snippet}

<!-- Dark picked: the page around the stories goes dark too, not only their canvases. -->
<div class="{theme === 'dark' ? 'p-dark' : ''} flex min-h-dvh flex-col bg-bg text-fg" data-scale={scale} data-catalog>
	<header class="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-[16px] py-[10px]">
		<Logo href="/" />
		<a href="/design-system" class="text-(length:--text-sm)/(--lh) font-medium text-fg">Design system</a>
		<button type="button" class="ml-auto inline-flex h-8 items-center gap-1.5 rounded-(--r-2) border border-line px-2.5 text-(length:--text-sm)/(--lh) md:hidden" aria-expanded={treeOpen} onclick={() => (treeOpen = !treeOpen)}>
			<Icon name="list" size={16} /> Components
		</button>
		<div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 md:ml-auto">
			{@render toolbarSelect("Theme", theme, THEME_ITEMS, "theme")}
			{@render toolbarSelect("Scale", scale, SCALE_ITEMS, "scale")}
			{#if story}
				{@render toolbarSelect("Viewport", viewport, VIEWPORT_ITEMS, "vp")}
				{@render toolbarSelect("Background", background, BG_ITEMS, "bg")}
			{/if}
		</div>
	</header>

	<div class="flex min-h-0 min-w-0 flex-1">
		<nav class="{treeOpen ? 'flex' : 'hidden'} w-full flex-none flex-col gap-1 overflow-auto border-r border-line bg-bg p-[12px] md:sticky md:top-0 md:flex md:h-dvh md:w-[250px]" aria-label="Components">
			<input
				type="search"
				placeholder="Search components"
				aria-label="Search components"
				bind:value={search}
				class="mb-2 h-8 w-full rounded-(--r-2) border border-line bg-(--panel) px-2.5 text-(length:--text-sm)/(--lh) text-fg placeholder:text-(--text-2)"
			/>
			<a href="/design-system" class="rounded-(--r-3) px-[10px] py-[6px] text-(length:--text-sm)/(--lh) {!pickedName && !sectionId ? 'bg-(--press) text-fg' : 'text-(--text-2) hover:bg-(--hover) hover:text-fg'}">Overview</a>
			{#each filtered as { section, items } (section.id)}
				<div class="mt-2 flex flex-col gap-px">
					<a href="/design-system?section={section.id}" class="flex min-h-7 items-center px-[10px] text-(length:--text-sm)/(--lh) font-medium {sectionId === section.id && !pickedName ? 'text-fg' : 'text-(--text-2) hover:text-fg'}">{section.title}</a>
					{#each items as item (item.name)}
						<a
							href="/design-system?c={encodeURIComponent(item.name)}"
							onclick={(e) => {
								e.preventDefault();
								void pick(item.name);
							}}
							aria-current={pickedName === item.name ? "page" : undefined}
							class="flex min-h-7 items-center justify-between rounded-(--r-2) pl-[20px] pr-2 text-(length:--text-sm)/(--lh) {pickedName === item.name ? 'bg-(--press) text-fg' : 'text-(--text-2) hover:bg-(--hover) hover:text-fg'}"
						>
							<span class="truncate">{item.name}</span>
							{#if item.story}<span class="size-1.5 flex-none rounded-full bg-accent" title="Has controls"></span>{/if}
						</a>
					{/each}
				</div>
			{/each}
			{#if filtered.length === 0}<span class="px-[10px] py-2 text-(length:--text-sm)/(--lh) text-(--text-2)">Nothing matches “{search}”.</span>{/if}
		</nav>

		<main class="{treeOpen ? 'hidden md:flex' : 'flex'} min-w-0 flex-1 flex-col gap-[20px] px-[16px] py-[20px] md:px-[32px]">
			{#if story}
				<div class="flex flex-col gap-1.5" data-section={sectionOf(story)}>
					<div class="flex flex-wrap items-baseline gap-x-3">
						<h1 class="m-0 text-h2 font-semibold">{story.title}</h1>
						<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{CATALOG.find((s) => s.id === sectionOf(story))?.title}</span>
					</div>
					{#if story.note}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{story.note}</p>{/if}
					<div class="mt-1 max-w-full overflow-x-auto"><Segmented items={TABS} value={tab} label="View" onchange={(v) => go({ tab: v === "canvas" ? null : v })} /></div>
				</div>

				{#if tab === "canvas"}
					<div class="flex min-w-0 flex-col gap-[16px] lg:flex-row lg:items-start">
						<div class="flex min-w-0 flex-1 flex-col gap-3">
							{#each themes as copy (copy)}
								{@render preview(story, props, copy, frameWidth)}
							{/each}
						</div>
						<aside class="flex w-full flex-none flex-col gap-3 rounded-(--r-3) border border-line bg-(--panel) p-3 lg:w-[280px]" aria-label="Controls">
							<span class="text-(length:--text-sm)/(--lh) font-medium">Controls</span>
							{#each Object.entries(story.argTypes) as [key, type] (key)}
								{@const label = type.label ?? key}
								{#if type.control === "action"}
									<Button variant="secondary" size="sm" onclick={() => act(key)}>{label}</Button>
								{:else if type.control === "boolean"}
									<label class="flex items-center justify-between gap-2 text-(length:--text-sm)/(--lh)">
										{label}
										<Toggle checked={args[key] === true} label={label} onchange={(v) => setArg(key, v)} />
									</label>
								{:else if type.control === "select"}
									<label class="flex flex-col gap-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
										{label}
										<select class="h-8 rounded-(--r-2) border border-line bg-bg px-2 text-(length:--text-sm)/(--lh) text-fg" value={String(args[key])} onchange={(e) => setArg(key, e.currentTarget.value)}>
											{#each type.options as o (o)}<option value={o}>{o}</option>{/each}
										</select>
									</label>
								{:else if type.control === "icon"}
																		<label class="flex flex-col gap-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
										{label}
										<select class="h-8 rounded-(--r-2) border border-line bg-bg px-2 text-(length:--text-sm)/(--lh) text-fg" value={String(args[key])} onchange={(e) => setArg(key, e.currentTarget.value)}>
											{#each ICON_NAMES as o (o)}<option value={o}>{o}</option>{/each}
										</select>
									</label>
								{:else if type.control === "range" || type.control === "number"}
									<label class="flex flex-col gap-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
										<span class="flex justify-between">{label}<span class="font-mono">{args[key]}</span></span>
										<input
											type={type.control === "range" ? "range" : "number"}
											min={type.min}
											max={type.max}
											step={type.step}
											value={Number(args[key])}
											oninput={(e) => setArg(key, Number(e.currentTarget.value))}
											class={type.control === "number" ? "h-8 rounded-(--r-2) border border-line bg-bg px-2 text-fg" : ""}
										/>
									</label>
								{:else}
									<label class="flex flex-col gap-1 text-(length:--text-sm)/(--lh) text-(--text-2)">
										{label}
										<input class="h-8 rounded-(--r-2) border border-line bg-bg px-2 text-(length:--text-sm)/(--lh) text-fg" value={String(args[key] ?? "")} oninput={(e) => setArg(key, e.currentTarget.value)} />
									</label>
								{/if}
							{/each}
							<Button variant="ghost" size="sm" onclick={() => go({ ...Object.fromEntries(Object.keys(story.argTypes).map((k) => [k, null])) })}>Reset</Button>
						</aside>
					</div>
				{:else if tab === "states"}
					{#if story.presets && Object.keys(story.presets).length}
						<div class="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
							{#each Object.entries(story.presets) as [name, preset] (name)}
								<section class="flex min-w-0 flex-col gap-1.5">
									<h2 class="m-0 text-(length:--text-sm)/(--lh) font-medium text-(--text-2)">{name}</h2>
									{#each themes as copy (copy)}
										{@render preview(story, merged(preset), copy, null)}
									{/each}
								</section>
							{/each}
						</div>
					{:else}
						<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">This component has no named states yet.</p>
					{/if}
				{:else}
					<div class="flex max-w-[760px] flex-col gap-4">
						{#if story.note}<p class="m-0 text-(length:--text-md)/(--lh)">{story.note}</p>{/if}
						<table class="w-full border-collapse text-left text-(length:--text-sm)/(--lh)">
							<thead><tr class="border-b border-line text-(--text-2)"><th class="py-1.5 pr-3 font-medium">Prop</th><th class="py-1.5 pr-3 font-medium">Control</th><th class="py-1.5 pr-3 font-medium">Options</th><th class="py-1.5 font-medium">Default</th></tr></thead>
							<tbody>
								{#each Object.entries(story.argTypes) as [key, type] (key)}
									<tr class="border-b border-line align-top">
										<td class="py-1.5 pr-3 font-mono">{key}</td>
										<td class="py-1.5 pr-3">{type.control}</td>
										<td class="py-1.5 pr-3 text-(--text-2)">{type.control === "select" ? type.options.join(" · ") : type.control === "range" || type.control === "number" ? `${type.min ?? ""}–${type.max ?? ""}` : ""}</td>
										<td class="py-1.5 font-mono">{type.control === "action" ? "" : String(story.args[key] ?? "")}</td>
									</tr>
								{/each}
							</tbody>
						</table>
						{#if story.tokens?.length}
							<div class="flex flex-wrap items-center gap-2"><span class="text-(length:--text-sm)/(--lh) text-(--text-2)">Tokens</span>{#each story.tokens as t (t)}<Tag>{t}</Tag>{/each}</div>
						{/if}
					</div>
				{/if}
			{:else if shownSection}
				{@const Section = shownSection.component}
				<div class="flex flex-col gap-[18px]" data-section={shownSection.id}>
					<div class="flex flex-col gap-[6px]">
						<h1 class="m-0 text-h2 font-semibold">{shownSection.title}</h1>
						<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{shownSection.blurb}</p>
					</div>
					{#if Section}<Section catalog={CATALOG} {resolveSection} />{/if}
					{#each STORIES.filter((s) => sectionOf(s) === shownSection.id) as s (s.title)}
						<section id={s.component} class="flex min-w-0 flex-col gap-2">
							<h2 class="m-0 text-(length:--text-md)/(--lh) font-semibold"><a href="/design-system?c={encodeURIComponent(s.component)}">{s.title}</a></h2>
							<div class="grid min-w-0 grid-cols-1 gap-3 {theme === 'both' ? 'xl:grid-cols-2' : ''}">
								{#each themes as copy (copy)}{@render preview(s, s.args, copy, null)}{/each}
							</div>
						</section>
					{/each}
				</div>
			{:else}
				<div class="flex flex-col gap-1.5">
					<h1 class="m-0 text-h2 font-semibold">Design system</h1>
					<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{CATALOG.length} sections, {PRESENTED} components, {STORIES.length} with live controls. Pick one in the tree.</p>
				</div>
				<div class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3" data-section="overview">
					{#each TREE as { section, items } (section.id)}
						{@const first = items[0]}
						<a
							href={first ? `/design-system?c=${encodeURIComponent(first.name)}` : `/design-system?section=${section.id}`}
							class="flex min-w-0 flex-col gap-1.5 rounded-(--r-3) border border-line bg-(--panel) p-4 hover:bg-(--hover)"
						>
							<span class="text-(length:--text-md)/(--lh) font-semibold">{section.title}</span>
							<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{section.blurb}</span>
							<span class="mt-1 text-(length:--text-sm)/(--lh) text-(--text-2)">{items.length} components · {items.filter((i) => i.story).length} with controls</span>
						</a>
					{/each}
				</div>
			{/if}
		</main>
	</div>
</div>
