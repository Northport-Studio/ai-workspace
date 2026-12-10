/**
 * Applying a hosting doctor proposal: the only part of the doctor that writes. It runs the doctor again, refuses a
 * proposal whose id no longer matches ("the situation changed"), and does only what that proposal listed: the route
 * file in a directory the doctor found as the proxy's bind mount and the runner can write, and the listen address
 * through the caller's `setListen`. Then it runs the doctor again for the new report and route test.
 */
import { renameSync, writeFileSync } from "node:fs";
import type { HostingDoctorApplyResult } from "@yard/shared/protocol";
import { type DoctorEnv, runDoctor } from "./doctor.ts";

export class StaleProposalError extends Error {
	constructor() {
		super("the situation changed since the report was made; run the check again");
	}
}

export interface ApplyIo {
	/** Saves the listen address where it is read from and applies it (live in the runner; for the next start in the CLI). */
	setListen(listen: string): Promise<void> | void;
	/** Defaults to an atomic write next to the target. */
	writeFile?: (path: string, text: string) => void;
}

const writeAtomic = (path: string, text: string) => {
	const tmp = `${path}.tmp-${process.pid}`;
	writeFileSync(tmp, text, { mode: 0o644 });
	renameSync(tmp, path);
};

export async function applyProposal(env: DoctorEnv, proposalId: string, io: ApplyIo): Promise<Omit<HostingDoctorApplyResult, "report"> & { report: HostingDoctorApplyResult["report"] }> {
	const before = await runDoctor(env);
	const proposal = before.report.proposal;
	if (!proposal || proposal.id !== proposalId) throw new StaleProposalError();
	const applied: string[] = [];
	if (before.plan.routeFile) {
		(io.writeFile ?? writeAtomic)(before.plan.routeFile.path, before.plan.routeFile.text);
		applied.push(`wrote ${before.plan.routeFile.path}`);
	}
	if (before.plan.listen) {
		await io.setListen(before.plan.listen);
		applied.push(`listen address set to ${before.plan.listen}`);
	}
	return { applied, report: (await runDoctor(env)).report };
}
