<script lang="ts">
	/*
	 * One mod's whole page in Pane (plan O32): the head bar with Mods › name and the mod's actions, how it is doing and
	 * where it is on, the draft banner while a change waits, the ten tabs (`.p-tabs`), then the tab's cards. Stateless:
	 * the route makes the page's system (`mod-page.svelte.ts`) and passes it with the tab shown (`?tab=`) and where
	 * things are; moving to another tab, the editor or away is a callback.
	 */
	import type { ModFix } from "@yard/shared/contract";
	import DataTab from "./DataTab.svelte";
	import DraftBanner from "./DraftBanner.svelte";
	import HowTab from "./HowTab.svelte";
	import KeysTab from "./KeysTab.svelte";
	import ManifestTab from "./ManifestTab.svelte";
	import ModHeader from "./ModHeader.svelte";
	import ModTabs from "./ModTabs.svelte";
	import OverviewTab from "./OverviewTab.svelte";
	import RulesTab from "./RulesTab.svelte";
	import RunsTab from "./RunsTab.svelte";
	import SettingsTab from "./SettingsTab.svelte";
	import SetupTab from "./SetupTab.svelte";
	import WebhooksTab from "./WebhooksTab.svelte";
	import ModSwitchAskDialog from "../ModSwitchAskDialog.svelte";
	import { fixAction, type ModTab } from "./mod-page.ts";
	import type { ModPageState } from "./mod-page.svelte.ts";
	import "./mod-page.css";

	interface Props {
		model: ModPageState;
		tab: ModTab;
		/** The Mods list; a mod's page is `${modsHref}/<id>`. */
		modsHref: string;
		/** The mod's editor, where one may edit it (not a project's own mod); null when not. */
		editHref: string | null;
		/** The editor even where Edit is not offered: the draft's Edit by hand. */
		draftEditHref: string;
		publishHref: string;
		/** The person may turn it on for the whole project. */
		canEditWorkspace: boolean;
		onshow: (tab: ModTab) => void;
		/** Open the editor (a fix that says "change the mod"). */
		onedit: (href: string) => void;
		onremove: () => void;
	}
	let { model, tab, modsHref, editHref, draftEditHref, publishHref, canEditWorkspace, onshow, onedit, onremove }: Props = $props();
	const mod = $derived(model.mod);

	/** Report broken from the header: the Runs tab, reading the picked failed run, or the whole mod. */
	function report(): void {
		if (!model.report) model.reportMod();
		onshow("runs");
	}

	function fix(f: ModFix): void {
		const go = fixAction(f).go;
		if (!go) return;
		if ("tab" in go) {
			model.focusStep = go.step ?? null;
			onshow(go.tab === "setup" && !model.hasSetup ? "keys" : go.tab);
		} else if ("edit" in go) {
			if (editHref) onedit(editHref);
		} else void model.report?.send();
	}

	function keyStep(step: number | null): void {
		model.focusStep = step;
		onshow("setup");
	}
</script>

<div class="mod-detail" data-view="mod">
	{#if model.error}
		<div class="p-main-head"><div class="p-main-title p-crumbs"><a href={modsHref}>Mods</a></div></div>
		<div class="p-pg"><p class="p-banner danger" role="alert">{model.error}</p></div>
	{:else if !mod}
		<div class="p-main-head"><div class="p-main-title p-crumbs"><a href={modsHref}>Mods</a></div></div>
		<div class="p-pg"><p class="p-c2 p-sm">Loading…</p></div>
	{:else}
		<ModHeader
			{mod}
			base=""
			{modsHref}
			editHref={editHref ?? draftEditHref}
			{publishHref}
			busy={model.busy}
			{canEditWorkspace}
			progress={model.setup.progress}
			failedToday={model.runs?.failedToday ?? 0}
			lastRun={model.lastRun}
			onreport={report}
			onupdate={() => void model.update()}
			onremove={onremove}
			onturn={(scope, on) => void model.turn(scope, on)}
		/>
		{#if model.openDrafts[0]}
			{@const draft = model.openDrafts[0]}
			<div class="mod-banner">
				<DraftBanner
					{draft}
					more={model.openDrafts.length - 1}
					canEdit={mod.canEdit}
					busy={model.busy}
					editHref={editHref ?? draftEditHref}
					onreview={tab === "overview" ? undefined : () => onshow("overview")}
					ondecide={(decision) => void model.decide(draft, decision)}
				/>
			</div>
		{/if}
		<ModTabs tabs={model.tabs} {tab} counts={model.counts} onchange={onshow} />
		<div class="p-main-body" data-scroll>
			<div class="p-pg mod-body" id="mod-tab-panel" role="tabpanel" aria-labelledby={`mod-tab-${tab}`} data-mod-panel={tab}>
				{#if tab === "overview"}
					<OverviewTab {model} editHref={editHref ?? draftEditHref} {modsHref} ontab={onshow} />
				{:else if tab === "setup"}
					<SetupTab {model} onlater={() => onshow("overview")} />
				{:else if tab === "how"}
					<HowTab {model} ontab={onshow} />
				{:else if tab === "rules"}
					<RulesTab rules={model.rules} canEdit={mod.canEdit} {editHref} />
				{:else if tab === "settings"}
					<SettingsTab settings={model.settings} canEdit={mod.canEdit} {editHref} />
				{:else if tab === "data"}
					<DataTab {model} />
				{:else if tab === "keys"}
					<KeysTab setup={model.setup.setup} mine={mod.home === "user"} onstep={keyStep} reauth={model.setup.reauth} reauthBusy={!!model.setup.busy?.startsWith("oauth:")} onreauth={() => void model.setup.reauthorise().then((step) => step && keyStep(step))} />
				{:else if tab === "webhooks"}
					<WebhooksTab model={model.webhooks} canEdit={mod.canEdit} onreport={(webhook) => (model.reportWebhook(webhook), onshow("runs"))} />
				{:else if tab === "runs"}
					<RunsTab {model} onfix={fix} />
				{:else}
					<ManifestTab files={model.files} file={model.file} text={model.file ? (mod.files[model.file] ?? "") : ""} folder={`${mod.id}/`} onfile={(path) => (model.file = path)} />
				{/if}
			</div>
		</div>
	{/if}
</div>
<ModSwitchAskDialog ask={model.ask} />

<style>
	.mod-detail {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-width: 0;
		min-height: 0;
	}
	.mod-banner {
		padding: 0 var(--s4) var(--s2);
	}
	.mod-body {
		max-width: 1280px;
		padding-bottom: var(--s6);
	}
	.p-banner {
		margin: 0;
	}
</style>
