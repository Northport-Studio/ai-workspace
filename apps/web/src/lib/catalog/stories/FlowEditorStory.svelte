<script lang="ts">
	import type { FlowBundle, FlowBundleStep } from "@yard/shared/contract";
	import FlowEditor from "#lib/automations/editor/FlowEditor.svelte";
	import { FlowEditorState, blankFlow, newStep, type FlowEditorClient } from "#lib/automations/editor/flow-editor.svelte.ts";

	/* Fixtures for the flow editor (A58): a nightly build with a script, an agent, an approval and a notify step. */
	let { state = "step" }: { state?: string } = $props();

	const build: FlowBundle = {
		...blankFlow("Nightly build"),
		description: "Builds the app, asks an agent to read the failures and posts the result.",
		triggers: [{ type: "schedule", cron: "0 3 * * *", timezone: "Europe/Amsterdam" }, { type: "manual" }],
		inputs: [{ name: "branch", label: "Branch", type: "text", required: true, default: "main" }],
		steps: [
			{ ...newStep("script", []), id: "build", name: "Build", run: "scripts/build.sh --release", secrets: ["NPM_TOKEN"] } as FlowBundleStep,
			{ ...newStep("agent", []), id: "triage", name: "Read the failures", prompt: "Read the build log and say which change broke it.", if: "{{steps.build.status}} equals failed" } as FlowBundleStep,
			{ ...newStep("approval", []), id: "ok", name: "Release approval", approvers: ["ana", "lee"] } as FlowBundleStep,
			{ ...newStep("notify", []), id: "post", name: "Post the result", message: "Nightly build {{steps.build.status}}", to: ["#builds"], alwaysRun: true } as FlowBundleStep,
		],
		button: { label: "Build now", appliesTo: [], palette: true, agentTool: false },
	};
	const client: FlowEditorClient = {
		load: async () => ({}) as never,
		create: async () => ({}) as never,
		save: async () => ({}) as never,
		files: async () => ({
			object: {} as never,
			truncated: false,
			files: [
				{ path: "flow.yaml", dir: false, size: 1240, mtimeMs: 0, schema: "yard/flow@1", readOnly: false },
				{ path: "scripts", dir: true, size: 0, mtimeMs: 0, schema: null, readOnly: false },
				{ path: "scripts/build.sh", dir: false, size: 412, mtimeMs: 0, schema: null, readOnly: false },
				{ path: "README.md", dir: false, size: 380, mtimeMs: 0, schema: null, readOnly: false },
			],
		}),
		file: async () => ({ content: "#!/bin/sh\nnpm run build -- --release\n" }),
		setEnabled: async () => ({}),
		runs: async () => ({ runs: [] }),
		runFrom: async () => ({}) as never,
		move: async () => ({}),
		choices: async () => ({ runners: [{ id: "run_mac", name: "Build Mac", online: true }], agents: [{ id: "ag_1", name: "builder", model: "Sonnet" }], logins: [] }),
	};

	function editorFor(s: string): FlowEditorState {
		const ed = new FlowEditorState(() => ({ project: "prj_demo", id: s === "new" ? null : "obj_build" }), { client });
		if (s === "new") ed.open(blankFlow());
		else ed.open(build, "obj_build", 4);
		if (s === "step") ed.select(1);
		if (s === "triggers") ed.openSection("triggers");
		if (s === "problem") {
			ed.updateStep(2, { id: "build" });
			ed.select(2);
		}
		if (s === "files") ed.setView("files");
		return ed;
	}
	const editor = $derived(editorFor(state));
</script>

<div class="frame">
	{#if editor.flow}<FlowEditor {...editor.props(editor.flow, "#")} />{/if}
</div>

<style>
	.frame {
		height: 780px;
		padding: 16px;
	}
</style>
