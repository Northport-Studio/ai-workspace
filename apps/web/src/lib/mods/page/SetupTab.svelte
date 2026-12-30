<script lang="ts">
	/*
	 * Set up, as the prototype's `mod-setup`: the steps on the left (`ModSetup`, done ticks and Setting up · 2 of 4); on
	 * the right where the data lives, the webhooks and their last call, and what it can do (where it calls out, which
	 * actions change things). Finish later goes back to Overview.
	 */
	import { Button, Status } from "@yard/shared/ui";
	import ModSetup from "../ModSetup.svelte";
	import Pane from "./Pane.svelte";
	import { SCOPE_WORD, ago } from "./mod-page.ts";
	import type { ModPageState } from "./mod-page.svelte.ts";

	interface Props {
		model: ModPageState;
		onlater: () => void;
	}
	let { model, onlater }: Props = $props();
	const mod = $derived(model.mod!);
	const setup = $derived(model.setup.setup);
	const hooks = $derived(model.setup.hooks);
	const writes = $derived(model.pipelines.filter((p) => p.kind === "action"));
</script>

<div class="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
	<div class="min-w-0">
		<ModSetup model={model.setup} canEdit={mod.canEdit} focusStep={model.focusStep} onwebhooks={() => void model.webhooks.load()} />
	</div>
	<div class="flex min-w-0 flex-col gap-4">
		<Pane title="Where the data lives">
			<p class="m-0 text-(length:--text-sm)/(--lh)">What it reads stays in the service. Yard keeps a copy in the mod's cache and refreshes it on a schedule or when a webhook arrives. Nothing is written back unless an action does it.</p>
			{#each model.declaredKv as k (k.key)}<div class="flex gap-2 text-(length:--text-sm)/(--lh)"><code>{k.key}</code><span class="ml-auto text-(--text-2)">{SCOPE_WORD[k.scope] ?? k.scope}</span></div>{/each}
		</Pane>
		<Pane title="Webhooks" note="any mod can receive them">
			{#each hooks as h (h.id)}
				<div class="flex items-center gap-2 text-(length:--text-sm)/(--lh)">
					<Status variant="icon" tone={h.failCount ? "danger" : h.lastAt ? "ok" : "info"} label={h.failCount ? "Refusing" : h.lastAt ? "Working" : "Waiting"} />
					<span>{h.system}</span>
					<span class="truncate text-(--text-2)">· {h.failCount ? (h.lastError ?? `${h.failCount} refused`) : h.lastAt ? ago(h.lastAt) : "waiting for the first event"}</span>
				</div>
			{/each}
			{#if !hooks.length}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">None yet. Without one, its systems check on their schedule.</p>{/if}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">Each event is checked against its secret, then goes on the bus where views refresh and actions can start.</p>
		</Pane>
		<Pane title="What it can do">
			{#each setup?.networks ?? [] as host (host)}<div class="flex items-center gap-2 text-(length:--text-sm)/(--lh)"><Status variant="icon" tone="ok" label="Allowed" />Calls <code>{host}</code></div>{/each}
			{#each writes as a (a.key)}
				<div class="flex items-center gap-2 text-(length:--text-sm)/(--lh)"><Status variant="icon" tone={a.write ? "warn" : "ok"} label={a.write ? "Changes things" : "Reads"} />{a.label}<span class="ml-auto text-(--text-2)">{a.write ? "asks first" : "reads only"}</span></div>
			{/each}
			{#if !setup?.networks.length && !writes.length}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">It calls no service and has no actions.</p>{/if}
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">A mod asks for more access only when one of its actions needs it, as a draft to approve.</p>
		</Pane>
		<div class="flex justify-end"><Button size="sm" variant="ghost" onclick={onlater}>Finish later</Button></div>
	</div>
</div>
