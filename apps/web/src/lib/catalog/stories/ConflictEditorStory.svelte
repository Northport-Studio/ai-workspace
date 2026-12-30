<script lang="ts">
	/* Demo of the Changes tab's conflict editor: a merge of main half done, its conflicts resolved by hand. Nothing is saved. */
	import ConflictEditor from "#lib/code/ConflictEditor.svelte";
	import { ManualMerge, type ConflictFile } from "#lib/code/manual-merge.svelte.ts";

	let { files = "several", phone = false }: { files?: string; phone?: boolean } = $props();
	let note = $state("nothing yet"); // ui-state: the demo's last action

	/** The editor's own state, with saving and committing only noted. */
	class DemoMerge extends ManualMerge {
		override async save(): Promise<boolean> {
			note = "save file";
			return true;
		}
		override async finish(): Promise<boolean> {
			note = "commit merge";
			return true;
		}
	}

	const SCHEDULE = [
		"import { addDays } from \"./dates.ts\";\n",
		"\n",
		"export function nextRun(from: Date): Date {\n",
		"<<<<<<< HEAD\n",
		"\treturn addDays(from, 7);\n",
		"||||||| 1f0c2ab\n",
		"\treturn addDays(from, 1);\n",
		"=======\n",
		"\tconst days = from.getDay() === 5 ? 3 : 1;\n",
		"\treturn addDays(from, days);\n",
		">>>>>>> main\n",
		"}\n",
		"\n",
		"export const LABEL = {\n",
		"<<<<<<< HEAD\n",
		"\tweekly: \"Every week\",\n",
		"=======\n",
		"\tdaily: \"Every weekday\",\n",
		">>>>>>> main\n",
		"};\n",
	].join("");
	const README = ["# Scheduler\n", "<<<<<<< HEAD\n", "Runs once a week.\n", "=======\n", "Runs every weekday, skipping weekends.\n", ">>>>>>> main\n"].join("");

	const base: ConflictFile = { loading: false, error: null, binary: false, missing: false, saved: "", picks: {}, editing: null, whole: null, saving: false };
	const merge = new DemoMerge({ workspaceId: "ws_demo", container: "scheduler", repo: "atlas", toast: () => {}, onfinished: () => {} });

	$effect.pre(() => {
		merge.files.clear();
		merge.files.set("src/schedule.ts", { ...base, saved: SCHEDULE, picks: files === "resolved" ? { 0: "theirs", 1: "both" } : { 1: "both" } });
		if (files !== "one") {
			merge.files.set("README.md", { ...base, saved: files === "resolved" ? "# Scheduler\n\nRuns every weekday, skipping weekends.\n" : README });
			merge.files.set("assets/logo.png", { ...base, binary: true });
		}
		merge.selected = "src/schedule.ts";
	});
</script>

<div class="frame" style:width={phone ? "390px" : "100%"}>
	<ConflictEditor {merge} branch="nightly-schedule" base="main" {phone} onabort={() => (note = "abort merge")} />
</div>
<span class="p-c2 note">Last action: {note}</span>

<style>
	.frame {
		border-radius: var(--r-3);
		box-shadow: 0 0 0 1px var(--line);
		background: var(--bg);
	}
	.note {
		font-size: var(--text-sm);
	}
</style>
