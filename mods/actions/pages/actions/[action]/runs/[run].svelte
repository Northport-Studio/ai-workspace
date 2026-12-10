<script lang="ts">
	/*
	 * A run of an action, live. "Let the agent fix it" opens the action's Versions with the request in its chat (the
	 * fix comes back there as a proposal); "Edit myself" opens the editor. `?step=` picks the step whose log shows.
	 */
	import { untrack } from "svelte";
	import { goto } from "$app/navigation";
	import { page } from "$app/state";
	/** The address this page is at, read by the page slot (`[id]` in its file name is `params.id`). */
	let { params }: { params: Record<string, string | undefined> } = $props();
	import { Banner, Spinner } from "@yard/shared/ui";
	import RunPage from "@yard/web/lib/actions/RunPage.svelte";
	import { RunPageState } from "@yard/web/lib/actions/run-page.svelte.ts";
	import { useSession } from "@yard/web/lib/state/workspace.svelte.ts";
	import { relativeTime } from "@yard/web/lib/workspace/time.ts";

	const session = useSession();
	const workspace = $derived(session.workspace!);
	const base = $derived(`/${page.params.org}/w/${page.params.workspace}`);
	$effect(() => untrack(() => session.setView("actions")));

	let model = $state<RunPageState | null>(null);
	$effect(() => {
		const runId = params.run ?? "";
		const ws = workspace.id;
		return untrack(() => {
			const made = new RunPageState({ runId, workspaceId: ws, base: () => base, canEdit: () => session.canEdit, toast: (text, tone) => session.toast(text, tone), goto: (href) => goto(href), step: page.url.searchParams.get("step") });
			model = made;
			return made.start();
		});
	});

	const run = $derived(model?.run ?? null);
	const started = $derived.by(() => {
		const at = run?.startedAt ?? run?.createdAt;
		if (!at) return "";
		const date = new Date(at);
		return Date.now() - date.getTime() < 86_400_000 ? date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : relativeTime(at);
	});

	function fix() {
		if (!run) return;
		const failed = run.steps.find((s) => s.status === "failed");
		const text = `Fix "${run.actionTitle}" (actions/${run.actionSlug}/): run ${run.number} failed${failed ? ` at "${failed.name}"` : ""}.${run.diagnosis ? ` You found: ${run.diagnosis.text}` : ""} Propose the fix as a new version and try it on this run's files.`;
		void goto(`${base}/actions/${encodeURIComponent(run.actionSlug)}?tab=versions&ask=${encodeURIComponent(text)}`);
	}
</script>

<svelte:head><title>{run ? `Run ${run.number} · ${run.actionTitle}` : "Run"} · {workspace.name} · Yard</title></svelte:head>

{#if model?.error && !run}
	<div class="p-6"><Banner tone="red">This run could not be read: {model.error}</Banner></div>
{:else if !model || !run}
	<div class="flex flex-1 items-center justify-center p-10"><Spinner size={16} /></div>
{:else}
	<RunPage page={model} {base} canEdit={session.canEdit} {started} onfix={fix} onedit={() => void goto(`${base}/actions/${encodeURIComponent(run.actionSlug)}/edit`)} />
{/if}
