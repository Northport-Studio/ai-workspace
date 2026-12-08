import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tempDir } from "./temp.ts";

/** Runs git in `cwd` for a test fixture, as a fixed author on `main`; throws with git's stderr when it fails. */
export async function git(cwd: string, ...args: string[]): Promise<string> {
	const proc = Bun.spawn(["git", "-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "init.defaultBranch=main", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${err}`);
	return out.trim();
}

/**
 * A repository on `main` with one commit ("init") holding `files` (a README unless given). With `bare`, a bare
 * repository to clone from and push to, as a remote is; it takes force pushes. Made at `dir`, or in a new temp directory.
 */
export async function gitRepo(options: { files?: Record<string, string>; bare?: boolean; dir?: string } = {}): Promise<string> {
	const dir = options.dir ?? tempDir("yard-repo-");
	const files = options.files ?? { "README.md": "# repo\n" };
	mkdirSync(dir, { recursive: true });
	const tree = options.bare ? tempDir("yard-seed-") : dir;
	if (options.bare) {
		await git(dir, "init", "--bare", "-q", "-b", "main");
		// As on GitHub; `git init` turns it off where the host's git sets core.sharedRepository.
		await git(dir, "config", "receive.denyNonFastForwards", "false");
	}
	await git(tree, "init", "-q", "-b", "main");
	for (const [path, content] of Object.entries(files)) {
		mkdirSync(dirname(join(tree, path)), { recursive: true });
		writeFileSync(join(tree, path), content);
	}
	await git(tree, "add", "-A");
	await git(tree, "commit", "-q", "-m", "init");
	if (options.bare) await git(tree, "push", "-q", dir, "main");
	return dir;
}
