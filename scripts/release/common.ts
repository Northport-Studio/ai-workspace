/** What every `bun run release` command shares: where things are, options, and running a step. */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const root = resolve(import.meta.dir, "..", "..");
export const dist = (...parts: string[]) => join(root, "dist", ...parts);

/** `--name value` options, `--flag` switches and the positional words of a command line. */
export class Args {
	constructor(readonly argv: string[]) {}
	opt(name: string): string | undefined {
		const i = this.argv.indexOf(`--${name}`);
		if (i === -1) return undefined;
		const value = this.argv[i + 1];
		if (value === undefined || value.startsWith("--")) throw new ReleaseError(`--${name} needs a value`);
		return value;
	}
	has(name: string): boolean {
		return this.argv.includes(`--${name}`);
	}
	/** Words that are neither options nor their values. */
	words(valued: string[]): string[] {
		const out: string[] = [];
		for (let i = 0; i < this.argv.length; i++) {
			const a = this.argv[i]!;
			if (a.startsWith("--")) {
				if (valued.includes(a.slice(2))) i++;
				continue;
			}
			out.push(a);
		}
		return out;
	}
}

/** A failure the person can act on: printed without a stack. */
export class ReleaseError extends Error {}

/** Runs a command with its output on this terminal; throws when it fails. */
export function run(cmd: string[], options: { cwd?: string; env?: Record<string, string | undefined> } = {}): void {
	console.log(`$ ${cmd.join(" ")}`);
	const proc = Bun.spawnSync(cmd, { cwd: options.cwd ?? root, env: { ...process.env, ...options.env }, stdout: "inherit", stderr: "inherit", stdin: "inherit" });
	if (proc.exitCode !== 0) throw new ReleaseError(`${cmd.slice(0, 3).join(" ")} failed (exit ${proc.exitCode})`);
}

/** Runs a command and answers its stdout; null when it fails. */
export function capture(cmd: string[], options: { cwd?: string; env?: Record<string, string | undefined> } = {}): { ok: boolean; stdout: string; stderr: string } {
	const proc = Bun.spawnSync(cmd, { cwd: options.cwd ?? root, env: { ...process.env, ...options.env }, stdout: "pipe", stderr: "pipe" });
	return { ok: proc.exitCode === 0, stdout: proc.stdout.toString(), stderr: proc.stderr.toString() };
}

/** The release pipeline's Ed25519 key (PKCS#8, base64 DER). Never printed. */
export const signingKey = () => process.env.YARD_RELEASE_SIGNING_KEY?.trim() || null;

export const sha256 = (data: Uint8Array) => new Bun.CryptoHasher("sha256").update(data).digest("hex");

export const readJson = <T>(path: string): T | null => (existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : null);
