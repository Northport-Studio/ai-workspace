/** `yard server check` and `yard server install`: what this computer has and lacks, and installing what is missing. */
import { mkdtempSync, statfsSync } from "node:fs";
import { cpus, tmpdir, totalmem } from "node:os";
import { dirname, join, resolve } from "node:path";
import { runnerError } from "@yard/shared";
import { isRoot, loadConfig } from "../config.ts";
import { checkLine, checksReady, type Probe, runChecks } from "../deps/check.ts";
import { checkFor, DEPS, installPlan, isDep } from "../deps/install.ts";
import { yes } from "../docker-install.ts";
import { hostExec, resolveProgram } from "../exec.ts";
import { detailLine, emitSetup, nextLine, yesNoPrompt } from "../setup-steps.ts";
import { ask, fail, say, streamCommand } from "./runner-shared.ts";
import { arg, has } from "./util.ts";

/** What `yard server check` and `install` ask this machine. */
export function hostProbe(): Probe {
	return {
		platform: process.platform,
		cpus: cpus().length,
		memBytes: totalmem(),
		diskFree: (dir) => {
			// The data directory may not exist yet: its nearest existing parent is on the same disk.
			for (let d = resolve(dir); ; d = dirname(d)) {
				try {
					const s = statfsSync(d);
					return Number(s.bavail) * Number(s.bsize);
				} catch {
					if (dirname(d) === d) return null;
				}
			}
		},
		run: (argv, timeoutMs) => hostExec(argv, { timeoutMs }),
		which: (tool) => resolveProgram(tool),
	};
}

/** `yard server check [--json]`: what this computer has and lacks (`deps/check.ts`). Exits 0 when it can host workspaces. */
export async function checkCommand(): Promise<number> {
	const config = loadConfig();
	const checks = await runChecks(hostProbe(), { dataDir: config.dataDir, mode: (arg("mode") as "docker" | "direct" | undefined) ?? config.mode, boxImage: config.boxImage });
	for (const c of checks) {
		emitSetup({ type: "check", result: c });
		say(checkLine(c));
	}
	const ready = checksReady(checks);
	if (!ready) {
		const first = checks.find((c) => c.install) ?? checks.find((c) => c.error);
		if (first) fail(nextLine(first.install ? `yard server install ${first.install}` : "follow the guide, then run: yard server check", first.error?.code ?? null));
	}
	return ready ? 0 : 1;
}

/** `yard server install <docker|git|python|wsl> [--yes]`: installs one missing dependency, then checks again. */
export async function installCommand(): Promise<number> {
	const dep = process.argv[4];
	if (!isDep(dep)) {
		fail(`usage: yard server install ${DEPS.join("|")} [--yes] [--json]`);
		return 1;
	}
	const probe = hostProbe();
	const wslPresent = process.platform === "win32" ? (await probe.run(["wsl", "--status"], 15_000)).code === 0 : false;
	const plan = installPlan(dep, { platform: process.platform, arch: process.arch, root: isRoot(), wslPresent, tmpDir: mkdtempSync(join(tmpdir(), "yard-install-")) });
	if (!plan.ok) {
		emitSetup({ type: "install", dep, label: `Install ${dep}`, state: "failed", error: runnerError(plan.code, plan.reason) });
		fail(`cannot install ${dep} here: ${plan.reason}`);
		fail(nextLine(`install ${dep} yourself`, plan.code));
		return 1;
	}
	// Consent: the desktop app asked already and passes --yes; a terminal is asked here; anything else is refused.
	if (!has("yes")) {
		const answer = ask(yesNoPrompt(`Install ${dep}: ${plan.steps.map((s) => s.label.toLowerCase()).join(", then ")}?`));
		if (answer === null) {
			fail(`not installed: nobody was asked. Run it in a terminal, or add --yes once you agreed to install ${dep}.`);
			return 1;
		}
		if (!yes(answer)) {
			fail("not installed.");
			return 1;
		}
	}
	for (const step of plan.steps) {
		emitSetup({ type: "install", dep, label: step.label, state: "running", error: null });
		say(`${step.label}…${step.elevated ? " (your computer may ask for an administrator)" : ""}`);
		const code = await streamCommand(step.argv, (line) => say(detailLine(line)));
		if (code !== 0 && !step.okCodes?.includes(code)) {
			const err = runnerError(dep === "docker" ? "YRD-DOCKER-001" : dep === "git" ? "YRD-GIT-001" : dep === "python" ? "YRD-PY-001" : "YRD-WSL-001", `${step.argv.join(" ")} exited with code ${code}`);
			emitSetup({ type: "install", dep, label: step.label, state: "failed", error: err });
			fail(`${step.label} failed (exit code ${code}).`);
			fail(nextLine(`install ${dep} yourself`, err.code));
			return 1;
		}
		emitSetup({ type: "install", dep, label: step.label, state: "done", error: null });
	}
	if (plan.after) say(plan.after);
	// Checked again with the same check that found it missing.
	const config = loadConfig();
	const id = checkFor(dep);
	if (id === "python") return (await probe.run(process.platform === "win32" ? ["py", "-3", "--version"] : ["python3", "--version"], 10_000)).code === 0 ? 0 : 1;
	const after = (await runChecks(probe, { dataDir: config.dataDir, mode: dep === "git" ? "direct" : "docker", boxImage: config.boxImage })).find((c) => c.id === id);
	if (after) {
		emitSetup({ type: "check", result: after });
		say(checkLine(after));
	}
	// Docker Desktop installed but not started yet is still progress: the app starts it next.
	return !after || after.state === "ready" || (dep === "docker" && after.error?.code === "YRD-DOCKER-002") ? 0 : 1;
}
