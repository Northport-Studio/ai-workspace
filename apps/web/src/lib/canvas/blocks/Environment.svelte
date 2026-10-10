<script lang="ts">
	import type { BlockOf } from "@yard/shared/canvas";
	import { EnvironmentBlock } from "@yard/shared/ui";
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
	const attempt = (work: Promise<unknown>) => work.catch((err: Error) => canvas.host.toast(`That did not change: ${err.message}`, "error"));
</script>

<EnvironmentBlock
	name={env?.name ?? (block.title || "Environment")}
	isDefault={env?.isDefault}
	vars={env?.vars ?? []}
	detail={env ? (used ? `Used by ${used} ${used === 1 ? "flow" : "flows"}` : "No flow uses it") : undefined}
	loading={!store.loaded.has("environments")}
	missing={loaded && !env}
	canEdit={monitors.canEdit}
	onset={(name, value, secret) => attempt(store.setVar(block.environmentId, name, value, secret))}
	ondelete={(name) => attempt(store.deleteVar(block.environmentId, name))}
/>
