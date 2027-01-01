<script lang="ts">
	/*
	 * Runs › Running (W44): `/[org]/[scope]/runs/running`, what agents left running in the scope's projects (was the
	 * running mod's `/running`, which now comes here). The page makes `RunningView` (`#lib/runs/running.svelte.ts` on
	 * `running-api.ts`) and keeps it fresh while open. Open opens a tab at once and sends it on when a dev server's
	 * signed address is there; Ask about this only puts the question in Ask.
	 */
	import { untrack } from "svelte";
	import { page } from "$app/state";
	import { PageShell } from "@yard/shared/ui";
	import { ScopeProjects } from "#lib/files/scope.svelte.ts";
	import { errorText } from "#lib/format/nav.ts";
	import RunningPanel from "#lib/runs/RunningPanel.svelte";
	import RunsTabs from "#lib/runs/RunsTabs.svelte";
	import { httpRunning } from "#lib/runs/running-api.ts";
	import { RunningView, type RunningEntry } from "#lib/runs/running.svelte.ts";
	import { getPanelState } from "#lib/shell/panel/panel.svelte.ts";
	import { getOrgState } from "#lib/state/orgs.svelte.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";
	import { viewport } from "#lib/state/viewport.svelte.ts";

	const org = getOrgState();
	const panel = getPanelState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const scopes = new ScopeProjects(() => org.org?.id);
	const project = $derived(scopes.of(scope));
	const projects = $derived(project ? [project] : project === null ? scopes.projects : []);
	const canEdit = $derived(!["viewer", "guest"].includes(org.org?.role ?? "viewer"));

	const view = new RunningView(httpRunning(), () => ({ org: org.org?.id ?? null, projects, canEdit }), (text, tone) => toasts.show(text, tone ?? "default"));
	let opening = $state<string | null>(null); // ui-state: the entry whose Open waits for its signed address

	$effect(() => {
		if (org.org?.id) void scopes.load();
	});
	$effect(() => {
		if (!scopes.loaded || project === undefined) return;
		void projects.length;
		return untrack(() => view.start());
	});

	async function open(entry: RunningEntry) {
		if (entry.item.kind === "app") {
			if (entry.item.url) window.open(entry.item.url, "_blank", "noopener");
			return;
		}
		// Opened while the click still counts, and sent on when the signed address is there.
		const tab = window.open("", "_blank");
		opening = entry.key;
		try {
			const url = await view.address(entry);
			if (!url) return void tab?.close();
			if (tab) {
				tab.opener = null;
				tab.location.replace(url);
			} else window.open(url, "_blank", "noopener");
		} catch (err) {
			tab?.close();
			toasts.show((err as { status?: number }).status === 409 ? "Previews are not set up on this Yard." : errorText(err), "error");
		} finally {
			opening = null;
		}
	}
</script>

<svelte:head><title>Running · {project ? project.name : "All projects"}</title></svelte:head>

<PageShell title="Runs">
	{#snippet bar()}
		<RunsTabs org={slug} {scope} current="running" />
	{/snippet}
	<RunningPanel {view} phone={viewport.phone} machinesHref="/{slug}/settings/machines" onopen={(e) => void open(e)} onask={panel ? (e) => panel.askAbout(view.askText(e)) : undefined} {opening} />
</PageShell>
