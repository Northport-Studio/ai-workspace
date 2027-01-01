<script lang="ts">
	import { Button, PageHeader, Segmented } from "@yard/shared/ui";
	import { APPROVAL_TEXT, LEVELS } from "../levels.ts";
	import { REMOTE_RUN_CHOICE_LABEL, type RemoteRunChoice } from "@yard/shared";
	import type { ControlDetails } from "@yard/shared/desktop";

	interface Props {
		control: ControlDetails | null;
		onlevel: (level: string) => void;
		onanswer: (id: string, approve: boolean) => void;
		onremote: (id: string, choice: RemoteRunChoice) => void;
		onblock: (workspaceId: string) => void;
		onallow: (workspaceId: string) => void;
	}
	let { control, onlevel, onanswer, onremote, onblock, onallow }: Props = $props();
	const left = (iso: string) => `${Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 60_000))} min left`;
	const CHOICES: RemoteRunChoice[] = ["once", "project", "computer", "deny"];
	const size = (n: number) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);
</script>

<section class="flex flex-col gap-5" data-screen="control">
	<PageHeader title="Privacy & control" description="What Yard may do on this computer, and the requests that wait for you." />
	{#if !control}
		<p class="m-0 text-(--text-2)">Yard is not running on this computer, so there is nothing to control yet.</p>
	{:else}
		<section class="flex flex-col gap-3">
			<h2 class="m-0 text-(length:--text-md)/(--lh) font-semibold">What Yard may do here</h2>
			<Segmented items={LEVELS.map((l) => ({ value: l.value, label: l.label }))} value={control.level} onchange={onlevel} role="radio" />
			<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)">{LEVELS.find((l) => l.value === control.level)?.note} Only you, on this computer, can change this: Yard itself cannot.</p>
		</section>

		<section class="rounded-xl border border-line bg-(--panel)" data-approvals>
			<h2 class="m-0 px-4 py-3 text-(length:--text-md)/(--lh) font-semibold">Waiting for you</h2>
			{#each control.pending as a (a.id)}
				{#if a.kind === "remote-run" && a.remoteRun}
					{@const r = a.remoteRun}
					<div class="flex flex-col gap-2 border-t border-line px-4 py-3" data-approval={a.kind}>
						<p class="m-0">
							<strong>{r.requestedBy?.name || "Yard"}</strong> wants to run {r.session ? `an agent session for ${r.project.title}` : r.project.title} ({r.workspace.name}) on {r.computer.name}.
							<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{left(a.expiresAt)}</span>
						</p>
						<dl class="m-0 grid grid-cols-[max-content_1fr] gap-x-3 gap-y-1 text-(length:--text-sm)/(--lh)">
							{#if r.session}
								<dt class="text-(--text-2)">Agent</dt>
								<dd class="m-0">{r.session.agent}{r.session.model ? ` · ${r.session.model}` : ""}: runs commands of its own choosing, in a folder of its own</dd>
								<dt class="text-(--text-2)">Task</dt>
								<dd class="m-0 max-h-40 overflow-auto whitespace-pre-wrap">{r.session.task}</dd>
							{:else}
								<dt class="text-(--text-2)">Runs</dt>
								<dd class="m-0 font-mono whitespace-pre-wrap">{r.probe ? "a check of this computer (no command)" : r.commands.join("\n")}</dd>
							{/if}
							<dt class="text-(--text-2)">Sends</dt>
							<dd class="m-0">
								{r.files.count} files, {size(r.files.bytes)}
								<details>
									<summary class="cursor-pointer text-(--text-2)">Show files</summary>
									<ul class="m-0 max-h-40 overflow-auto ps-4 font-mono">
										{#each r.files.list as f (f.path)}<li>{f.path} <span class="text-(--text-2)">{size(f.size)}</span></li>{/each}
										{#if r.files.truncated}<li class="text-(--text-2)">and {r.files.count - r.files.list.length} more</li>{/if}
									</ul>
								</details>
							</dd>
							<dt class="text-(--text-2)">Comes back</dt>
							<dd class="m-0">{r.returns}</dd>
							<dt class="text-(--text-2)">Time limit</dt>
							<dd class="m-0">{r.timeoutMinutes} min</dd>
						</dl>
						<div class="flex flex-wrap gap-2">
							{#each CHOICES as c (c)}
								<Button size="sm" variant={c === "once" ? "primary" : c === "deny" ? "danger-ghost" : "secondary"} onclick={() => onremote(a.id, c)}>{REMOTE_RUN_CHOICE_LABEL[c]}</Button>
							{/each}
						</div>
					</div>
				{:else}
				<div class="flex flex-wrap items-center gap-3 border-t border-line px-4 py-3" data-approval={a.kind}>
					<p class="m-0 min-w-0 flex-1">
						<strong>{a.requestedBy?.name || "Yard"}</strong> {APPROVAL_TEXT[a.kind]}{a.workspaceId ? ` (${a.workspaceId})` : ""}.
						<span class="text-(length:--text-sm)/(--lh) text-(--text-2)">{left(a.expiresAt)}</span>
					</p>
					<Button variant="ghost" onclick={() => onanswer(a.id, false)}>Don't allow</Button>
					<Button variant="primary" onclick={() => onanswer(a.id, true)}>Allow</Button>
				</div>
				{/if}
			{:else}
				<p class="m-0 border-t border-line px-4 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)">Nothing waits for you.</p>
			{/each}
		</section>

		<section class="rounded-xl border border-line bg-(--panel)" data-allowlist>
			<h2 class="m-0 px-4 py-3 text-(length:--text-md)/(--lh) font-semibold">Workspaces allowed on this computer</h2>
			{#each control.approvedWorkspaces as id (id)}
				<div class="flex items-center gap-3 border-t border-line px-4 py-2.5">
					<span class="flex-1 font-mono text-(length:--text-sm)/(--lh)">{id}</span>
					<Button size="sm" variant="danger" onclick={() => onblock(id)}>Remove from this computer</Button>
				</div>
			{:else}
				<p class="m-0 border-t border-line px-4 py-3 text-(length:--text-sm)/(--lh) text-(--text-2)">None yet: you are asked when the first one comes.</p>
			{/each}
			{#each control.blockedWorkspaces as id (id)}
				<div class="flex items-center gap-3 border-t border-line px-4 py-2.5 text-(--text-2)">
					<span class="flex-1 font-mono text-(length:--text-sm)/(--lh)">{id} (removed)</span>
					<Button size="sm" onclick={() => onallow(id)}>Allow again</Button>
				</div>
			{/each}
		</section>
	{/if}
</section>
