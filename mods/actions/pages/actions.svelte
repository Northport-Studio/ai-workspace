<script lang="ts">
	/*
	 * Actions: the workspace's repeatable work. The tab is in the address (`?tab=runs`); Settings opens Workspace
	 * settings › Actions. "Ask an agent to change it" opens the action with its words in the chat (`?ask=`).
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	import ActionsPage from "@yard/web/lib/actions/ActionsPage.svelte";
	import { ActionsPageState, parseActionsTab, type ActionsTab } from "@yard/web/lib/actions/actions-page.svelte.ts";
	import { actionHref } from "@yard/web/lib/actions/rows.ts";
	import { ActionSecretsState } from "@yard/web/lib/actions/secrets.svelte.ts";
	import { ActionToolboxState } from "@yard/web/lib/actions/toolbox.svelte.ts";
	import { copyText } from "@yard/web/lib/format/nav.ts";
	import { openSettings } from "@yard/web/lib/settings/tabs.ts";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import { relativeTime } from "@yard/web/lib/workspace/time.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	$effect(() => untrack(() => session.setView("actions")));

	const toast = (text: string, tone?: "default" | "error", action?: { label: string; run: () => void }) => session.toast(text, tone, action);
	// svelte-ignore state_referenced_locally
	const model = new ActionsPageState({
		workspaceId: workspace.id,
		base: () => base,
		canEdit: () => session.canEdit,
		toast,
		goto: (href) => goto(href),
		copy: copyText,
		orgId: () => session.workspace?.orgId,
		askAgent: (action, text) => void goto(`${actionHref(base, action)}?ask=${encodeURIComponent(text)}`),
	});
	// svelte-ignore state_referenced_locally
	const secrets = new ActionSecretsState({ workspaceId: workspace.id, actions: () => model.store.actions, canEdit: () => session.canEdit, toast });
	// svelte-ignore state_referenced_locally
	const toolbox = new ActionToolboxState({ workspaceId: workspace.id, canEdit: () => session.canEdit, toast });

	$effect(() => untrack(() => model.start()));
	$effect(() => untrack(() => void secrets.load()));

	const tab = $derived(parseActionsTab(page.url.searchParams.get("tab")));
	$effect(() => {
		if (tab === "runs") untrack(() => void model.loadRuns());
	});

	function setTab(next: ActionsTab) {
		const url = new URL(page.url.href);
		if (next === "all") url.searchParams.delete("tab");
		else url.searchParams.set("tab", next);
		void goto(`${url.pathname}${url.search}`, { replaceState: true });
	}

	const git = $derived(model.store.git);
	const pushed = $derived(git?.pushedAt ? `Pushed ${relativeTime(git.pushedAt)}` : null);
</script>

<svelte:head><title>Actions · {workspace.name} · Yard</title></svelte:head>

<ActionsPage
	page={model}
	{tab}
	{base}
	{secrets}
	{toolbox}
	canEdit={session.canEdit}
	{pushed}
	ontab={setTab}
	onsettings={() => void openSettings("actions")}
	onhistory={() => setTab("drafts")}
	chatHref={(chatId) => `${base}?chat=${encodeURIComponent(chatId)}`}
/>
