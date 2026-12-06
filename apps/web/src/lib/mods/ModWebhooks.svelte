<script lang="ts">
	/*
	 * A mod's webhooks (plan 04): each address with how it is checked and the refusals since its last good call; its
	 * kept calls, newest first, each replayable through the system; a new secret (made, or the service's pasted) shown
	 * this once; and Report broken on a webhook that keeps refusing.
	 */
	import type { ModWebhookDto, ModWebhookEvent } from "@yard/shared/contract";
	import { Button, Status, Tag, TextField } from "@yard/shared/ui";
	import { api, unwrap } from "#lib/api.ts";
	import { toasts } from "#lib/state/toasts.svelte.ts";

	interface Props {
		workspaceId: string;
		modId: string;
		canEdit: boolean;
		/** Bumped by the setup section when it makes a webhook. */
		version?: number;
		onreport?: (webhook: string) => void;
	}
	let { workspaceId, modId, canEdit, version = 0, onreport }: Props = $props();

	let hooks = $state.raw<ModWebhookDto[]>([]);
	let events = $state.raw<Record<string, ModWebhookEvent[]>>({});
	let open = $state<string | null>(null);
	let busy = $state<string | null>(null);
	let pasted = $state("");
	let rotating = $state<string | null>(null);
	let secret = $state<{ id: string; value: string } | null>(null);

	const path = $derived({ ws: workspaceId, mod: modId });

	async function load(): Promise<void> {
		hooks = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/webhooks", { params: { path } }))
			.then((r) => r.webhooks)
			.catch(() => []);
		if (open) await loadEvents(open);
	}

	async function loadEvents(hook: string): Promise<void> {
		const list = await unwrap(api.GET("/v1/workspaces/{ws}/mods/{mod}/webhooks/{hook}/events", { params: { path: { ...path, hook } } })).catch(() => ({ events: [] }));
		events = { ...events, [hook]: list.events };
	}

	async function act(key: string, run: () => Promise<unknown>, done: string): Promise<boolean> {
		busy = key;
		try {
			await run();
			toasts.show(done);
			await load();
			return true;
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
			return false;
		} finally {
			busy = null;
		}
	}

	const toggle = (hook: string) => {
		open = open === hook ? null : hook;
		if (open) void loadEvents(open);
	};
	const replay = (hook: string, event: string) => act(`replay:${event}`, () => unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/webhooks/{hook}/events/{event}/replay", { params: { path: { ...path, hook, event } } })), "Replayed through the system.");
	const remove = (hook: string) => act(`remove:${hook}`, () => unwrap(api.DELETE("/v1/workspaces/{ws}/mods/{mod}/webhooks/{hook}", { params: { path: { ...path, hook } } })), "The webhook is removed. The service's calls to it now get 404.");
	async function rotate(hook: string): Promise<void> {
		busy = `rotate:${hook}`;
		try {
			const made = await unwrap(api.POST("/v1/workspaces/{ws}/mods/{mod}/webhooks/{hook}/rotate", { params: { path: { ...path, hook } }, body: pasted.trim() ? { secret: pasted.trim() } : {} }));
			secret = made.secret ? { id: hook, value: made.secret } : null;
			toasts.show(pasted.trim() ? "The service's secret is saved." : "A new secret: paste it into the service.");
			pasted = "";
			rotating = null;
			await load();
		} catch (err) {
			toasts.show((err as Error).message || "That did not work.", "error");
		} finally {
			busy = null;
		}
	}

	const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
	const TONE = { pending: "info", done: "ok", failed: "warn", dead: "danger" } as const;

	$effect(() => {
		void version;
		void modId;
		void load();
	});
</script>

{#if hooks.length}
	<section class="flex flex-col gap-3" aria-labelledby="mod-webhooks" data-mod-webhooks>
		<h2 id="mod-webhooks" class="m-0 text-h3 font-semibold">Webhooks</h2>
		<ul class="m-0 flex list-none flex-col divide-y divide-line rounded-card border border-line p-0">
			{#each hooks as h (h.id)}
				<li class="flex flex-col gap-2 px-4 py-3" data-webhook={h.id}>
					<div class="flex flex-wrap items-center gap-2 text-small">
						<span class="font-semibold">{h.system}</span>
						<Tag>{h.verify === "none" ? "Unsigned" : h.verify}</Tag>
						<Tag>{h.scope === "user" ? "Yours" : h.scope === "org" ? "Org" : "Workspace"}</Tag>
						{#if h.failCount}<Status tone="danger" label={`${h.failCount} refused`} />{:else if h.lastAt}<Status tone="ok" label={`Last call ${when(h.lastAt)}`} />{:else}<Status tone="neutral" label="No calls yet" />{/if}
						<span class="flex-1"></span>
						<Button size="xs" variant="ghost" onclick={() => toggle(h.id)}>{open === h.id ? "Hide calls" : "Calls"}</Button>
						{#if canEdit}
							<Button size="xs" variant="ghost" onclick={() => (rotating = rotating === h.id ? null : h.id)}>New secret</Button>
							<Button size="xs" variant="ghost" loading={busy === `remove:${h.id}`} onclick={() => void remove(h.id)}>Remove</Button>
						{/if}
						{#if h.failCount && onreport}<Button size="xs" variant="secondary" onclick={() => onreport(h.id)}>Report broken</Button>{/if}
					</div>
					<code class="truncate text-small text-fg-muted">{h.url}</code>
					{#if h.lastError}<p class="m-0 text-small text-danger">{h.lastError}</p>{/if}
					{#if secret?.id === h.id}<p class="m-0 text-small" data-webhook-secret>New secret, shown this once: <code>{secret.value}</code></p>{/if}
					{#if rotating === h.id}
						<div class="flex flex-wrap items-end gap-2">
							<TextField class="min-w-0 flex-1" size="sm" type="password" autocomplete="off" ariaLabel="The service's secret" placeholder="The service's own secret (optional; Yard makes one otherwise)" value={pasted} oninput={(v) => (pasted = v)} />
							<Button size="sm" variant="primary" loading={busy === `rotate:${h.id}`} onclick={() => void rotate(h.id)}>{pasted.trim() ? "Save" : "Make one"}</Button>
						</div>
					{/if}
					{#if open === h.id}
						{@const list = events[h.id] ?? []}
						{#if !list.length}<p class="m-0 text-small text-fg-muted">No calls kept yet.</p>{/if}
						<ul class="m-0 flex list-none flex-col gap-1 p-0" data-webhook-events>
							{#each list as e (e.id)}
								<li class="flex flex-wrap items-center gap-2 text-small">
									<Status tone={TONE[e.status]} label={e.status} />
									<span class="text-fg-muted">{when(e.at)} · {e.size} B{e.attempts > 1 ? ` · ${e.attempts} tries` : ""}</span>
									<code class="min-w-0 flex-1 truncate">{e.error ?? e.preview}</code>
									{#if canEdit}<Button size="xs" variant="ghost" loading={busy === `replay:${e.id}`} onclick={() => void replay(h.id, e.id)}>Replay</Button>{/if}
								</li>
							{/each}
						</ul>
					{/if}
				</li>
			{/each}
		</ul>
	</section>
{/if}
