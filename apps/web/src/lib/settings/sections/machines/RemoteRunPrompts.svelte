<script lang="ts">
	/*
	 * Machines › Remote runs asking you, and Always answers (wave 21, "Asking first"): each run waiting for the viewer's
	 * permission, with what it would do on the computer, and the standing answers they may take back. Stateless: the
	 * system is `./remote-prompts.svelte.ts`. Shows nothing when nothing is waiting and nothing stands.
	 */
	import { formatBytes } from "@yard/shared";
	import { Badge, Button } from "@yard/shared/ui";
	import { relativeTime } from "#lib/workspace/time.ts";
	import { CHOICES, choiceLabel, filesText, grantText, type RemotePromptsSystem } from "./remote-prompts.svelte.ts";

	interface Props {
		system: RemotePromptsSystem;
	}

	let { system }: Props = $props();
</script>

{#if system.runs.length}
	<section class="p-setgroup" aria-labelledby="rp-asking" data-remote-prompts>
		<div class="p-setgroup-head">
			<h2 id="rp-asking">Remote runs asking you</h2>
			<span class="p-c3">Nothing runs on your computer before you answer; unanswered, a run is cancelled after 30 minutes</span>
		</div>
		<div class="p-setgroup-body">
			{#each system.ordered as run (run.id)}
				{@const p = run.approval!.preview}
				<div class="p-setting wide rp-run" data-remote-prompt={run.id}>
					<div class="p-setting-text">
						<span class="p-setting-label">
							{p.requestedBy?.name ?? "Someone"} wants to run {p.session ? "an agent session" : p.probe ? "a probe" : "a command"} on {p.computer.name}
							<Badge tone="warning">Waiting</Badge>
						</span>
						<div class="p-setting-desc">{p.project.title} · {p.workspace.name} · asked {relativeTime(run.createdAt)}</div>
						<dl class="rp-facts">
							{#if p.session}
								<dt>Agent</dt>
								<dd>{p.session.agent}{p.session.model ? ` · ${p.session.model}` : ""}: runs commands of its own choosing there, in a folder of its own</dd>
								<dt>Task</dt>
								<dd class="rp-task">{p.session.task}</dd>
							{:else}
								<dt>Runs</dt>
								<dd>
									{#if p.probe}A probe: reports the system and takes a screenshot{:else}{#each p.commands as c, i (i)}<code class="rp-cmd">$ {c}</code>{/each}{/if}
								</dd>
							{/if}
							<dt>Sends</dt>
							<dd>
								{filesText(run)}
								{#if p.files.list.length}
									<details class="rp-files">
										<summary>Show the files{p.files.truncated ? ` (first ${p.files.list.length})` : ""}</summary>
										<ul>
											{#each p.files.list as f (f.path)}<li><span class="p-mono">{f.path}</span> <span class="p-c3">{formatBytes(f.size, "0 B")}</span></li>{/each}
										</ul>
									</details>
								{/if}
							</dd>
							<dt>Comes back</dt>
							<dd>{p.returns}</dd>
							<dt>Time limit</dt>
							<dd>{p.timeoutMinutes} minutes</dd>
						</dl>
					</div>
					<div class="p-setting-ctl rp-answers">
						{#each CHOICES as choice (choice)}
							<Button size="sm" variant={choice === "once" ? "primary" : choice === "deny" ? "danger-ghost" : "secondary"} disabled={system.busy === run.id} onclick={() => system.decide(run, choice)} data-remote-choice={choice}>{choiceLabel(choice)}</Button>
						{/each}
					</div>
				</div>
			{/each}
		</div>
	</section>
{/if}

{#if system.grants.length}
	<section class="p-setgroup" aria-labelledby="rp-grants" data-remote-grants>
		<div class="p-setgroup-head">
			<h2 id="rp-grants">Remote runs allowed without asking</h2>
			<span class="p-c3">Take one back and those runs ask again</span>
		</div>
		<div class="p-setgroup-body">
			{#each system.grants as g (g.id)}
				<div class="p-setting" data-remote-grant={g.id}>
					<div class="p-setting-text">
						<span class="p-setting-label">{grantText(g)}</span>
						<div class="p-setting-desc">{g.by ?? "Someone"} said so {relativeTime(g.createdAt)}</div>
					</div>
					<div class="p-setting-ctl"><Button size="sm" variant="ghost" loading={system.busy === g.id} onclick={() => system.revoke(g)} data-revoke-grant>Take back</Button></div>
				</div>
			{/each}
		</div>
	</section>
{/if}

<style>
	.rp-facts {
		display: grid;
		grid-template-columns: max-content minmax(0, 1fr);
		gap: 4px 12px;
		margin: 8px 0 0;
		font-size: var(--text-sm);
	}
	.rp-facts dt {
		color: var(--text-2);
	}
	.rp-facts dd {
		margin: 0;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.rp-task {
		white-space: pre-wrap;
		max-height: 12rem;
		overflow: auto;
	}
	.rp-cmd {
		display: block;
		font-family: var(--font-mono);
		background: var(--sunken);
		border-radius: var(--r-2);
		padding: 2px 6px;
		margin-bottom: 2px;
		white-space: pre-wrap;
	}
	.rp-files ul {
		margin: 4px 0 0;
		padding: 0;
		list-style: none;
		max-height: 200px;
		overflow: auto;
	}
	.rp-answers {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		justify-content: flex-end;
		align-self: flex-start;
	}
	@media (max-width: 640px) {
		.rp-answers {
			justify-content: flex-start;
		}
		.rp-facts {
			grid-template-columns: minmax(0, 1fr);
		}
	}
</style>
