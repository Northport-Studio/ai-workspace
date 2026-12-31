<script lang="ts">
	/*
	 * The Mods page in the new shell (plan O31; `/[org]/mods` and `/[org]/[KEY]/mods`): every mod the project can see,
	 * a list beside the selected one's panel. The head says how many are on and off and switches between all, the
	 * org's and the person's own; chips filter by kind. Stateless: the route makes the list (`ModsListState`).
	 */
	import type { ModSummary } from "@yard/shared/contract";
	import { Alert, Button, EmptyState, Icon, Segmented, Skeleton } from "@yard/shared/ui";
	import MakeModDialog from "../MakeModDialog.svelte";
	import AskModAi from "../AskModAi.svelte";
	import type { MakeHow, MakeModState } from "../make-mod-dialog.svelte.ts";
	import ModSwitchAskDialog from "../ModSwitchAskDialog.svelte";
	import ModPanel from "./ModPanel.svelte";
	import ModRow from "./ModRow.svelte";
	import type { ModsListState } from "./mods-list.svelte.ts";
	import { foldedPlace, modIcon, type ModLevel, type ModScope } from "./mods-list.ts";

	interface Props {
		list: ModsListState;
		orgName: string;
		/** The project the mods are seen from: its name, and where its mod pages and the editor draw (`/[org]/[KEY]`). */
		projectName: string;
		base: string;
		canEdit: boolean;
		/** The mod in the panel, and whether it was picked (`?mod=`) rather than the first one shown. */
		selected: ModSummary | null;
		picked: boolean;
		addHref: string;
		/** Make a mod: its dialog while open (the route's), and whether "The org" can be picked. */
		making: MakeModState | null;
		canOrg: boolean;
		onmake: () => void;
		onmakeclose: () => void;
		/** "Make a mod with AI" (what it should do, to the editor's chat or a project) and a panel's "Change it with AI" and "Copy as a new mod". */
		onask?: (text: string, how: MakeHow) => void;
		onchange?: (mod: ModSummary, text: string, how: MakeHow) => Promise<unknown> | void;
		oncopy?: (mod: ModSummary) => void;
		/** On All projects: the other projects to see the mods from. */
		switcher?: import("svelte").Snippet;
		onselect: (id: string | null) => void;
		oncatalog: () => void;
	}

	let { list, orgName, projectName, base, canEdit, selected, picked, addHref, making, canOrg, onmake, onmakeclose, onask, onchange, oncopy, switcher, onselect, oncatalog }: Props = $props();

	const scopes = $derived([
		{ value: "all", label: "All" },
		{ value: "shared", label: orgName, title: `On or off for everyone in ${projectName}` },
		{ value: "me", label: "Just me", title: "Your own mods, and the ones you switched for yourself" },
		{ value: "catalog", label: "Catalog", title: "Mods to add from GitHub" },
	]);
	function scopeTo(value: string): void {
		if (value === "catalog") oncatalog();
		else list.setScope(value as ModScope);
	}
	const turn = (mod: ModSummary, scope: ModLevel, on: boolean) => void list.turn(mod, scope, on);
</script>

{#snippet rows(mods: ModSummary[])}
	<ul class="p-list lined mods-rows">
		{#each mods as mod (mod.id)}
			<ModRow {mod} selected={selected?.id === mod.id} {canEdit} onselect={() => onselect(mod.id)} onturn={(scope, on) => turn(mod, scope, on)} />
		{/each}
	</ul>
{/snippet}

<div class="mods" data-view="mods">
	<div class="p-main-head">
		<div class="p-main-title"><Icon name="puzzle" size="md" />Mods</div>
		<span class="p-c3 p-sm" data-mods-count>{list.counts.on} on · {list.counts.off} off</span>
		<Segmented items={scopes} value={list.scope} onchange={scopeTo} role="tabs" size="sm" label="Whose mods" />
		<div class="p-main-actions">
			<Button variant="ghost" size="sm" href="/docs/mods/mods">How mods work</Button>
			{#if canEdit}<Button size="sm" icon="github" href={addHref} data-mods-add>Add from GitHub</Button>{/if}
			{#if canEdit}<Button variant="primary" size="sm" icon="pencil" onclick={onmake} data-make-mod-open>Make a mod</Button>{/if}
		</div>
	</div>

	<div class="mods-body">
		<div class="p-main-body" data-scroll>
			<div class="p-pg p-vstack p-gap14 mods-col">
				<div class="p-card mods-basic" data-mods-basic>
					<p class="p-c2 p-sm"><b>Everything in Yard is a mod</b>, even the sidebar and the composer. All are on unless you switch them off; your data stays.</p>
					<Button size="sm" onclick={() => (list.offOnly = !list.offOnly)} data-mods-off>{list.offOnly ? "Show all" : "Show what's off"}</Button>
				</div>

				{#if canEdit && onask}
					<AskModAi label="Make a mod with AI" placeholder="Say what it should do: a card for Stripe payouts in chats, a Linear sync, a checklist before every release…" onchat={(text) => onask(text, "chat")} onproject={(text) => onask(text, "project")} />
				{/if}

				{#if switcher}<div class="mods-from">{@render switcher()}</div>{/if}

				<div class="p-chips" role="group" aria-label="Kinds" data-mods-kinds>
					{#each list.chips as chip (chip.id)}
						{@const on = list.kind === chip.id}
						<button type="button" class={["p-btn sm", on ? "is-press" : "ghost"]} aria-pressed={on} onclick={() => list.setKind(chip.id)} data-mods-kind={chip.id}>
							{chip.label}{#if chip.id === "all"}<span class="p-c3">{chip.count}</span>{/if}
						</button>
					{/each}
				</div>

				{#if list.pending.length}
					<section class="p-card" aria-labelledby="mods-pending" data-mods-pending>
						<div class="p-card-head" id="mods-pending"><Icon name="pencil" class="p-i" />Being made<span class="p-c3">{list.pending.length}</span></div>
						<ul class="p-list lined mods-rows">
							{#each list.pending as mod (mod.id)}
								<li data-mod-pending={mod.id}>
									<a class="p-row tall" href={`${base}/mods/${mod.id}/edit`}>
										<span class="p-kind sm k-auto"><Icon name="pencil" size="sm" class="p-i" /></span>
										<span class="p-row-main"><span class="p-row-title p-ell">{mod.name}</span><span class="p-row-sub p-ell">{mod.summary}{mod.by ? ` · ${mod.by}` : ""}</span></span>
										<span class={["p-badge", mod.status === "refining" ? "accent" : "warning"]}>{mod.status === "refining" ? "Sent back" : "Draft to review"}</span>
										{#if mod.problems}<span class="p-badge danger">{mod.problems} problem{mod.problems === 1 ? "" : "s"}</span>{/if}
									</a>
								</li>
							{/each}
						</ul>
					</section>
				{/if}

				{#if list.loading}
					<div class="p-card p-vstack" aria-busy="true"><Skeleton shape="title" width="30%" /><Skeleton /><Skeleton /><Skeleton width="60%" /></div>
				{:else if list.error}
					<Alert tone="danger" title="The mods did not load">{list.error}</Alert>
				{:else if !list.shown.length}
					<EmptyState title={list.offOnly ? "Nothing here is off" : "No mod here yet"} icon="puzzle" size="sm">
						{list.offOnly ? "Every mod you can see is on." : "Add one from GitHub, or make one with an agent."}
					</EmptyState>
				{:else}
					{@const sections = list.sections}
					{#if sections.builtIn.length}
						<section class="p-card" aria-labelledby="mods-builtin" data-mods-builtin>
							<div class="p-card-head" id="mods-builtin"><Icon name="box" class="p-i" />Built into Yard<span class="p-c3">made with the same parts as yours</span></div>
							{@render rows(sections.builtIn)}
							{#if sections.hidden.length}
								<button type="button" class="p-btn ghost sm mods-more" onclick={() => (list.allBuiltIn = true)} data-mods-more>
									+ {sections.hidden.length} more built in: {sections.hidden.slice(0, 7).map((m) => m.name).join(", ")}{sections.hidden.length > 7 ? "…" : ""}
								</button>
							{/if}
						</section>
					{/if}
					{#if sections.added.length}
						<section class="p-card" aria-labelledby="mods-added" data-mods-added>
							<div class="p-card-head" id="mods-added"><Icon name="plus" class="p-i" />Added<span class="p-c3">{sections.added.length}</span></div>
							{@render rows(sections.added)}
						</section>
					{/if}
					{#if sections.folded.length}
						<!-- Mods that folded into a core app (O35): where each went, its old pages redirect there, its data stays. -->
						<section class="p-card" aria-labelledby="mods-folded" data-mods-folded>
							<div class="p-card-head" id="mods-folded"><Icon name="check" class="p-i" />Part of Yard now<span class="p-c3">their pages and data moved into Yard's apps</span></div>
							<ul class="p-list lined mods-rows">
								{#each sections.folded as mod (mod.id)}
									{@const place = foldedPlace(base, mod.foldedInto!)}
									<li class={["p-row tall mods-folded-row", selected?.id === mod.id && "is-selected"]} data-mod-row={mod.id} data-mod-folded={mod.foldedInto}>
										<button type="button" class="mods-folded-select" onclick={() => onselect(mod.id)} data-mod-select={mod.id}>
											<span class="p-kind sm k-repo"><Icon name={modIcon(mod)} size="sm" class="p-i" /></span>
											<span class="p-row-main">
												<span class="p-row-title p-ell">{mod.name}</span>
												<span class="p-row-sub p-ell">Now part of {place.label}</span>
											</span>
										</button>
										<Button variant="ghost" size="sm" icon="arrow-right" href={place.href} label={`Open ${place.label}`}>{place.label}</Button>
									</li>
								{/each}
							</ul>
						</section>
					{/if}
				{/if}
			</div>
		</div>

		{#if selected}
			{@const mod = selected}
			{#if picked}<button type="button" class="mods-scrim" aria-label="Close" onclick={() => onselect(null)}></button>{/if}
			<aside class={["mods-panel", !picked && "is-auto"]} aria-label={mod.name} data-mods-panel>
				{#if mod.foldedInto}
					{@const place = foldedPlace(base, mod.foldedInto)}
					<div class="p-vstack p-gap14 mods-folded-panel" data-mod-panel={mod.id} data-mod-folded={mod.foldedInto}>
						<div class="p-main-title"><Icon name={modIcon(mod)} size="md" />{mod.name}<span class="p-badge accent">Part of {place.label}</span></div>
						<p class="p-c2 p-sm">{mod.name} is part of {place.label} now: it can't be turned on or off. Its pages open {place.label}, and everything it held is there.</p>
						{#if mod.description}<p class="p-c3 p-sm">{mod.description}</p>{/if}
						<div class="p-hstack">
							<Button variant="primary" size="sm" icon="arrow-right" href={place.href}>Open {place.label}</Button>
							<Button variant="ghost" size="sm" onclick={() => onselect(null)}>Close</Button>
						</div>
					</div>
				{:else}
					<ModPanel {mod} {base} {canEdit} workspaceName={projectName} onturn={(scope, on) => turn(mod, scope, on)} onclose={() => onselect(null)} onask={onchange && ((text, how) => onchange(mod, text, how))} oncopy={oncopy && (() => oncopy(mod))} />
				{/if}
			</aside>
		{/if}
	</div>
</div>

<ModSwitchAskDialog ask={list.ask} />
{#if making}<MakeModDialog model={making} {canOrg} onclose={onmakeclose} />{/if}

<style>
	.mods {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
		min-width: 0;
	}
	.mods-body {
		display: flex;
		flex: 1;
		min-height: 0;
	}
	.mods-body > .p-main-body {
		flex: 1;
		min-width: 0;
		overflow-y: auto;
	}
	.mods-col {
		max-width: 880px;
	}
	.mods-basic {
		display: flex;
		align-items: center;
		gap: var(--s4);
		padding: var(--s3) var(--s4);
	}
	.mods-basic p {
		flex: 1;
		margin: 0;
	}
	.mods-rows {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.mods-folded-row {
		gap: var(--s3);
	}
	.mods-folded-select {
		display: flex;
		flex: 1;
		min-width: 0;
		align-items: center;
		gap: var(--s3);
		padding: 0;
		border: 0;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.mods-folded-panel {
		padding: var(--s5);
	}
	.mods-folded-panel p {
		margin: 0;
	}
	.mods-more {
		justify-content: flex-start;
		margin: var(--s1) var(--s2) var(--s2);
	}
	.mods-panel {
		width: 380px;
		flex: none;
		min-height: 0;
		overflow-y: auto;
		border-left: 1px solid var(--line);
		background: var(--bg);
	}
	.mods-scrim {
		display: none;
	}
	@media (max-width: 767px) {
		/* On a phone the head wraps: the title and counts, then whose mods, then the actions. */
		.mods > .p-main-head {
			flex-wrap: wrap;
			height: auto;
			padding-block: var(--s2);
		}
		.mods > .p-main-head .p-main-actions {
			margin-left: 0;
			flex-wrap: wrap;
		}
	}
	@media (max-width: 1023px) {
		.mods-panel {
			position: fixed;
			inset: auto 0 0 0;
			z-index: 40;
			width: 100%;
			max-height: 85vh;
			border-left: 0;
			border-top: 1px solid var(--line);
			border-radius: var(--r-3) var(--r-3) 0 0;
		}
		.mods-panel.is-auto {
			display: none;
		}
		.mods-scrim {
			display: block;
			position: fixed;
			inset: 0;
			z-index: 30;
			border: 0;
			background: var(--scrim, rgb(0 0 0 / 0.3));
		}
	}
</style>
