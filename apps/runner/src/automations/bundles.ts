/**
 * Writes `.flow` bundles of indexed automations (DM20): `flow.yaml` as the API sends it, the action's files from
 * `actions/<slug>/` (all but `action.yaml`) as `scripts/`, and `.meta/state.json`. Everything goes through the jail.
 * A bundle that has a `flow.yaml` is never overwritten. Until cut-over the actions repository stays what runs, so the
 * bundle is a copy. A home on layout v1 gets them too: an automation's script steps run from its `scripts/`, so one
 * without its bundle cannot run them.
 */
import type { FlowBundleWrite, FlowBundleWriteResult } from "@yard/shared/protocol";
import { bundleMetaPath, flowBundlePath } from "../fs/layout.ts";
import { safeCopy, safeList, safeMkdir, safeReadText, safeWrite } from "../fs/safe.ts";

const MAX_SCRIPT_FILES = 500;
const MAX_DEPTH = 8;
/** Never copied out of an action folder. */
const SKIP = new Set(["action.yaml", ".git", ".DS_Store"]);

/** Copies `from/` under `to/`, file by file through the jail; how many files. */
function copyTree(home: string, from: string, to: string, depth = 0, count = { n: 0 }): number {
	if (depth > MAX_DEPTH) return count.n;
	for (const name of safeList(home, from).sort()) {
		if (count.n >= MAX_SCRIPT_FILES) break;
		if (depth === 0 && SKIP.has(name)) continue;
		if (name === ".git") continue;
		const src = `${from}/${name}`;
		const dst = `${to}/${name}`;
		if (safeCopy(home, src, home, dst)) count.n++;
		else if (safeList(home, src).length) copyTree(home, src, dst, depth + 1, count);
	}
	return count.n;
}

export function writeFlowBundle(home: string, b: FlowBundleWrite): FlowBundleWriteResult {

	try {
		const dir = flowBundlePath(b.slug);
		if (safeReadText(home, `${dir}/flow.yaml`) !== null) return { slug: b.slug, state: "exists", scripts: 0 };
		safeMkdir(home, dir);
		const scripts = b.scriptsFrom ? copyTree(home, `actions/${b.scriptsFrom}`, `${dir}/scripts`) : 0;
		safeWrite(home, bundleMetaPath(dir, "state.json"), `${JSON.stringify(b.state, null, 2)}\n`);
		// Last: a bundle with its flow.yaml is complete (a cut-off write is redone next time).
		safeWrite(home, `${dir}/flow.yaml`, b.flowYaml.endsWith("\n") ? b.flowYaml : `${b.flowYaml}\n`);
		return { slug: b.slug, state: "written", scripts };
	} catch (err) {
		return { slug: b.slug, state: "failed", scripts: 0, error: (err as Error).message.slice(0, 300) };
	}
}

export const writeFlowBundles = (home: string, bundles: readonly FlowBundleWrite[]): FlowBundleWriteResult[] => bundles.map((b) => writeFlowBundle(home, b));
