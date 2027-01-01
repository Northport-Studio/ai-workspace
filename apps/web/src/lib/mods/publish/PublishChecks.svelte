<script lang="ts">
	/*
	 * "Checks before it goes out" on the Publish page, as a Pane card with a checklist: each check the API runs, ok, a
	 * warning or a problem that stops it; before Preview the release, each is pending.
	 */
	import { Badge, Icon } from "@yard/shared/ui";
	import type { PublishCheck } from "./publish-page.svelte.ts";

	interface Props {
		checks: PublishCheck[];
		/** The checks ran (Preview the release); before, each is pending. */
		ran: boolean;
	}
	let { checks, ran }: Props = $props();
	const icon = { ok: "check-circle", warn: "triangle-alert", fail: "x-circle", pending: "circle" } as const;
	const ok = $derived(checks.filter((c) => c.state === "ok").length);
	const failing = $derived(checks.some((c) => c.state === "fail"));
</script>

<section class="p-card" aria-labelledby="publish-checks" data-publish-checks>
	<h3 class="p-card-head" id="publish-checks">
		<Icon name="list-checks" size="sm" class="p-i" />Checks before it goes out
		{#if ran}<span class="checks-count"><Badge tone={failing ? "danger" : ok === checks.length ? "success" : "warning"}>{ok} of {checks.length}</Badge></span>{:else}<span class="checks-count p-c3 p-sm">not run yet</span>{/if}
	</h3>
	<ul class="p-list lined checklist">
		{#each checks as c (c.id)}
			<li class="p-row multi check" data-check={c.id} data-state={c.state}>
				<span class={["check-icon", c.state]}><Icon name={icon[c.state]} size="sm" /></span>
				<span class="p-row-main check-main">
					<span><b>{c.title}</b> <span class="p-c2">· {c.detail}</span></span>
					{#each c.found as p (p.path + p.message)}
						<span class={["p-sm", c.state === "fail" ? "p-t-danger" : "check-warn"]}><code>{p.path}</code>: {p.message}</span>
					{/each}
				</span>
			</li>
		{/each}
	</ul>
</section>

<style>
	h3 {
		margin: 0;
		font-size: var(--text-md);
	}
	.checks-count {
		margin-left: auto;
		font-weight: 400;
	}
	.checklist {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.check {
		white-space: normal;
	}
	.check-main > * {
		white-space: normal;
	}
	.check-icon {
		display: inline-flex;
		flex: none;
		color: var(--text-3);
	}
	.check-icon.ok {
		color: var(--success-text);
	}
	.check-icon.warn {
		color: var(--warning-text);
	}
	.check-icon.fail {
		color: var(--danger-text);
	}
	.check-warn {
		color: var(--warning-text);
	}
</style>
