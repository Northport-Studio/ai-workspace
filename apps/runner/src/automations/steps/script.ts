/**
 * A `script` step (A55): a file of the bundle's `scripts/` (run by its extension) or a command line, **in the project's
 * box** as the workspace user (`driver.exec`), never in this process. Values reach the box on stdin (`envLines`), never
 * on a command line. The step's process group is killed on Stop or its timeout.
 *
 * Output: the last line of stdout that is a JSON object (`{"version": "1.4.2"}`) becomes the step's output, which
 * later steps read as `{{steps.<id>.version}}`; the rest is the step's log.
 */
import type { FlowBundleStep } from "@yard/shared/contract";
import type { HandlerResult } from "@yard/monitors";
import { envLines, READ_ENV } from "../../actions/index.ts";
import type { AutomationBox } from "../engine.ts";

type ScriptStep = Extract<FlowBundleStep, { type: "script" }>;

const MAX_LOG = 256 * 1024;
const DEFAULT_TIMEOUT_MS = 30 * 60_000;

/** What runs in the box: the script by its extension, or the command line. `$FLOW` is the bundle's folder in the box. */
const BODY = `cd "$FLOW"
F="$FLOW/scripts/$RUNCMD"
if [ -f "$F" ]; then
  case "$F" in
    *.py) exec python3 "$F" ;;
    *.sh) exec bash "$F" ;;
    *.js|*.mjs) exec node "$F" ;;
    *.ts) exec bun "$F" ;;
    *) chmod +x "$F" 2>/dev/null; exec "$F" ;;
  esac
fi
exec bash -c "$RUNCMD"`;

export function lastJsonLine(text: string): Record<string, unknown> | null {
	const lines = text.trimEnd().split("\n");
	for (let i = lines.length - 1; i >= Math.max(0, lines.length - 20); i--) {
		const line = lines[i]!.trim();
		if (!line.startsWith("{") || !line.endsWith("}")) continue;
		try {
			const v = JSON.parse(line) as unknown;
			if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
		} catch {
			// not JSON: part of the log
		}
	}
	return null;
}

/**
 * The step runs in its own session; its leader's pid sits in the box's temp folder so Stop can end the group. Git Bash
 * (a direct-mode runner on Windows) has no `setsid`: there job control (`set -m`) gives the step a group of its own.
 */
const LAUNCH = `${READ_ENV}
P="\${TMPDIR:-/tmp}/yard-step-$YARD_RUN-$YARD_STEP.pid"
if command -v setsid >/dev/null 2>&1; then setsid bash -c "$STEP_BODY" </dev/null 2>&1 &
else set -m; bash -c "$STEP_BODY" </dev/null 2>&1 & fi
echo $! > "$P"
wait $!
c=$?
rm -f "$P"
exit $c`;

/** TERM, then KILL, to the step's process group: killing the exec client does not reach the box. */
const KILL = `${READ_ENV}
P="\${TMPDIR:-/tmp}/yard-step-$YARD_RUN-$YARD_STEP.pid"
p=$(cat "$P" 2>/dev/null || true)
[ -n "$p" ] || exit 0
kill -TERM -- -"$p" 2>/dev/null || true
sleep 1
kill -KILL -- -"$p" 2>/dev/null || true`;

export async function runScriptStep(box: AutomationBox, runId: string, step: ScriptStep, env: Record<string, string>, resolve: (t: string) => string, track: (kill: () => void) => () => void): Promise<HandlerResult> {
	const run = resolve(step.run);
	const ids = { FLOW: box.flowDir, YARD_RUN: runId, YARD_STEP: step.id };
	const handle = box.driver.exec(box.spec, ["bash", "-c", LAUNCH], {
		stdin: envLines({ ...env, ...ids, RUNCMD: run, STEP_BODY: BODY }),
		cwd: box.spec.home,
	});
	const killGroup = () => {
		const k = box.driver.exec(box.spec, ["bash", "-c", KILL], { stdin: envLines(ids), cwd: box.spec.home });
		void k.exited.finally(() => handle.kill());
	};
	let timedOut = false;
	const untrack = track(killGroup);
	const timer = setTimeout(() => {
		timedOut = true;
		killGroup();
	}, step.timeoutMs ?? DEFAULT_TIMEOUT_MS);
	try {
		const [out, code] = await Promise.all([new Response(handle.stdout).text(), handle.exited]);
		const log = out.length > MAX_LOG ? out.slice(-MAX_LOG) : out;
		if (timedOut) return { status: "timeout", error: `the step ran longer than ${Math.round((step.timeoutMs ?? DEFAULT_TIMEOUT_MS) / 1000)} s`, log: [log] };
		const output = { exitCode: code, ...(lastJsonLine(log) ?? {}) };
		return code === 0 ? { status: "passed", output, log: [log] } : { status: "failed", output, error: `exited with ${code}`, log: [log] };
	} finally {
		clearTimeout(timer);
		untrack();
	}
}
