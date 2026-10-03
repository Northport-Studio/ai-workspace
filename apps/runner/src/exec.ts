/** Runs a host command and collects its output. Used for docker, useradd and friends — never for repo code. */
export interface HostResult {
	code: number;
	stdout: string;
	stderr: string;
}

export type HostExec = (argv: string[], options?: { stdin?: string; timeoutMs?: number }) => Promise<HostResult>;

export const hostExec: HostExec = async (argv, options = {}) => {
	const spawned = (() => {
		try {
			return Bun.spawn(argv, { stdout: "pipe", stderr: "pipe", stdin: options.stdin !== undefined ? "pipe" : "ignore" });
		} catch (err) {
			return err instanceof Error ? err : new Error(String(err));
		}
	})();
	// A missing program (no `docker` on PATH) is an ordinary failed result, not a crash.
	if (spawned instanceof Error) return { code: 127, stdout: "", stderr: spawned.message };
	const proc = spawned;
	if (options.stdin !== undefined && proc.stdin) {
		proc.stdin.write(options.stdin);
		await proc.stdin.end();
	}
	const timer = options.timeoutMs ? setTimeout(() => proc.kill(), options.timeoutMs) : null;
	const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	if (timer) clearTimeout(timer);
	return { code, stdout, stderr };
};
