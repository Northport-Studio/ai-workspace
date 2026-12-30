<script lang="ts">
	/*
	 * A mod's webhooks (plan 04): each address with how it is checked and the refusals since its last good call; its
	 * kept calls, newest first, each replayable through the system; a new secret (made, or the service's pasted) shown
	 * this once; and Report broken on a webhook that keeps refusing. Logic: `mod-webhooks.svelte.ts`.
	 */
	import { Button, Status, Tag, TextField } from "@yard/shared/ui";
	import type { ModWebhooksState } from "./mod-webhooks.svelte.ts";

	interface Props {
		/** The mod's webhooks, made and loaded by the page. */
		model: ModWebhooksState;
		canEdit: boolean;
		onreport?: (webhook: string) => void;
	}
	let { model, canEdit, onreport }: Props = $props();
	const hooks = $derived(model.hooks);
	const open = $derived(model.open);
	const busy = $derived(model.busy);

	const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
	const TONE = { pending: "info", done: "ok", failed: "warn", dead: "danger" } as const;
</script>

{#if hooks.length}
	<section class="flex flex-col gap-3" aria-labelledby="mod-webhooks" data-mod-webhooks>
		<h2 id="mod-webhooks" class="m-0 text-h3 font-semibold">Webhooks</h2>
		<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-card border border-line p-0">
			{#each hooks as h (h.id)}
				<li class="flex flex-col gap-2 px-4 py-3" data-webhook={h.id}>
					<div class="flex flex-wrap items-center gap-2 text-(length:--text-sm)/(--lh)">
						<span class="font-semibold">{h.system}</span>
						<Tag>{h.verify === "none" ? "Unsigned" : h.verify}</Tag>
						<Tag>{h.scope === "user" ? "Yours" : h.scope === "org" ? "Org" : "Workspace"}</Tag>
						{#if h.failCount}<Status tone="danger" label={`${h.failCount} refused`} />{:else if h.lastAt}<Status tone="ok" label={`Last call ${when(h.lastAt)}`} />{:else}<Status tone="neutral" label="No calls yet" />{/if}
						<span class="flex-1"></span>
						<Button size="xs" variant="ghost" onclick={() => model.toggle(h.id)}>{open === h.id ? "Hide calls" : "Calls"}</Button>
						{#if canEdit}
							<Button size="xs" variant="ghost" onclick={() => model.toggleRotate(h.id)}>New secret</Button>
							<Button size="xs" variant="ghost" loading={busy === `remove:${h.id}`} onclick={() => void model.remove(h.id)}>Remove</Button>
						{/if}
						{#if h.failCount && onreport}<Button size="xs" variant="secondary" onclick={() => onreport(h.id)}>Report broken</Button>{/if}
					</div>
					<code class="truncate text-(length:--text-sm)/(--lh) text-(--text-2)">{h.url}</code>
					{#if h.lastError}<p class="m-0 text-(length:--text-sm)/(--lh) text-danger">{h.lastError}</p>{/if}
					{#if model.secret?.id === h.id}<p class="m-0 text-(length:--text-sm)/(--lh)" data-webhook-secret>New secret, shown this once: <code>{model.secret.value}</code></p>{/if}
					{#if model.rotating === h.id}
						<div class="flex flex-wrap items-end gap-2">
							<TextField class="min-w-0 flex-1" size="sm" type="password" autocomplete="off" ariaLabel="The service's secret" placeholder="The service's own secret (optional; Yard makes one otherwise)" value={model.pasted} oninput={(v) => (model.pasted = v)} />
							<Button size="sm" variant="primary" loading={busy === `rotate:${h.id}`} onclick={() => void model.rotate(h.id)}>{model.pasted.trim() ? "Save" : "Make one"}</Button>
						</div>
					{/if}
					{#if open === h.id}
						{@const list = model.events[h.id] ?? []}
						{#if !list.length}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">No calls kept yet.</p>{/if}
						<ul class="m-0 flex list-none flex-col gap-1 p-0" data-webhook-events>
							{#each list as e (e.id)}
								<li class="flex flex-wrap items-center gap-2 text-(length:--text-sm)/(--lh)">
									<Status tone={TONE[e.status]} label={e.status} />
									<span class="text-(--text-2)">{when(e.at)} · {e.size} B{e.attempts > 1 ? ` · ${e.attempts} tries` : ""}</span>
									<code class="min-w-0 flex-1 truncate">{e.error ?? e.preview}</code>
									{#if canEdit}<Button size="xs" variant="ghost" loading={busy === `replay:${e.id}`} onclick={() => void model.replay(h.id, e.id)}>Replay</Button>{/if}
								</li>
							{/each}
						</ul>
					{/if}
				</li>
			{/each}
		</ul>
	</section>
{/if}
