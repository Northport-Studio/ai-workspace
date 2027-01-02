<script lang="ts">
	/*
	 * The Research page of a project (its own research, what is shared with it, the org's) or, in the `all` scope, of
	 * everything the person can see: say what should be researched, see what is being researched, read what there is.
	 * `?category=` shows one topic. The Docs layout makes the systems; this page works out the views.
	 */
	import { page } from "$app/state";
	import { Breadcrumbs, PageShell } from "@yard/shared/ui";
	import FeatureOff from "#lib/features/FeatureOff.svelte";
	import ResearchHome from "#lib/research/ResearchHome.svelte";
	import { getResearchApp } from "#lib/research/research.svelte.ts";
	import { partsOf, shownRows } from "#lib/research/research.ts";
	import { askedViews, orgRows, researchGroups } from "#lib/research/views.ts";
	import { getShellState } from "#lib/shell/shell.svelte.ts";
	import { auth } from "#lib/state/auth.svelte.ts";

	const app = getResearchApp()!;
	const shell = getShellState();
	const slug = $derived(page.params.org ?? "");
	const scope = $derived(page.params.scope ?? "all");
	const off = $derived(!!shell?.frame.featuresOff.has("research"));
	const settingsHref = $derived(scope === "all" ? `/${slug}/settings/features` : `/${slug}/${scope}/settings/features`);
	const category = $derived(page.url.searchParams.get("category") || null);
	let query = $state(""); // ui-state: the words searched for on the page

	const from = $derived(app.library ?? app.org);
	const all = $derived(app.library ? app.library.rows : orgRows(app.org.data));
	const rows = $derived(shownRows(all, { category, q: query }));
	const groups = $derived(researchGroups(rows, { viewer: { projectId: app.project?.id ?? null, orgName: app.orgName }, href: app.href, category }));
	const projectName = (id: string) => (app.project ? null : (app.askIn.find((p) => p.value === id)?.label ?? null));
	const asked = $derived(askedViews(app.ask.shown((app.library ? app.library.asked : app.org.data?.asked) ?? [], app.project?.id ?? null), { meId: auth.user?.id ?? null, href: app.chatHref, docHref: app.href, projectName }));
	const ask = $derived(
		app.canAsk ? { topic: app.ask.topic, sending: app.ask.sending, error: app.ask.error, projects: app.askIn, project: app.ask.project ?? app.askIn[0]?.value ?? null } : null,
	);
	const only = $derived(category ? { name: partsOf(category).at(-1) ?? category, href: app.pageHref() } : null);

	async function send() {
		if (await app.ask.send()) void from.load();
	}
</script>

<svelte:head><title>Research · {app.project ? app.project.name : "All projects"}</title></svelte:head>

{#if off}
	<PageShell title="Research"><FeatureOff feature="research" {settingsHref} icon="library" /></PageShell>
{:else}
	<PageShell>
		{#snippet lead()}<Breadcrumbs items={[{ label: "Docs", href: `/${slug}/${scope}/docs` }, { label: "Research" }]} label="Location" />{/snippet}
		<ResearchHome
			{ask}
			ontopic={(topic) => (app.ask.topic = topic)}
			onproject={(id) => (app.ask.project = id)}
			onask={() => void send()}
			{asked}
			{groups}
			total={all.length}
			{query}
			onquery={(q) => (query = q)}
			{only}
			loaded={from.loaded}
			error={from.error}
		/>
	</PageShell>
{/if}
