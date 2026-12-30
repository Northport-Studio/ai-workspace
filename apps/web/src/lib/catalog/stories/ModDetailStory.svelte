<script lang="ts">
	import ModDetail from "#lib/mods/page/ModDetail.svelte";
	import { ModPageState } from "#lib/mods/page/mod-page.svelte.ts";
	import type { ModTab } from "#lib/mods/page/mod-page.ts";
	import { PublishModState } from "#lib/mods/publish-mod.svelte.ts";
	import PublishPage from "#lib/mods/publish/PublishPage.svelte";
	import { PublishPageState } from "#lib/mods/publish/publish-page.svelte.ts";
	import { HOOKS, KV, MOD, RUNS, SETUP } from "./ModDetailData.ts";

	/* The mod page (O32) on each tab, and its Publish, drawn from fixtures: nothing is fetched. */
	// `page`, not `tab`: the catalog's own `?tab=` picks canvas, states or docs.
	let { kind = "ModDetail", page = "overview", state = "ready" }: { kind?: string; page?: string; state?: string } = $props();

	const noop = () => {};

	function pageModel(): ModPageState {
		const m = new ModPageState("ws_demo", "jira");
		if (state === "loading") return m;
		m.mod = MOD;
		m.runs = RUNS;
		m.kv = KV;
		m.setup.setup = SETUP;
		m.webhooks.hooks = HOOKS;
		m.file = "mod.json";
		m.selectedRun = "run_5";
		return m;
	}

	function publishModel(): PublishPageState {
		const p = new PublishPageState("ws_demo", "jira");
		if (state === "loading") return p;
		p.mod = MOD;
		// Made without its origin so the form does not run the checks against the API; then pointed back at it.
		const form = new PublishModState("ws_demo", { id: MOD.id, name: MOD.name, origin: null });
		form.repo = MOD.origin!.repo;
		form.folder = MOD.origin!.path;
		form.version = "1.5.0";
		form.changelog = "A failed move is tried once more before it reports.";
		form.plan = {
			version: "1.5.0",
			bump: "minor",
			changelog: form.changelog,
			tag: "jira-v1.5.0",
			problems: [],
			warnings: [{ path: "README.md", message: "the README's picture docs/board.png is not in the files" }],
		};
		p.form = form;
		p.besideRepo = MOD.origin!.repo;
		return p;
	}

	const model = $derived(kind === "ModDetail" ? pageModel() : null);
	const publish = $derived(kind === "PublishPage" ? publishModel() : null);
</script>

<div class="mod-story">
	{#if model}
		<ModDetail
			{model}
			tab={page as ModTab}
			modsHref="#mods"
			editHref="#edit"
			draftEditHref="#edit"
			publishHref="#publish"
			canEditWorkspace
			onshow={noop}
			onedit={noop}
			onremove={noop}
		/>
	{:else if publish}
		<PublishPage model={publish} modsHref="#mods" editHref="#edit" ondone={noop} />
	{/if}
</div>

<style>
	.mod-story {
		display: flex;
		flex-direction: column;
		align-self: stretch;
		width: 100%;
		/* The frame's height: the page scrolls in its body, as it does in the shell. */
		height: 900px;
		min-height: 0;
		overflow: hidden;
		background: var(--panel);
	}
</style>
