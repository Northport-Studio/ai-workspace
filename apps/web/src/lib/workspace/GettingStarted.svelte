<script lang="ts">
	/*
	 * Getting started, one of each: the guide Home shows while it is open. A row is done from what the workspace holds
	 * (`workspace.quickStart.steps`, computed by the API), never from a press here; each row's one button opens the real
	 * place for its step. The page that mounts it gives the column, and says how a request and the share dialog open.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import type { InsightSource } from "@yard/shared/contract";
	import { GettingStartedGuide } from "@yard/shared/ui";
	import { api, unwrap } from "#lib/api.ts";
	import MonitorDialogs from "#lib/monitors/MonitorDialogs.svelte";
	import { monitorsOf } from "#lib/monitors/store.svelte.ts";
	import { MonitorsViewState } from "#lib/monitors/view.svelte.ts";
	import { hub } from "#lib/realtime/hub.ts";
	import { openSettings } from "#lib/settings/tabs.ts";
	import { tabName } from "#lib/state/sheets.svelte.ts";
	import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
	import { GUIDE_REQUESTS, type GuideRequestKind, type GuideStep, guideGroups } from "./getting-started.ts";
	import { tabHref } from "./places.ts";

	interface Props {
		session: WorkspaceSession;
		/** One of the four "Ask for something" rows: the request field opens with that kind chosen. */
		onrequest: (kind: GuideRequestKind) => void;
		/** "Invite": the share dialog opens. */
		oninvite: () => void;
		/** "Hide the guide" went through. */
		onhidden?: () => void;
	}

	let { session, onrequest, oninvite, onhidden }: Props = $props();

	const workspace = $derived(session.workspace!);
	const base = $derived(`/${session.orgSlug}/w/${workspace.slug}`);
	const guide = $derived(workspace.quickStart);
	const canAct = $derived(workspace.role !== "viewer");

	// What the workspace holds changes elsewhere (a board, a project, a monitor): the rows are read again when it does.
	$effect(() => {
		const id = workspace.id;
		let timer: ReturnType<typeof setTimeout> | null = null;
		const again = () => {
			if (timer) return;
			timer = setTimeout(() => {
				timer = null;
				void session.refresh();
			}, 400);
		};
		void untrack(() => session.refresh());
		const off = hub.subscribe(`ws:${id}`, (event) => {
			if (["canvas.dirty", "sheets.changed", "monitor.changed", "container.status", "history.changed", "workspace.status"].includes(event.name)) again();
		});
		return () => {
			off();
			if (timer) clearTimeout(timer);
		};
	});

	/** The first board, by name: where context goes. */
	const board = $derived(session.sheets?.firstBoard?.name ?? tabName({ id: null, name: "" }));

	// The connected repository's name, for the done row.
	let repoName = $state<string | null>(null);
	$effect(() => {
		if (!guide.steps.repo) return;
		const id = workspace.id;
		void unwrap(api.GET("/v1/workspaces/{ws}/repos", { params: { path: { ws: id } } })).then(
			({ repos }) => (repoName = repos[0]?.repo.fullName ?? null),
			() => {},
		);
	});

	// The databases of the workspace: with none, "Add a source" connects one first.
	let sources = $state.raw<InsightSource[] | null>(null);
	const dialogs = $derived(new MonitorsViewState(monitorsOf(workspace.id), (text, tone) => session.toast(text, tone)));
	let connecting = $state(false);
	async function loadSources(ws: string) {
		try {
			sources = (await unwrap(api.GET("/v1/workspaces/{ws}/insights/sources", { params: { path: { ws } } }))).sources as InsightSource[];
		} catch {
			// Taken as none: the row then offers to connect one.
			sources = [];
		}
	}
	$effect(() => {
		const id = workspace.id;
		if (canAct) untrack(() => void loadSources(id));
	});
	$effect(() => {
		// The database dialog closed: with a database, Insights is where its first stat is asked for.
		if (!connecting || dialogs.dialog) return;
		untrack(() => {
			connecting = false;
			if (!dialogs.connected) return;
			void loadSources(workspace.id);
			void goto(`${base}/insights`);
		});
	});

	function numbers() {
		if (sources?.length) return void goto(`${base}/insights`);
		connecting = true;
		dialogs.open("source");
	}

	function run(id: string) {
		const step = id as GuideStep;
		if ((GUIDE_REQUESTS as readonly string[]).includes(step)) return onrequest(step as GuideRequestKind);
		if (step === "repo") return void openSettings("repositories");
		if (step === "context") return void goto(tabHref(base, null));
		if (step === "invite") return oninvite();
		// "Written by hand": one dialog for a health check, a flow or a cron monitor.
		if (step === "monitor") return dialogs.open("hand");
		if (step === "numbers") return numbers();
		if (step === "app") return void goto(`${base}/apps`);
	}

	function created(kind: "health" | "flow" | "cron" | "page" | "incident", id: string) {
		// A flow made by hand has no steps yet: its editor is where they are added. A health check runs already.
		if (kind === "flow") void goto(`${base}/monitors/flows/${id}/edit`);
		else if (kind === "cron") void goto(`${base}/monitors/cron/${id}`);
		else void goto(`${base}/monitors`);
	}

	let hiding = $state(false);
	async function hide() {
		hiding = true;
		const hidden = await session.setQuickStartHidden(true);
		hiding = false;
		if (!hidden) return;
		session.toast("The guide is hidden. The workspace menu in the top bar brings it back.");
		onhidden?.();
	}

	const groups = $derived(guideGroups(guide.steps, { canAct, runnerOnline: session.runnerOnline, board, repo: repoName, hasSource: !!sources?.length }));
</script>

<GettingStartedGuide
	name={workspace.name}
	done={guide.done}
	total={guide.total}
	{groups}
	notice={session.runnerOnline ? undefined : "The runner is offline, so boards and projects cannot be changed right now. Those steps open again when it is back."}
	{hiding}
	onaction={run}
	onhide={canAct && !guide.hiddenAt ? () => void hide() : undefined}
/>

<MonitorDialogs view={dialogs} oncreated={created} />
