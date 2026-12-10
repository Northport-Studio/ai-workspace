import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { RunnerConfig } from "../config.ts";
import { updatePersistedConfig } from "../persist.ts";
import { fail, say } from "./runner-shared.ts";
import { arg } from "./util.ts";

/**
 * `yard runner direct set|off`: where this runner listens for browsers that reach it on its own address. Saved in
 * the data directory; the running runner picks it up when restarted. The address itself (https://…) is set by an org
 * admin on the Runners page, and checked by the API against this machine's device key.
 */
export function directCommand(config: RunnerConfig): number {
	const action = process.argv[3];
	if (action === "off") {
		updatePersistedConfig(config.dataDir, { direct: undefined });
		say("direct serving is off. Restart Yard (yard runner service restart) to stop listening.");
		return 0;
	}
	if (action !== "set") {
		fail("usage: yard runner direct set --listen <host:port> [--cert <file> --key <file>] | yard runner direct off");
		return 1;
	}
	const listen = arg("listen");
	const cert = arg("cert");
	const key = arg("key");
	if (!listen || !/^([\w.-]+|\[[0-9a-f:]+\]):\d{1,5}$/i.test(listen)) {
		fail("--listen <host:port> is required, e.g. 127.0.0.1:7443 behind a reverse proxy, or 0.0.0.0:443 with --cert and --key");
		return 1;
	}
	if (!!cert !== !!key) {
		fail("--cert and --key go together");
		return 1;
	}
	for (const file of [cert, key]) {
		if (file && !existsSync(file)) {
			fail(`no such file: ${file}`);
			return 1;
		}
	}
	updatePersistedConfig(config.dataDir, { direct: { listen, ...(cert && key ? { cert: resolve(cert), key: resolve(key) } : {}) } });
	say(`saved: listen on ${listen}${cert ? " with your certificate" : " (put an https proxy or tunnel in front)"}.`);
	say("Restart Yard (yard runner service restart), then an org admin sets the https address on the Computers page → Settings.");
	return 0;
}
