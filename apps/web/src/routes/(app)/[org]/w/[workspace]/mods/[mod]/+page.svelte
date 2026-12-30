<script lang="ts">
	/*
	 * One mod, as the prototype's mod screens: a header (Mods › name, version, how it is doing, its actions, where it is
	 * on), the draft line while a change waits, then a row of tabs, each a two- or three-column layout. Overview has
	 * the drafts (a line diff with Approve / Refine / Reject / Edit by hand) and the history; Runs has Report broken
	 * inline. The tab shown is `?tab=`. Logic: `#lib/mods/page/mod-page.svelte.ts`.
	 */
	import type { ModFix } from "@yard/shared/contract";
	import { page } from "$app/state";
	import { goto } from "$app/navigation";
	import AskModAi from "#lib/mods/AskModAi.svelte";
	import { changeModMessage } from "#lib/mods/make-mod.ts";
	import { startModProject } from "#lib/mods/mod-project.ts";
	import DataTab from "#lib/mods/page/DataTab.svelte";
	import DraftBanner from "#lib/mods/page/DraftBanner.svelte";
	import HowTab from "#lib/mods/page/HowTab.svelte";
	import KeysTab from "#lib/mods/page/KeysTab.svelte";
	import ManifestTab from "#lib/mods/page/ManifestTab.svelte";
	import ModHeader from "#lib/mods/page/ModHeader.svelte";
	import ModTabs from "#lib/mods/page/ModTabs.svelte";
	import OverviewTab from "#lib/mods/page/OverviewTab.svelte";
	import ModSwitchAskDialog from "#lib/mods/ModSwitchAskDialog.svelte";
	import RulesTab from "#lib/mods/page/RulesTab.svelte";
	import RunsTab from "#lib/mods/page/RunsTab.svelte";
	import SettingsTab from "#lib/mods/page/SettingsTab.svelte";
	import SetupTab from "#lib/mods/page/SetupTab.svelte";
	import WebhooksTab from "#lib/mods/page/WebhooksTab.svelte";
	import { ago, fixAction, MOD_TABS, tabOf, type ModTab } from "#lib/mods/page/mod-page.ts";
	import { ModPageState } from "#lib/mods/page/mod-page.svelte.ts";
	import { hub } from "#lib/realtime/hub.ts";
	import { useSession } from "#lib/state/workspace.svelte.ts";

	const session = useSession();
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	const workspace = $derived(session.workspace!);
	const modId = $derived(page.params.mod ?? "");
	/** A project's own mod (`.yard/mods`) is seen from its project: `?project=ctr_…`. */
	const projectId = $derived(page.url.searchParams.get("project"));
	/** The mod's page system: made again for another mod. */
	const model = $derived(new ModPageState(workspace.id, modId, projectId));
	const mod = $derived(model.mod);
	const tab = $derived(tabOf(page.url.searchParams.get("tab")));
	const editHref = $derived(mod && mod.canEdit && mod.home !== "project" ? `${base}/mods/${mod.id}/edit` : null);

	const tabs = $derived(MOD_TABS.filter((t) => t !== "setup" || model.hasSetup));
	const progress = $derived(model.setup.progress);
	const counts = $derived.by(() => {
		const out: Partial<Record<ModTab, { text: string; warn?: boolean }>> = {};
		if (model.openDrafts.length) out.overview = { text: `${model.openDrafts.length} new` };
		if (progress.total) out.setup = { text: `${progress.done} of ${progress.total}`, warn: progress.done < progress.total };
		if (model.pipelines.length) out.how = { text: String(model.pipelines.length) };
		if (model.kv?.entries.length) out.data = { text: String(model.kv.entries.length) };
		const keys = (model.setup.setup?.secrets.length ?? 0) + (model.setup.setup?.oauth.length ?? 0);
		if (model.setup.reauth?.mine.length) out.keys = { text: "Sign in again", warn: true };
		else if (keys) out.keys = { text: String(keys) };
		if (model.webhooks.hooks.length) out.webhooks = { text: String(model.webhooks.hooks.length) };
		if (model.runs?.failedToday) out.runs = { text: `${model.runs.failedToday} failed`, warn: true };
		else if (model.runs?.runs.length) out.runs = { text: String(model.runs.runs.length) };
		return out;
	});
	const newest = $derived(model.runs?.runs[0] ?? null);

	function show(next: ModTab): void {
		const url = new URL(page.url.href);
		if (next === "overview") url.searchParams.delete("tab");
		else url.searchParams.set("tab", next);
		void goto(url, { replace: true, reset: false });
	}

	/** Report broken from the header: the Runs tab, reading the picked failed run, or the whole mod. */
	function report(): void {
		if (!model.report) model.reportMod();
		show("runs");
	}

	function fix(f: ModFix): void {
		const go = fixAction(f).go;
		if (!go) return;
		if ("tab" in go) {
			model.focusStep = go.step ?? null;
			show(go.tab === "setup" && !model.hasSetup ? "keys" : go.tab);
		} else if ("edit" in go) {
			if (editHref) void goto(editHref);
		} else void model.report?.send();
	}

	function keyStep(step: number | null): void {
		model.focusStep = step;
		show("setup");
	}

	async function remove(): Promise<void> {
		if (!mod || !confirm(`Remove ${mod.name}? Its files, history, cache and webhooks go; the things it made stay.`)) return;
		if (await model.remove()) await goto(`${base}/mods`);
	}

	$effect(() =>
		hub.subscribe(`ws:${model.workspaceId}`, (event) => {
			if (event.name === "mods.changed" && (event.payload as { modId?: string }).modId === model.modId) void model.load();
		}),
	);
	$effect(() => {
		const m = model;
		// A mod still being made is only a draft: its editor is where it is.
		void m.load().then((state) => {
			if (state === "pending") void goto(`${base}/mods/${m.modId}/edit`, { replace: true });
		});
		void m.setup.load();
		void m.webhooks.load();
		void m.loadRuns();
		void m.loadKv();
	});
</script>

<svelte:head><title>{mod?.name ?? "Mod"} · Mods · {workspace.name} · Yard</title></svelte:head>

<div class="min-h-0 min-w-0 flex-1 overflow-y-auto" data-view="mod" data-scroll>
	<div class="mx-auto flex w-full max-w-[1280px] flex-col gap-4 px-6 pb-16 pt-6 max-sm:px-4 max-sm:pt-4">
		{#if model.error}
			<p class="m-0 text-(length:--text-md)/(--lh) text-danger-text" role="alert">{model.error}</p>
		{:else if !mod}
			<p class="m-0 text-(length:--text-md)/(--lh) text-(--text-2)">Loading…</p>
		{:else}
			<ModHeader
				{mod}
				{base}
				busy={model.busy}
				canEditWorkspace={session.canEdit}
				{progress}
				failedToday={model.runs?.failedToday ?? 0}
				lastRun={newest ? { ago: ago(newest.createdAt), ok: newest.status !== "failed" } : null}
				onreport={report}
				onupdate={() => void model.update()}
				onremove={() => void remove()}
				onturn={(scope, on) => void model.turn(scope, on)}
			/>
			{#if model.openDrafts[0]}
				{@const draft = model.openDrafts[0]}
				<DraftBanner
					{draft}
					more={model.openDrafts.length - 1}
					canEdit={mod.canEdit}
					busy={model.busy}
					editHref={editHref ?? `${base}/mods/${mod.id}/edit`}
					onreview={tab === "overview" ? undefined : () => show("overview")}
					ondecide={(decision) => void model.decide(draft, decision)}
				/>
			{/if}
			<ModTabs {tabs} {tab} {counts} onchange={show} />
			<div id="mod-tab-panel" role="tabpanel" aria-labelledby={`mod-tab-${tab}`} data-mod-panel={tab}>
				{#if tab === "overview"}
					{#if editHref}
						<div class="mb-5">
							<AskModAi label={`Change ${mod.name} with AI`} placeholder={`What should ${mod.name} do differently?`} onchat={(text) => goto(`${editHref}?ask=${encodeURIComponent(text)}`)} onproject={(text) => startModProject(session, mod.id, changeModMessage(mod.id, text))} />
						</div>
					{/if}
					<OverviewTab {model} editHref={editHref ?? `${base}/mods/${mod.id}/edit`} modsHref={`${base}/mods`} ontab={show} />
				{:else if tab === "setup"}
					<SetupTab {model} onlater={() => show("overview")} />
				{:else if tab === "how"}
					<HowTab {model} ontab={show} />
				{:else if tab === "rules"}
					<RulesTab rules={model.rules} canEdit={mod.canEdit} {editHref} />
				{:else if tab === "settings"}
					<SettingsTab settings={model.settings} canEdit={mod.canEdit} {editHref} />
				{:else if tab === "data"}
					<DataTab {model} />
				{:else if tab === "keys"}
					<KeysTab setup={model.setup.setup} mine={mod.home === "user"} onstep={keyStep} reauth={model.setup.reauth} reauthBusy={!!model.setup.busy?.startsWith("oauth:")} onreauth={() => void model.setup.reauthorise().then((step) => step && keyStep(step))} />
				{:else if tab === "webhooks"}
					<WebhooksTab model={model.webhooks} canEdit={mod.canEdit} onreport={(webhook) => (model.reportWebhook(webhook), show("runs"))} />
				{:else if tab === "runs"}
					<RunsTab {model} onfix={fix} />
				{:else}
					<ManifestTab files={model.files} file={model.file} text={model.file ? (mod.files[model.file] ?? "") : ""} folder={`${mod.id}/`} onfile={(path) => (model.file = path)} />
				{/if}
			</div>
		{/if}
	</div>
</div>
<ModSwitchAskDialog ask={model.ask} />
