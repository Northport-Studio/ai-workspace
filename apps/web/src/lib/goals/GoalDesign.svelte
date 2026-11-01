<script lang="ts">
	/* The Design tab of a goal: research, rules, the design system and the preview screens. */
	import { Button, Composer, Icon, Modal, PrototypeScreenCard, Segmented, Spinner, ZoomImage } from "@yard/shared/ui";
	import type { GoalDto } from "#lib/state/goals.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { GoalDesignState, safeColor, type DesignTab } from "./goal-design.svelte.ts";

	interface Props {
		session: WorkspaceSession;
		goal: GoalDto;
		canEdit: boolean;
	}

	let { session, goal, canEdit }: Props = $props();

	const view = $derived(new GoalDesignState(session, goal.slug));
	// Read again when the agent makes a round, or the goal otherwise changes. Before the design phase there are no
	// files to read: nothing is asked for (a missing file would only be a failed request).
	$effect(() => {
		void goal.designRound;
		void goal.updatedAt;
		if (goal.phase === "design" || goal.designRound > 0 || goal.designKeptAt) void view.load();
		else view.none();
	});

	const refs = $derived(view.references);
	const kept = $derived(refs.filter((r) => r.kept));
	const rules = $derived(view.ruleList);
	const slop = $derived(rules.filter((r) => r.slop).length);
	const manifest = $derived(view.manifest);
	const screens = $derived(manifest?.screens ?? []);
	const round = $derived(manifest?.round ?? goal.designRound);
	/** The stage that builds from this design: the first one not done yet. */
	const buildingStage = $derived(goal.stages.find((s) => s.state === "planned" || s.state === "building" || s.state === "paused")?.index ?? 1);
	const isKept = $derived(!!goal.designKeptAt);

	const tabs = $derived([
		{ value: "research", label: `Research ${refs.length}` },
		{ value: "rules", label: `Rules ${rules.length}` },
		{ value: "system", label: "Design system" },
		{ value: "screens", label: `Preview screens ${screens.length}` },
	]);

	const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
	const fail = (message: string) => session.toast(message, "error");
	const refine = async () => {
		if (await view.refine(goal.chatId, fail)) session.toast("Sent to the goal agent: it makes the next round from your comments.");
	};
</script>

{#snippet loading(what: string)}
	<div class="flex items-center gap-2 p-4 text-small text-fg-muted"><Spinner size={16} />Reading {what}…</div>
{/snippet}

{#snippet empty(text: string)}
	<p class="m-0 p-4 text-body text-fg-muted">{text}</p>
{/snippet}

{#snippet failed(error: string)}
	<p class="m-0 p-4 text-small text-danger-text">{error}</p>
{/snippet}

{#snippet cardHead(title: string, aside: string)}
	<header class="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-2 pl-4 pr-2">
		<h2 class="m-0 min-w-0 flex-1 text-body font-semibold text-fg">{title}</h2>
		{#if aside}<span class="text-small text-fg-muted">{aside}</span>{/if}
	</header>
{/snippet}

{#snippet screensCard()}
	<section class="flex min-w-0 flex-col rounded-panel border border-line bg-surface" data-goal-design-screens={screens.length}>
		<header class="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line py-2 pl-4 pr-2">
			<h2 class="m-0 min-w-0 flex-1 text-body font-semibold text-fg">Preview screens</h2>
			{#if manifest}<span class="text-small text-fg-muted">Round {manifest.round} · {plural(view.commentCount, "comment")}</span>{/if}
			{#if canEdit && manifest && !isKept}
				<span data-goal-design-refine><Button variant="primary" size="sm" disabled={view.commentCount === 0 || !goal.chatId} loading={view.refining} onclick={refine}>Refine</Button></span>
			{/if}
		</header>
		{#if view.screens.state === "loading"}
			{@render loading("the screens")}
		{:else if view.screens.state === "missing"}
			{@render empty("The agent has not built preview screens yet.")}
		{:else if view.screens.state === "error"}
			{@render failed(view.screens.error)}
		{:else}
			<div class="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4 p-4">
				{#each screens as screen (screen.id)}
					{@const list = view.comments[screen.id] ?? []}
					<div class="min-w-0" data-goal-design-screen={screen.id}>
						<PrototypeScreenCard
							card={{ id: screen.id, name: screen.name, src: view.src(screen.image), comments: list.length, kept: true }}
							canEdit={canEdit && !isKept}
							keepable={false}
							commentsOpen={view.commenting === screen.id}
							onopen={() => (view.zoomed = screen.id)}
							oncomments={() => (view.commenting = view.commenting === screen.id ? null : screen.id)}
							onkept={() => {}}
						/>
					</div>
				{/each}
			</div>
			{#if view.commenting}
				{@const screen = screens.find((s) => s.id === view.commenting)}
				{#if screen}
					<div class="flex flex-col gap-2 border-t border-line p-4" data-goal-design-comments={screen.id}>
						<span class="text-small font-semibold text-fg">Comments on {screen.name}</span>
						{#each view.comments[screen.id] ?? [] as text, i (i)}
							<div class="flex items-start gap-2 rounded-control bg-bg-subtle px-3 py-2 text-small text-fg">
								<span class="min-w-0 flex-1 [overflow-wrap:anywhere]">{text}</span>
								<button type="button" class="flex-none border-none bg-transparent p-0 text-fg-muted hover:text-fg" aria-label="Remove comment" onclick={() => view.removeComment(screen.id, i)}><Icon name="close" size={14} /></button>
							</div>
						{/each}
						<Composer variant="comment" label="Comment" placeholder="What should change on this screen?" rows={2} value={view.drafts[screen.id] ?? ""} oninput={(v) => (view.drafts[screen.id] = v)} onsend={() => view.comment(screen.id)} oncancel={() => (view.commenting = null)} />
						<div class="flex justify-end gap-1.5">
							<Button variant="secondary" size="sm" onclick={() => (view.commenting = null)}>Done</Button>
							<Button variant="primary" size="sm" disabled={!view.drafts[screen.id]?.trim()} onclick={() => view.comment(screen.id)}>Add comment</Button>
						</div>
					</div>
				{/if}
			{/if}
			<p class="m-0 px-4 pb-4 text-small text-fg-muted">
				{#if isKept}Kept: stage {buildingStage} builds the screens below with this design system.{:else}Static pages built with the design system below, like a prototype. Comment on a screen and press Refine; stage {buildingStage} builds the screens you keep.{/if}
			</p>
		{/if}
	</section>
{/snippet}

{#snippet zoom()}
	{@const screen = screens.find((s) => s.id === view.zoomed)}
	{#if screen}
		<Modal width={1120} label={screen.name} sheet onclose={() => (view.zoomed = null)} data-goal-design-zoom={screen.id}>
			<div class="flex min-h-0 flex-1 flex-col">
				<div class="flex flex-none items-center gap-2 border-b border-line py-2 pl-4 pr-2">
					<span class="min-w-0 flex-1 truncate text-body font-semibold text-fg">{screen.name}</span>
					{#if screen.page}<Button size="sm" variant="ghost" href={session.fileUrl(screen.page)} external><Icon name="external" size={16} />Open page</Button>{/if}
					<Button size="sm" variant="ghost" onclick={() => (view.zoomed = null)}>Close</Button>
				</div>
				<div class="min-h-0 flex-1 overflow-y-auto p-4"><ZoomImage src={view.src(screen.image)} alt={screen.name} canvas frame="w-full" controls="start" /></div>
			</div>
		</Modal>
	{/if}
{/snippet}

{#snippet systemCard()}
	{@const sys = view.system.state === "ok" ? view.system.value : null}
	<section class="flex min-w-0 flex-col rounded-panel border border-line bg-surface" data-goal-design-system>
		{@render cardHead("Design system", sys ? [sys.name, sys.draft !== null ? `draft ${sys.draft}` : ""].filter(Boolean).join(" · ") : "")}
		{#if view.system.state === "loading"}
			{@render loading("the design system")}
		{:else if view.system.state === "missing"}
			{@render empty("The agent has not drafted a design system yet.")}
		{:else if view.system.state === "error"}
			{@render failed(view.system.error)}
		{:else if sys}
			<div class="flex flex-col gap-4 p-4">
				{#if sys.colors.length}
					<ul class="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-x-4 gap-y-2 p-0">
						{#each sys.colors as color (color.name)}
							<li class="flex min-w-0 items-center gap-2 text-small">
								<!-- The swatch is the product's own colour (the agent's data), not one of ours. tokens-allow -->
								<span class="size-5 flex-none rounded-control border border-line" style:background={safeColor(color.value)}></span>
								<span class="text-fg">{color.name}</span>
								<span class="min-w-0 truncate font-mono text-fg-muted">{color.value}</span>
							</li>
						{/each}
					</ul>
				{/if}
				{#if sys.type.body || sys.type.ui || sys.type.code}
					<div class="flex flex-col gap-1 border-t border-line pt-4">
						<span class="text-h2 font-bold text-fg">General</span>
						{#if sys.type.body}<span class="text-body text-fg">{sys.type.body}</span>{/if}
						{#if sys.type.ui || sys.type.code}<span class="text-small text-fg-muted">{[sys.type.ui, sys.type.code].filter(Boolean).join(", ")}</span>{/if}
					</div>
				{/if}
				{#if sys.components.length}
					<div class="flex flex-wrap gap-2 border-t border-line pt-4">
						{#each sys.components as name (name)}
							<span class="inline-flex h-8 items-center rounded-control border border-line-strong bg-bg-subtle px-3 text-small font-medium text-fg">{name}</span>
						{/each}
					</div>
				{/if}
			</div>
		{/if}
	</section>
{/snippet}

{#snippet rulesCard(all: boolean)}
	{@const shown = all || view.allRules ? rules : rules.slice(0, 5)}
	<section class="flex min-w-0 flex-col rounded-panel border border-line bg-surface" data-goal-design-rules={rules.length}>
		{@render cardHead("Rules it designs by", rules.length ? `${plural(rules.length, "rule")} · ${slop} against AI slop` : "")}
		{#if view.rules.state === "loading"}
			{@render loading("the rules")}
		{:else if view.rules.state === "missing" || (view.rules.state === "ok" && !rules.length)}
			{@render empty("The agent has not written its rules yet.")}
		{:else if view.rules.state === "error"}
			{@render failed(view.rules.error)}
		{:else}
			<ul class="m-0 flex list-none flex-col gap-2 p-4">
				{#each shown as rule, i (i)}
					<li class="flex items-start gap-2 text-small text-fg">
						<Icon name="check" size={14} class="mt-1 flex-none text-ok-text" />
						<span class="min-w-0 flex-1">
							{rule.text}
							{#if rule.slop}<span class="ml-1 rounded-control bg-warn-bg px-1.5 text-small text-warn-text">slop</span>{/if}
							{#if rule.a11y}<span class="ml-1 rounded-control bg-info-bg px-1.5 text-small text-info-text">a11y</span>{/if}
							{#if rule.source && (all || view.allRules)}<span class="ml-1 text-fg-muted">· {rule.source}</span>{/if}
						</span>
					</li>
				{/each}
			</ul>
			{#if !all && rules.length > 5}
				<button type="button" class="mx-4 mb-4 self-start border-none bg-transparent p-0 text-small font-medium text-fg underline underline-offset-2" onclick={() => (view.allRules = !view.allRules)}>
					{view.allRules ? "Show fewer" : `Show all ${rules.length} rules and their sources`}
				</button>
			{/if}
		{/if}
	</section>
{/snippet}

{#snippet refsCard(all: boolean)}
	{@const shown = all ? refs : kept}
	<section class="flex min-w-0 flex-col rounded-panel border border-line bg-surface" data-goal-design-research={refs.length}>
		{@render cardHead("References it found", refs.length ? `You kept ${kept.length} of ${refs.length}` : "")}
		{#if view.research.state === "loading"}
			{@render loading("the research")}
		{:else if view.research.state === "missing" || (view.research.state === "ok" && !refs.length)}
			{@render empty("The agent has not researched yet.")}
		{:else if view.research.state === "error"}
			{@render failed(view.research.error)}
		{:else if !shown.length}
			{@render empty("None kept yet.")}
		{:else}
			<ul class="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4 p-4">
				{#each shown as ref, i (i)}
					<li class={["flex min-w-0 flex-col gap-1", !ref.kept && "opacity-60"]}>
						<div class="overflow-hidden rounded-control border border-line bg-bg-subtle">
							{#if ref.image}<img src={view.src(ref.image)} alt={ref.title} loading="lazy" class="block aspect-[16/10] w-full object-cover object-top" />{:else}<div class="grid aspect-[16/10] place-items-center text-fg-muted"><Icon name="image" size={20} /></div>{/if}
						</div>
						<span class="text-small font-semibold text-fg">{ref.title}</span>
						<span class="text-small text-fg-muted">
							{#if ref.url}<a href={ref.url} target="_blank" rel="noopener noreferrer" class="text-fg-muted underline underline-offset-2">{ref.source || "Source"}</a>{:else}{ref.source}{/if}{#if all && !ref.kept}&nbsp;· not kept{/if}
						</span>
						{#if all && ref.note}<span class="text-small text-fg-muted">{ref.note}</span>{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</section>
{/snippet}

<div class="flex min-w-0 flex-col gap-4" data-goal-design data-goal-design-round={round}>
	<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
		<div class="max-w-full overflow-x-auto"><Segmented label="Design" items={tabs} value={view.tab} onchange={(v) => (view.tab = v as DesignTab)} /></div>
		<span class="text-small text-fg-muted" data-goal-design-line>
			{#if isKept}<Icon name="check-circle" size={14} class="mr-1 inline align-[-2px] text-ok-text" />Kept · {/if}{round ? `Round ${round} of the design · stage ${buildingStage} builds from it` : "No round of the design yet"}
		</span>
	</div>

	{#if view.tab === "screens"}
		<div class="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
			<div class="flex min-w-0 flex-col gap-4">
				{@render screensCard()}
				{@render refsCard(false)}
			</div>
			<div class="flex min-w-0 flex-col gap-4">
				{@render systemCard()}
				{@render rulesCard(false)}
			</div>
		</div>
	{:else if view.tab === "research"}
		{@render refsCard(true)}
	{:else if view.tab === "rules"}
		{@render rulesCard(true)}
	{:else}
		{@render systemCard()}
	{/if}
</div>

{@render zoom()}
