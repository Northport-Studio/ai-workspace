<script lang="ts">
	import type { Incident, IncidentDraft, IncidentStatus, MaintenanceWindow, StatusComponent, StatusPage } from "@yard/shared/contract";
	import type { PostmortemValue } from "@yard/shared/ui";
	import IncidentTimeline from "#lib/incidents/IncidentTimeline.svelte";
	import PostmortemEditor from "#lib/incidents/PostmortemEditor.svelte";
	import StatusPageEditor from "#lib/status/StatusPageEditor.svelte";
	import StatusPagesList from "#lib/status/StatusPagesList.svelte";
	import type { HealthMember, Subscriber } from "#lib/status/status-pages.svelte.ts";

	let { kind = "StatusPageEditor", state: mode = "down" }: { kind?: string; state?: string } = $props();

	const now = Date.parse("2026-10-09T12:00:00Z");
	const at = (min: number) => new Date(now + min * 60_000).toISOString();
	const down = $derived(mode !== "all up");

	const component = (id: string, name: string, position: number, automationIds: string[], s: StatusComponent["state"], cronIds: string[] = []): StatusComponent => ({ id, pageId: "stp_main", name, description: null, position, flowIds: [], cronIds, automationIds, state: s, createdAt: at(-9000) });
	const components = $derived<StatusComponent[]>([
		component("stc_api", "API", 0, ["aut_api"], "operational"),
		component("stc_checkout", "Checkout", 1, ["aut_checkout"], down ? "down" : "operational"),
		component("stc_jobs", "Background jobs", 2, [], down ? "degraded" : "operational", ["mon_backup"]),
	]);
	const page = $derived<StatusPage>({
		id: "stp_main",
		workspaceId: "prj_shop",
		slug: "northport",
		title: "Northport status",
		description: "Shop, checkout and the API",
		published: true,
		subscriptionsEnabled: true,
		autoIncidentMode: "draft",
		publicUrl: "https://yard.example/status/northport",
		components,
		health: down ? "down" : "up",
		message: down ? "Checkout is down. Background jobs are slow." : null,
		subscribers: 42,
		openIncidents: down ? 1 : 0,
		createdAt: at(-9000),
		updatedAt: at(-30),
	});
	const pages = $derived<StatusPage[]>([page, { ...page, id: "stp_docs", slug: "docs", title: "Docs status", published: false, health: "unknown", message: null, components: [], subscribers: 0, openIncidents: 0 }]);
	const members = $derived<HealthMember[]>([
		{ id: "aut_api", kind: "automation", title: "API answers", health: "up", component: "API" },
		{ id: "aut_checkout", kind: "automation", title: "Checkout flow", health: down ? "down" : "up", component: "Checkout" },
		{ id: "mon_backup", kind: "cron", title: "Nightly backup", health: down ? "degraded" : "up", component: null },
		{ id: "aut_search", kind: "automation", title: "Search is fast", health: "up", component: "Search" },
	]);
	const maintenance: MaintenanceWindow[] = [{ id: "mnt_db", pageId: "stp_main", componentIds: ["stc_api"], title: "Database upgrade", body: "A short read-only window.", startsAt: at(60 * 24), endsAt: at(60 * 25), state: "scheduled", createdAt: at(-600) }];
	const subscribers: Subscriber[] = [
		{ id: "sub_1", email: "ops@northport.example", confirmed: true, confirmedAt: at(-4000), createdAt: at(-4100) },
		{ id: "sub_2", email: "sam@northport.example", confirmed: false, confirmedAt: null, createdAt: at(-60) },
	];

	const incident = $derived<Incident>({
		id: "inc_checkout",
		pageId: "stp_main",
		pageSlug: "northport",
		pageTitle: "Northport status",
		workspaceId: "prj_shop",
		title: "Checkout fails for some cards",
		status: down ? "identified" : "resolved",
		impact: "major",
		componentIds: ["stc_checkout"],
		published: true,
		autoCreated: false,
		autoMonitorKeys: [],
		resolveProposedAt: null,
		internalNote: null,
		startedAt: at(-95),
		resolvedAt: down ? null : at(-5),
		updates: [
			{ id: "upd_1", status: "investigating", body: "Card payments fail at the last step. We are looking into it.", createdBy: "usr_alex", createdAt: at(-90) },
			{ id: "upd_2", status: "identified", body: "The payment provider rejects a header we started sending. A fix is rolling out.", createdBy: "usr_alex", createdAt: at(-40) },
			...(down ? [] : [{ id: "upd_3", status: "resolved" as const, body: "Payments work again.", createdBy: "usr_alex", createdAt: at(-5) }]),
		],
		hasPostmortem: !down,
		createdAt: at(-95),
		updatedAt: at(-5),
	});
	let update = $state<{ status: IncidentStatus; body: string }>({ status: "monitoring", body: "" }); // ui-state: the story's own update form
	// The agent's update draft: being written, written, or open for edits.
	const draft = $derived<IncidentDraft | null>(
		mode === "drafting" || mode === "drafted" || mode === "editing"
			? { id: "idrf_1", incidentId: "inc_1", evidenceId: "iev_1", kind: "update", status: mode === "drafting" ? "pending" : "ready", draft: mode === "drafting" ? null : { observations: [], hypotheses: [], update: "Checkout is answering again for most people. We rolled back the payment change and are watching error rates before we call it resolved.", nextStatus: "monitoring" }, dropped: 0, error: null, agent: "claude", model: null, requestedBy: "usr_1", reviewedBy: null, reviewedAt: null, createdAt: at(-1) }
			: null,
	);
	let draftEdit = $state<{ status: IncidentStatus; body: string } | null>(null); // ui-state: the story's own draft edits
	$effect(() => {
		draftEdit = mode === "editing" ? { status: "monitoring", body: "Checkout is answering again. We rolled back the payment change and are watching it." } : null;
	});
	let postmortem = $state<PostmortemValue>({ // ui-state: the story's own postmortem text
		summary: "Card payments failed for 90 minutes.",
		impact: "About 1 in 5 checkouts failed.",
		rootCause: "A header the provider does not accept.",
		contributingFactors: null,
		resolution: "We stopped sending the header.",
		lessons: null,
		actionItems: [
			{ title: "Test checkout against the provider's sandbox", owner: "Alex", dueDate: "2026-10-20", done: false },
			{ title: "Alert on failed payments", owner: null, dueDate: null, done: true },
		],
	});
	const noop = () => {};
</script>

<div style="width: 100%; min-width: 0; display: flex; flex-direction: column; gap: 12px">
	{#if kind === "StatusPagesList"}
		<StatusPagesList pages={mode === "loading" ? [] : pages} selected="stp_main" loading={mode === "loading"} newTitle="" onselect={noop} ontitle={noop} oncreate={noop} />
	{:else if kind === "StatusIncidentTimeline"}
		<IncidentTimeline {incident} componentNames={{ stc_checkout: "Checkout" }} {update} onupdate={(patch) => (update = { ...update, ...patch })} onpost={noop} onpublish={noop} onclose={noop} {draft} {draftEdit} ondraft={noop} onaccept={noop} oneditdraft={noop} ondraftchange={(patch) => draftEdit && (draftEdit = { ...draftEdit, ...patch })} ondiscard={noop} />
	{:else if kind === "StatusPostmortemEditor"}
		<PostmortemEditor value={postmortem} published={mode === "published"} dirty={mode !== "published"} updatedAt={at(-20)} onchange={(next) => (postmortem = next)} onsave={noop} onpublish={noop} onunpublish={noop} />
	{:else}
		<StatusPageEditor
			{page}
			{components}
			{members}
			unplaced={1}
			{maintenance}
			{subscribers}
			newComponent=""
			window={null}
			picking={mode === "picking" ? "stc_jobs" : null}
			onpatch={noop}
			oncomponentname={noop}
			onaddcomponent={noop}
			onaddhealth={noop}
			onpick={noop}
			ontogglemember={noop}
			onmove={noop}
			onremovecomponent={noop}
			onopenwindow={noop}
			oneditwindow={noop}
			onsavewindow={noop}
			onclosewindow={noop}
			onremovewindow={noop}
			onremovesubscriber={noop}
			onremove={noop}
		/>
	{/if}
</div>
