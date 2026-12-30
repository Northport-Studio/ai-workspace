<script lang="ts">
	/* The Actions components with demo data: one `kind` per component, the args its story's controls change. */
	import {
		ActionBadge,
		ActionCallCard,
		ActionChangeCard,
		ActionDiagnosis,
		ActionGitStrip,
		ActionInputField,
		ActionRow,
		ActionRunRow,
		ActionRunStep,
		ActionSecretsTable,
		ActionStepCard,
		ActionStepList,
		ActionTable,
		ActionVersionRow,
		type ActionBadgeKind,
		type ActionCallState,
		type ActionFieldValue,
		type StatusTone,
	} from "@yard/shared/ui";
	import { DEMO_ACTION_ROWS, DEMO_DIFF, DEMO_PARAMS, DEMO_RUN_STEPS, DEMO_SECRETS, DEMO_TOOLS } from "../actions-demo.ts";

	let {
		kind = "ActionRow",
		badge = "script",
		label = "",
		stepState = "failed",
		git = true,
		error = false,
		field = "choice",
		diff = false,
		proposed = true,
		problems = false,
		callState = "done",
		canEdit = true,
	}: {
		kind?: string;
		badge?: string;
		label?: string;
		stepState?: string;
		git?: boolean;
		error?: boolean;
		field?: string;
		diff?: boolean;
		proposed?: boolean;
		problems?: boolean;
		callState?: string;
		canEdit?: boolean;
	} = $props();

	let note = $state("");
	const say = (text: string) => () => (note = text);
	let value = $state<ActionFieldValue | undefined>(undefined);
	let skipped = $state<string[]>([]);
	let menu = $state<string | null>(null);

	const FIELDS = {
		text: { name: "name", label: "Menu name", type: "text" as const, required: true },
		choice: { name: "paper", label: "Paper", type: "choice" as const, options: ["A4", "Letter", "Same as image"] },
		select: { name: "typeface", label: "Typeface", type: "choice" as const, options: ["Closest match", "Garamond", "Inter", "Playfair", "Source Serif"] },
		bool: { name: "check_text", label: "Check the text with an agent", type: "bool" as const },
		number: { name: "copies", label: "Copies", type: "number" as const, description: "How many PDFs per page." },
		files: { name: "pages", label: "Menu pages", type: "files" as const, accept: ["png", "jpg"], required: true },
	};
	const STEP_STATES: Record<string, { label: string; tone: StatusTone }> = {
		passed: { label: "3 m 12 s", tone: "ok" },
		failed: { label: "Failed after 1 m 6 s", tone: "danger" },
		running: { label: "Running", tone: "info" },
		waiting: { label: "Waiting", tone: "warn" },
		not_run: { label: "not run", tone: "neutral" },
	};
	const CALL: Record<string, ActionCallState> = {
		loading: { kind: "loading" },
		running: { kind: "running" },
		done: { kind: "done", text: "Done in 41 s · 12 files in", folder: "files/screenshots/out/" },
		waiting: { kind: "waiting", label: "Waiting for your approval", detail: "Ask before uploading", canApprove: true },
		failed: { kind: "failed", error: "Building depot 2814091: content folder not found" },
	};
</script>

<div class="flex w-full max-w-[1000px] flex-col gap-3">
	{#if kind === "ActionBadge"}
		<div class="flex flex-wrap gap-2">
			<ActionBadge kind={badge as ActionBadgeKind} label={label || undefined} />
			{#each ["script", "agent", "approval", "action", "wait", "if", "notify"] as other (other)}<ActionBadge kind={other as ActionBadgeKind} />{/each}
		</div>
	{:else if kind === "ActionRow"}
		<div class="flex flex-col divide-y divide-line overflow-hidden rounded-(--r-3) border border-line bg-(--panel)">
			{#each DEMO_ACTION_ROWS as row (row.title)}
				<ActionRow {...row} drag={{ draggable: true }} menuOpen={menu === row.title} {canEdit} onrun={say(`Run ${row.title}`)} onedit={say(`Edit ${row.title}`)} onmenu={() => (menu = menu === row.title ? null : row.title)} />
			{/each}
		</div>
	{:else if kind === "ActionRunRow"}
		<div class="flex flex-col divide-y divide-line overflow-hidden rounded-(--r-3) border border-line bg-(--panel)">
			<ActionRunRow title="Publish to Steam" href="#run-15" line="Run 15 · tag v0.9.3-beta · by Claude Code in Store page refresh" status={{ label: "Waiting for Steam Guard · 2 m", tone: "warn", icon: "shield" }} result="step 4 of 5" when="just now" />
			<ActionRunRow title="Store screenshots" href="#run-3" line="Run 3 · by Claude Code in Store page refresh" status={{ label: "Succeeded", tone: "ok" }} result="12 files" when="4 m" />
			<ActionRunRow title="Publish to Steam" href="#run-14" line="Run 14 · tag v0.9.3" status={{ label: "Failed at step 4", tone: "danger" }} result="fixed in v5" when="1 h" />
		</div>
	{:else if kind === "ActionGitStrip"}
		<ActionGitStrip enabled={git} remote="northport-studio/useyard-actions" branch="main" pushed="Pushed 3 min ago" pushError={error ? "remote rejected: permission denied" : null} onhistory={say("History")} onsettings={say("Settings")} />
	{:else if kind === "ActionStepCard"}
		<div class="flex flex-col gap-3">
			<ActionStepCard icon="tag" title="When a tag v* is pushed to godot-game" aside="or Run by hand" chips={[{ label: "Inputs", items: ["version", "branch: default · beta"] }]} />
			<ActionStepCard number={1} title="Export Godot build" badge={{ kind: "script" }} line="action" chips={[{ label: "repo", items: ["godot-game @ tag"] }, { label: "writes", items: ["files/builds/{{version}}/windows", "…/linux"], writes: true }]} onmenu={say("Step menu")} />
			<ActionStepCard number={2} title="Upload to Steam" badge={{ kind: "script" }} selected line="script" chips={[{ label: "tools", items: ["steamcmd"] }, { label: "reads", items: ["steam/*.vdf", "files/builds/{{version}}"] }, { label: "secrets", items: ["STEAM_USER", "STEAM_PASSWORD"] }]} drag={{ draggable: true }} onmenu={say("Step menu")} />
			<ActionStepCard number={3} title="Draft patch notes" badge={{ kind: "agent" }} line="agent · commits since the last tag" chips={[{ label: "writes", items: ["files/builds/{{version}}/notes.md"], writes: true }]} last />
		</div>
	{:else if kind === "ActionRunStep"}
		<div class="flex flex-col gap-3">
			{#each DEMO_RUN_STEPS as step, i (step.title)}
				<ActionRunStep number={i + 1} title={step.title} state={i === 3 ? (stepState as "failed") : step.state} status={i === 3 ? STEP_STATES[stepState]! : step.status} summary={step.summary} outputs={step.outputs} events={i === 3 ? step.events : []} last={i === DEMO_RUN_STEPS.length - 1} selected={i === 3} onselect={say(step.title)} />
			{/each}
		</div>
	{:else if kind === "ActionInputField"}
		<div class="max-w-[640px]"><ActionInputField field={FIELDS[field as keyof typeof FIELDS] ?? FIELDS.text} {value} onchange={(v) => (value = v)} onfiles={(files) => (value = [...(Array.isArray(value) ? value : []), ...files.map((f) => `uploads/${f.name}`)])} error={error ? "Fill this in" : null} disabled={!canEdit} /></div>
	{:else if kind === "ActionStepList"}
		<div class="max-w-[640px]">
			<ActionStepList
				steps={[
					{ id: "trace", name: "Trace the shapes and lines (vtracer)", badge: "script" },
					{ id: "check", name: "Read the text and check it against the picture", badge: "agent", optional: true, on: !skipped.includes("check") },
					{ id: "pdf", name: "Set the text in the typeface and write the PDF", badge: "script" },
				]}
				disabled={!canEdit}
				ontoggle={(id: string, on: boolean) => (skipped = on ? skipped.filter((s: string) => s !== id) : [...skipped, id])}
			/>
		</div>
	{:else if kind === "ActionTable"}
		<ActionTable label="Toolbox" columns={[{ label: "Tool" }, { label: "Version" }, { label: "Installed from", grow: 2 }, { label: "Cached" }]} rows={DEMO_TOOLS} onremove={canEdit ? (id) => (note = `Remove ${id}`) : undefined} />
		<ActionTable label="Parameters" columns={[{ label: "Name" }, { label: "Type" }, { label: "Required", grow: 0.6 }, { label: "For the agent", grow: 2 }]} rows={DEMO_PARAMS} />
	{:else if kind === "ActionSecretsTable"}
		<ActionSecretsTable secrets={DEMO_SECRETS} open={menu} onmenu={(id) => (menu = menu === id ? null : id)} />
	{:else if kind === "ActionVersionRow"}
		<div class="flex flex-col divide-y divide-line overflow-hidden rounded-(--r-3) border border-line bg-(--panel)">
			<ActionVersionRow number={proposed ? null : 5} status={proposed ? "proposed" : "applied"} branch="chat/post-to-releases" summary="Post the build number to #releases after the upload" by="Claude Code" when="10 m" files={[{ path: "workflow.yaml", added: 9, removed: 1 }, { path: "notify.sh", added: 14, removed: 0 }]} problems={problems ? ["steps.4.run: a script step needs run"] : []} diff={diff ? DEMO_DIFF : null} {canEdit} onviewdiff={say("View diff")} onapply={say("Apply")} ondiscard={say("Discard")} ontest={say("Test run")} />
			<ActionVersionRow number={4} status="applied" current branch="edit/publish-to-steam-2" summary="Fix depot content root" by="Henrik Schwebcke" when="1 h" files={[{ path: "steam/app_build.vdf", added: 1, removed: 1 }]} onviewdiff={say("View diff")} />
		</div>
	{:else if kind === "ActionDiagnosis"}
		<div class="max-w-[480px]"><ActionDiagnosis agent="Claude Code" text={"Sign-in worked. The depot file still points at `..\\content\\windows`, the folder from your Windows ContentBuilder setup; on the computer the build is in `files/builds/0.9.3/windows`."} {canEdit} onfix={say("Let the agent fix it")} onedit={say("Edit myself")} /></div>
	{:else if kind === "ActionChangeCard"}
		<div class="max-w-[360px]"><ActionChangeCard title="Draft v5 · branch chat/post-to-releases" files={[{ path: "publish-to-steam/workflow.yaml", added: 9, removed: 1 }, { path: "publish-to-steam/notify.sh", added: 14, removed: 0 }]} problems={problems ? ["steps.4.run: a script step needs run"] : []} error={error ? "Not applied: action.yaml has problems" : null} canApply={canEdit} onapply={say("Apply")} ondiff={say("View diff")} /></div>
	{:else if kind === "ActionCallCard"}
		<div class="max-w-[420px]"><ActionCallCard toolName="store_screenshots" params={{ files: "captures/0.9.3/*.png", sizes: "capsule, header, library" }} state={CALL[callState] ?? CALL.done!} runHref="#run-3" runLabel="Run 3" error={error ? "Not approved: you are not an approver of this step" : null} onapprove={say("Approve")} /></div>
	{/if}
	{#if note}<p class="m-0 text-(length:--text-sm)/(--lh) text-(--text-2)" data-story-note>{note}</p>{/if}
</div>
