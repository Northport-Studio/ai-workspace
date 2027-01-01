import { networkInterfaces } from "node:os";
import { FILES_REVEAL_FEATURE, MACHINE_WAKE_FEATURE } from "@yard/shared/protocol";
import { hostExec } from "../exec.ts";
import { revealFile } from "../machine/reveal.ts";
import { sendWake, wakeInfo } from "../machine/wake.ts";
import { gatewayMac } from "../machine/gateway.ts";
import type { Runner } from "../runner.ts";

/** What `capabilities` says about this machine's own side (since 0.74.0): where it can be woken, and whether it is a desktop. */
export async function machineCapabilities(desktop: boolean) {
	const wake = wakeInfo(networkInterfaces());
	return {
		wake: wake ? { ...wake, gatewayMac: await gatewayMac() } : null,
		desktop,
		features: desktop ? [MACHINE_WAKE_FEATURE, FILES_REVEAL_FEATURE] : [MACHINE_WAKE_FEATURE],
	};
}

/** `machine.wake` (wake a sleeping machine on this network) and `files.reveal` (show a file on this desktop). */
export function registerMachineHandlers(this: Runner): void {
	const r = this.registry;
	r.method("machine.wake", async (p) => ({ sent: await sendWake(p.mac, p.broadcast) }));
	r.method("files.reveal", (p) => revealFile(this.account(p.workspaceId).home, p.path, { desktop: this.config.desktop === true, exec: (argv) => hostExec(argv, { timeoutMs: 10_000 }) }));
}
