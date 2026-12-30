<script lang="ts">
	/* "Checks before it goes out" on the Publish page: each check the API runs, ok, a warning or a problem that stops it. */
	import { Icon } from "@yard/shared/ui";
	import type { PublishCheck } from "./publish-page.svelte.ts";

	interface Props {
		checks: PublishCheck[];
		/** The checks ran (Preview the release); before, each is pending. */
		ran: boolean;
	}
	let { checks, ran }: Props = $props();
	const icon = { ok: "check-circle", warn: "warning", fail: "x-circle", pending: "circle" } as const;
	const tone = { ok: "text-ok", warn: "text-warn", fail: "text-danger", pending: "text-(--text-2)" } as const;
</script>

<div class="flex flex-col gap-2" data-publish-checks>
	<div class="flex items-baseline justify-between gap-2 text-(length:--text-sm)/(--lh)">
		<h3 class="m-0 font-semibold text-(--text-2)">Checks before it goes out</h3>
		{#if ran}<span class="text-(--text-2)">{checks.filter((c) => c.state === "ok").length} of {checks.length}</span>{/if}
	</div>
	<ul class="m-0 flex list-none flex-col divide-y divide-line p-0">
		{#each checks as c (c.id)}
			<li class="flex gap-2.5 py-2" data-check={c.id} data-state={c.state}>
				<Icon name={icon[c.state]} size={16} class={`mt-0.5 flex-none ${tone[c.state]}`} />
				<div class="flex min-w-0 flex-col gap-0.5 text-(length:--text-md)/(--lh)">
					<span><span class="font-semibold">{c.title}</span> <span class="text-(--text-2)">· {c.detail}</span></span>
					{#each c.found as p (p.path + p.message)}
						<span class={`text-(length:--text-sm)/(--lh) ${c.state === "fail" ? "text-danger" : "text-warn-text"}`}><code>{p.path}</code>: {p.message}</span>
					{/each}
				</div>
			</li>
		{/each}
	</ul>
</div>
