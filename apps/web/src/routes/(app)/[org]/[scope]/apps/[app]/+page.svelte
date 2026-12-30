<script lang="ts">
	/*
	 * One hosted app's page (A71): `/[org]/[scope]/apps/[app]?tab=overview|logs|config|ports|data`. The page makes
	 * `AppPageState` (the app, its app.yaml, starts and bundle files) and `AppLogsState` (the Logs tab) and hands
	 * their fields to `AppPage`. The tab is in the address, so a link opens it and Back goes to the tab before.
	 */
	import { onDestroy } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import AppPage from "#lib/apps/AppPage.svelte";
	import { AppLogsState } from "#lib/apps/app-logs.svelte.ts";
	import { AppPageState, tabOf, type AppTab } from "#lib/apps/app-page.svelte.ts";
	import { commands } from "#lib/commands/registry.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	const id = $derived(page.params.app ?? null);
	const tab = $derived(tabOf(page.url.searchParams.get("tab")));
	const backHref = $derived(`/${page.params.org}/${page.params.scope ?? "all"}/apps?app=${encodeURIComponent(id ?? "")}`);

	const one = new AppPageState({ notify: (text, tone = "default") => toasts.show(text, tone) });
	const logs = new AppLogsState();

	$effect(() => void one.open(id));
	// The log follows only while its tab is open.
	$effect(() => logs.open(tab === "logs" ? id : null));
	// After a restart or start the app changes: read its starts and log again.
	$effect(() => {
		void one.app?.status;
		if (tab === "logs") void logs.refresh();
	});
	onDestroy(() => logs.destroy());

	$effect(() => {
		const app = one.app;
		if (!app) return;
		const offs = [commands.provide("apps.restart", () => void one.restart()), commands.provide("apps.logs", () => setTab("logs"))];
		return () => offs.forEach((off) => off());
	});

	function setTab(next: AppTab) {
		const url = new URL(page.url.href);
		if (next === "overview") url.searchParams.delete("tab");
		else url.searchParams.set("tab", next);
		void goto(`${url.pathname}${url.search}`);
	}

	function download() {
		const app = one.app;
		if (!app) return;
		const url = URL.createObjectURL(new Blob([logs.text()], { type: "text/plain" }));
		const a = document.createElement("a");
		a.href = url;
		a.download = `${app.name}-${logs.view}.log`;
		a.click();
		URL.revokeObjectURL(url);
	}

	// Leaving with an unsaved app.yaml asks first.
	$effect(() => {
		if (!one.dirty) return;
		const warn = (e: BeforeUnloadEvent) => e.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	});
</script>

<AppPage
	app={one.app}
	{tab}
	loading={one.loading}
	error={one.error}
	busy={one.busy}
	{backHref}
	phone={viewport.phone}
	deploys={one.deploys}
	logs={{ view: logs.view, lines: logs.shown, deploys: logs.deploys, online: logs.online, loading: logs.loading, error: logs.error, follow: logs.follow, query: logs.query }}
	config={one.config}
	draft={one.draft}
	dirty={one.dirty}
	saving={one.saving}
	saveErrors={one.saveErrors}
	seedFiles={one.data.seed}
	metaFiles={one.data.meta}
	ontab={setTab}
	onrestart={() => void one.restart()}
	onwake={() => void one.wake()}
	onstop={() => void one.stop()}
	onview={(v) => logs.setView(v)}
	onfollow={(on) => logs.setFollow(on)}
	onquery={(q) => logs.setQuery(q)}
	ondownload={download}
	ondraft={(text) => one.setDraft(text)}
	onsave={() => void one.save()}
	onrevert={() => one.revert()}
/>
