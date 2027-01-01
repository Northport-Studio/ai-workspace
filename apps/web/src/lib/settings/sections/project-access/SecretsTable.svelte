<script lang="ts">
	/* A project's secrets by name (O23): state, who sees it, and Set. Never a value. Stateless. */
	import { Badge, Button } from "@yard/shared/ui";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { SECRET_STATE, type SecretName } from "./project-access.svelte.ts";

	interface Props {
		secrets: SecretName[];
		canEdit: boolean;
		onset: (secret?: SecretName) => void;
	}

	let { secrets, canEdit, onset }: Props = $props();
</script>

<div class="p-setgroup-body" data-secrets-table>
	{#each secrets as s (s.id)}
		{@const st = SECRET_STATE[s.state]}
		<div class="p-setting" data-secret={s.name}>
			<div class="p-setting-text">
				<span class="p-setting-label st-name">{s.name} <Badge tone={st.tone}>{st.label}</Badge></span>
				<div class="p-setting-desc">{s.visibility === "owners" ? "Seen by whoever set it and org admins" : "Seen by every member"}{s.useCount ? ` · used ${s.useCount === 1 ? "once" : `${s.useCount} times`}${s.lastUsedAt ? `, last ${relativeTime(s.lastUsedAt)}` : ""}` : ""}</div>
			</div>
			{#if canEdit}<div class="p-setting-ctl"><Button size="sm" onclick={() => onset(s)}>{s.state === "set" ? "Replace…" : "Set…"}</Button></div>{/if}
		</div>
	{:else}
		<div class="p-setting"><div class="p-setting-text"><span class="p-setting-label">No secrets yet</span><div class="p-setting-desc">Work in the project gets them as environment variables; agents ask for one when they need it</div></div></div>
	{/each}
</div>

<style>
	.st-name {
		font-family: var(--font-mono);
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
</style>
