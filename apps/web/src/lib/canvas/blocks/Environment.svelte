<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { EnvironmentBlock } from "@yard/shared/ui";
	import { draftSummary } from "#lib/monitors/draft-text.ts";
	import type { CanvasState } from "../canvas.svelte.ts";

	interface Props {
		canvas: CanvasState;
		block: BlockOf<"environment">;
	}

	let { canvas, block }: Props = $props();

	const monitors = $derived(canvas.monitors);
	const store = $derived(monitors.store);
	$effect(() => store.use(["environments", "flows"]));
	const env = $derived(store.environment(block.environmentId));
	const loaded = $derived(store.loaded.has("environments") && !store.errors.environments);
	const used = $derived(store.flows.filter((f) => f.environmentId === block.environmentId).length);
	const draft = $derived(env && !env.liveAt ? { summary: draftSummary(`${env.vars.length} ${env.vars.length === 1 ? "variable" : "variables"}`, env.sources, monitors.projectOf(env.containerId)), missing: env.missing.length, busy: store.turningOn.has(env.id) } : null);
	$effect(() => {
		if (env?.sources.length) store.checkLinkedFiles();
	});
	const attempt = (work: Promise<unknown>) => work.catch((err: Error) => canvas.host.toast(`That did not change: ${err.message}`, "error"));
</script>

<EnvironmentBlock
	name={env?.name ?? (block.title || "Environment")}
	isDefault={env?.isDefault}
	{draft}
	changed={env?.liveAt ? env.changedCount : 0}
	onturnon={() => monitors.turnOn(block)}
	ondraft={() => monitors.openDraft(block)}
	onreview={() => monitors.open(block)}
	vars={env?.vars ?? []}
	detail={env ? (used ? `Used by ${used} ${used === 1 ? "flow" : "flows"}` : "No flow uses it") : undefined}
	loading={!store.loaded.has("environments")}
	missing={loaded && !env}
	canEdit={monitors.canEdit}
	onset={(name, value, secret) => attempt(store.setVar(block.environmentId, name, value, secret))}
	ondelete={(name) => attempt(store.deleteVar(block.environmentId, name))}
/>
