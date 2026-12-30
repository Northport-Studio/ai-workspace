/**
 * Reading `.flow` bundles (plan A, A55): `.yard/automations/<slug>.flow/flow.yaml` (`yard/flow@1`), parsed and checked.
 * Everything goes through the jail (`fs/safe.ts`): a linked `flow.yaml` or bundle is never followed. Nothing here writes.
 */
import { FLOW_FILE, parseFlow, type FlowBundle } from "@yard/shared/contract";
import { flowBundlePath } from "../fs/layout.ts";
import { safeRead } from "../fs/safe.ts";
import { listBundles } from "../objects/read.ts";
import { yamlParse } from "../objects/validate.ts";

const FLOW_YAML_MAX_BYTES = 256 * 1024;

export interface FlowRead {
	slug: string;
	/** `.yard/automations/<slug>.flow`. */
	path: string;
	flow: FlowBundle | null;
	/** Why `flow` is null: no `flow.yaml`, YAML that does not parse, or each problem the schema found. */
	problems: string[];
}

/** One bundle's `flow.yaml`, by slug. A missing file is `problems: ["no flow.yaml"]`. */
export function readFlow(home: string, slug: string): FlowRead {
	const path = flowBundlePath(slug);
	const raw = safeRead(home, `${path}/${FLOW_FILE}`, FLOW_YAML_MAX_BYTES);
	if (!raw) return { slug, path, flow: null, problems: [`no ${FLOW_FILE}`] };
	let data: unknown;
	try {
		data = yamlParse(raw.toString("utf8"));
	} catch (err) {
		return { slug, path, flow: null, problems: [`${FLOW_FILE} is not YAML: ${(err as Error).message.slice(0, 200)}`] };
	}
	const parsed = parseFlow(data);
	if (!parsed.flow) return { slug, path, flow: null, problems: parsed.problems };
	// The folder names the flow: a `name:` that disagrees is taken from the folder (a renamed bundle keeps working).
	return { slug, path, flow: parsed.flow.name === slug ? parsed.flow : { ...parsed.flow, name: slug }, problems: [] };
}

/** Every `.flow` bundle of a project home, read. */
export function readFlows(home: string): { flows: FlowRead[]; truncated: boolean } {
	const { bundles, truncated } = listBundles(home, "flow");
	return { flows: bundles.map((b) => readFlow(home, b.stem)), truncated };
}
