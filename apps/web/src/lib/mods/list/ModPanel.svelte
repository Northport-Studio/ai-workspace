<script lang="ts">
	/*
	 * The panel beside the Mods list for the selected mod: its switch, who has it (everyone in the workspace, and the
	 * person's own choice over it), where it shows up, its settings (on its page), and Open its files / Copy as a new
	 * mod (By Yard's: the editor makes a copy on the first change). "Change it with AI" has an agent change it, in the
	 * mod editor's chat or as a project. On a phone it is a sheet over the list.
	 */
	import type { ModSummary } from "@yard/shared/contract";
	import AskModAi from "../AskModAi.svelte";
	import { Button, Icon, IconButton, Status, Toggle } from "@yard/shared/ui";
	import ModDeps from "../ModDeps.svelte";
	import { sourceLabel } from "../project-mods.svelte.ts";
	import { modHref, modIcon, modLevel, onForWorkspace, rowSwitch, whereItShows, type ModLevel } from "./mods-list.ts";

	interface Props {
		mod: ModSummary;
		/** `/<org>/w/<workspace>`. */
		base: string;
		/** Where the mod page draws (`/[org]/[KEY]`, O32); defaults to `base`. */
		pageBase?: string;
		canEdit: boolean;
		/** Whom "everyone" is: the workspace's name. */
		workspaceName: string;
		onturn: (scope: ModLevel, on: boolean) => void;
		onclose: () => void;
		/** "Change it with AI": an agent changes the mod, in the editor's chat or as a project. */
		onask?: (text: string, how: "chat" | "project") => Promise<unknown> | void;
		/** "Copy as a new mod". */
		oncopy?: () => void;
	}

	let { mod, base, pageBase, canEdit, workspaceName, onturn, onclose, onask, oncopy }: Props = $props();

	const toggle = $derived(rowSwitch(mod, canEdit));
	const level = $derived(modLevel(mod));
	const forEveryone = $derived(onForWorkspace(mod));
	const mine = $derived(mod.installs.find((i) => i.scope === "user"));
	const where = $derived(whereItShows(mod));
	const href = $derived(modHref(pageBase ?? base, mod));
	const broken = $derived(mod.problems.length > 0);
	const subtitle = $derived([mod.source === "byyard" ? "built in" : sourceLabel(mod).toLowerCase(), `v${mod.version}`, mod.source === "byyard" ? "" : mod.by ? `by ${mod.by}` : ""].filter(Boolean).join(" · "));
	const whoLine = $derived(
		mod.home === "user"
			? "Your own mod: only you have it."
			: mine
				? `You switched it ${mine.enabled ? "on" : "off"} for yourself, over the workspace's choice (${forEveryone ? "on" : "off"}).`
				: forEveryone
					? `On for everyone in ${workspaceName}. Members can switch it off for themselves.`
					: `Off for ${workspaceName}. You can still switch it on for yourself.`,
	);
</script>

<div class="flex flex-col gap-5 p-5" data-mod-panel={mod.id}>
	<div class="flex items-center gap-3">
		<span class="flex size-8 flex-none items-center justify-center rounded-(--r-2) bg-bg-subtle text-(--text-2)"><Icon name={modIcon(mod)} size={16} /></span>
		<div class="flex min-w-0 flex-1 flex-col">
			<span class="truncate text-h3 font-bold">{mod.name}</span>
			<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{subtitle}</span>
		</div>
		<Toggle checked={toggle.checked} label={`${mod.name} ${toggle.scope === "user" ? "for me" : "in this workspace"}`} disabled={broken} onchange={(on) => onturn(toggle.scope, on)} />
		<span class="lg:hidden"><IconButton label="Close" onclick={onclose}><Icon name="x" size={16} /></IconButton></span>
	</div>
	{#if mod.description}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{mod.description}</p>{/if}
	{#if broken || mod.openDrafts}
		<div class="flex flex-wrap items-center gap-2 text-(length:--text-sm)/(--lh)">
			{#if broken}<Status tone="danger" label={`${mod.problems.length} problem${mod.problems.length === 1 ? "" : "s"}`} />{/if}
			{#if mod.openDrafts}<Status tone="warn" label={`${mod.openDrafts} draft${mod.openDrafts === 1 ? "" : "s"} to review`} />{/if}
			<a {href}>See on its page</a>
		</div>
	{/if}

	<section class="flex flex-col gap-2" aria-labelledby="mod-panel-who">
		<h3 id="mod-panel-who" class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">Who has it</h3>
		{#if mod.home !== "user"}
			<div class="flex flex-col divide-y divide-line rounded-(--r-2) border border-line">
				<label class="flex items-center gap-3 px-3 py-2 text-(length:--text-sm)/(--lh) {level === 'workspace' ? 'bg-(--panel)' : ''}">
					<span class="flex-1">Everyone in {workspaceName}</span>
					<Toggle checked={forEveryone} label={`${mod.name} in this workspace`} disabled={!canEdit || broken} onchange={(on) => onturn("workspace", on)} />
				</label>
				<label class="flex items-center gap-3 px-3 py-2 text-(length:--text-sm)/(--lh) {level === 'user' ? 'bg-(--panel)' : ''}">
					<span class="flex-1">Just me</span>
					<Toggle checked={mod.on} label={`${mod.name} for me`} disabled={broken} onchange={(on) => onturn("user", on)} />
				</label>
			</div>
		{/if}
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-mod-who>{whoLine}</p>
	</section>

	<section class="flex flex-col gap-2" aria-labelledby="mod-panel-where">
		<h3 id="mod-panel-where" class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">Where it shows up</h3>
		{#if where.length}
			<ul class="m-0 flex list-none flex-col gap-1.5 p-0 text-(length:--text-sm)/(--lh)">
				{#each where as line, i (i)}
					<li class="flex items-center gap-2"><span class="flex-none rounded-(--r-2) bg-(--panel) px-1.5 py-0.5 text-(length:--text-sm)/(--lh) text-(--text-2)">{line.tag}</span>{line.where}</li>
				{/each}
			</ul>
		{:else}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Nowhere on screen: it adds kinds, actions or systems.</p>
		{/if}
	</section>

	{#if mod.needsMods?.length || mod.neededBy?.length}
		<section class="flex flex-col gap-2" aria-labelledby="mod-panel-deps">
			<h3 id="mod-panel-deps" class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">Other mods</h3>
			<ModDeps name={mod.name} needs={mod.needsMods ?? []} neededBy={mod.neededBy ?? []} href={(id) => `${pageBase ?? base}/mods/${id}`} />
		</section>
	{/if}

	<section class="flex flex-col gap-2" aria-labelledby="mod-panel-settings">
		<h3 id="mod-panel-settings" class="m-0 text-(length:--text-sm)/(--lh) font-semibold text-(--text-2)">Settings</h3>
		<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Its settings, secrets and connections are on its page.</p>
		<div><Button variant="secondary" size="sm" href={`${href}#mod-setup`} data-mod-panel-settings><Icon name="settings" size={16} />Settings</Button></div>
	</section>

	{#if onask && canEdit && mod.source !== "github"}
		<AskModAi label={`Change ${mod.name} with AI`} placeholder={mod.source === "byyard" ? `What should ${mod.name} do differently here? The change becomes this workspace's copy; Yard's own stays.` : `What should ${mod.name} do differently?`} onchat={(text) => onask(text, "chat")} onproject={(text) => onask(text, "project")} />
	{/if}
	<div class="flex flex-wrap gap-2">
		<Button variant="secondary" size="sm" {href} data-mod-panel-open>Open</Button>
		<Button variant="secondary" size="sm" href={`${pageBase ?? base}/mods/${mod.id}/edit`} data-mod-panel-files><Icon name="code" size={16} />Open its files</Button>
		{#if oncopy && canEdit}<Button variant="secondary" size="sm" onclick={oncopy} data-mod-panel-copy><Icon name="copy" size={16} />Copy as a new mod</Button>{/if}
	</div>
</div>
