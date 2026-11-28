import { chmodSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { hostExec } from "./exec.ts";
import { checkForUpdate, installUpdate, pathNotice, type ReleaseFile, shadowingYard, shadowWarning, updateNotice } from "./update.ts";

const platform = process.platform === "win32" ? "windows" : process.platform;
const sha256 = (data: Uint8Array) => new Bun.CryptoHasher("sha256").update(data).digest("hex");

/** A release as the API serves it: an archive holding a `yard` that prints `version`. */
function release(version: string) {
	const dir = mkdtempSync(join(tmpdir(), "yard-release-"));
	writeFileSync(join(dir, "yard"), `#!/bin/sh\necho ${version}\n# build ${Math.random()}\n`);
	chmodSync(join(dir, "yard"), 0o755);
	const name = `yard-${platform}-${process.arch}.tar.gz`;
	const tar = Bun.spawnSync(["tar", "-czf", join(dir, name), "-C", dir, "yard"]);
	if (tar.exitCode !== 0) throw new Error(tar.stderr.toString());
	const archive = new Uint8Array(readFileSync(join(dir, name)));
	const file: ReleaseFile = { name, os: platform, arch: process.arch, size: archive.length, sha256: sha256(archive), url: `https://api.test/releases/${name}` };
	let downloads = 0;
	const serve = (async (input: string | URL | Request) => {
		const url = String(input instanceof Request ? input.url : input);
		if (url.endsWith("/v1/runner/releases")) return Response.json({ latest: { version, files: [file] } });
		downloads++;
		return new Response(archive);
	}) as typeof fetch;
	return { file, serve, script: readFileSync(join(dir, "yard"), "utf8"), downloads: () => downloads };
}

describe("yard update", () => {
	test("on the newest version there is nothing to do; --force downloads, verifies and installs that version again", async () => {
		const newest = release("1.4.0");
		expect(await checkForUpdate("https://api.test", { fetch: newest.serve, current: "1.4.0" })).toBeNull();
		expect(await checkForUpdate("https://api.test/", { fetch: newest.serve, current: "1.3.9" })).toMatchObject({ current: "1.3.9", latest: "1.4.0", kind: "minor" });

		const forced = await checkForUpdate("https://api.test", { fetch: newest.serve, current: "1.4.0", force: true });
		expect(forced).toMatchObject({ current: "1.4.0", latest: "1.4.0", file: { sha256: newest.file.sha256 } });
		// Asking is not installing: `--check --force` stops here.
		expect(newest.downloads()).toBe(0);

		// The installed executable is replaced by the downloaded build of the same version.
		const bin = mkdtempSync(join(tmpdir(), "yard-bin-"));
		const target = join(bin, "yard");
		writeFileSync(target, "#!/bin/sh\necho 1.4.0\n# the damaged install\n");
		chmodSync(target, 0o755);
		await installUpdate(forced!, target, hostExec, { fetch: newest.serve });
		expect(newest.downloads()).toBe(1);
		expect(readFileSync(target, "utf8")).toBe(newest.script);
		expect((await hostExec([target, "version"])).stdout.trim()).toBe("1.4.0");
	});

	test("a forced download that does not match its checksum changes nothing", async () => {
		const newest = release("1.4.0");
		const forced = (await checkForUpdate("https://api.test", { fetch: newest.serve, current: "1.4.0", force: true }))!;
		const bin = mkdtempSync(join(tmpdir(), "yard-bin-"));
		const target = join(bin, "yard");
		writeFileSync(target, "the install as it was\n");
		await expect(installUpdate({ ...forced, file: { ...forced.file!, sha256: "0".repeat(64) } }, target, hostExec, { fetch: newest.serve })).rejects.toThrow("checksum");
		expect(readFileSync(target, "utf8")).toBe("the install as it was\n");
	});

	test("with no builds served, --force has nothing to install", async () => {
		const none = (async () => Response.json({ latest: null })) as unknown as typeof fetch;
		expect(await checkForUpdate("https://api.test", { fetch: none, current: "1.4.0", force: true })).toBeNull();
	});
});

describe("the notice when yard is not on PATH", () => {
	const bin = "/home/alex/.yard/bin";

	test("nothing is said when the folder is on PATH", () => {
		expect(pathNotice(bin, { env: { PATH: `/usr/bin:${bin}:/bin`, SHELL: "/bin/bash" }, platform: "linux" })).toBeNull();
		expect(pathNotice(`${bin}/`, { env: { PATH: `${bin}`, SHELL: "/bin/zsh" }, platform: "darwin" })).toBeNull();
		expect(pathNotice("C:\\Users\\Alex\\AppData\\Local\\Yard\\bin", { env: { Path: "C:\\Windows;c:\\users\\alex\\appdata\\local\\yard\\bin\\" }, platform: "win32" })).toBeNull();
	});

	test("each shell gets its own line and the file to keep it in", () => {
		const env = (SHELL: string | undefined) => ({ PATH: "/usr/local/bin:/usr/bin:/bin", SHELL });
		expect(pathNotice(bin, { env: env("/bin/bash"), platform: "linux" })).toBe(`${bin} is not on your PATH. Add this line to ~/.bashrc, and run it here to use yard in this terminal:\n  export PATH="${bin}:$PATH"`);
		expect(pathNotice(bin, { env: env("/bin/bash"), platform: "darwin" })).toContain("Add this line to ~/.bash_profile,");
		expect(pathNotice(bin, { env: env("/usr/bin/zsh"), platform: "linux" })).toContain("Add this line to ~/.zshrc,");
		expect(pathNotice(bin, { env: env("/usr/bin/fish"), platform: "linux" })).toBe(`${bin} is not on your PATH. Add it with:\n  fish_add_path "${bin}"`);
		expect(pathNotice(bin, { env: env(undefined), platform: "linux" })).toBe(`${bin} is not on your PATH. Add it with (put the line in your shell's profile to keep it):\n  export PATH="${bin}:$PATH"`);
		const windows = pathNotice("C:\\Yard\\bin", { env: { Path: "C:\\Windows" }, platform: "win32" })!;
		expect(windows).toContain('$env:Path += ";C:\\Yard\\bin"');
		expect(windows).toContain('"User")');
	});

	test("a link to the executable in a folder that is on PATH counts: the shell finds it", () => {
		const base = mkdtempSync(join(tmpdir(), "yard-path-"));
		mkdirSync(join(base, "install"));
		mkdirSync(join(base, "local-bin"));
		writeFileSync(join(base, "install", "yard"), "#!/bin/sh\n");
		symlinkSync(join(base, "install", "yard"), join(base, "local-bin", "yard"));
		const env = { PATH: `${join(base, "local-bin")}:/usr/bin`, SHELL: "/bin/bash" };
		expect(pathNotice(join(base, "install"), { env, platform: "linux", exe: join(base, "install", "yard") })).toBeNull();
		expect(pathNotice(join(base, "install"), { env: { ...env, PATH: "/usr/bin" }, platform: "linux", exe: join(base, "install", "yard") })).toContain("is not on your PATH");
	});
});

describe("another yard earlier on PATH", () => {
	const setup = () => {
		const base = mkdtempSync(join(tmpdir(), "yard-shadow-"));
		for (const dir of ["home-bin", "usr-local-bin", "links"]) mkdirSync(join(base, dir));
		for (const dir of ["home-bin", "usr-local-bin"]) {
			writeFileSync(join(base, dir, "yard"), "#!/bin/sh\n");
			chmodSync(join(base, dir, "yard"), 0o755);
		}
		symlinkSync(join(base, "home-bin", "yard"), join(base, "links", "yard"));
		return { mine: join(base, "home-bin", "yard"), old: join(base, "usr-local-bin", "yard"), dir: (name: string) => join(base, name) };
	};

	test("an older install that comes first is named, with how to remove it", () => {
		const { mine, old, dir } = setup();
		// The incident: ~/.yard/bin is not on PATH (lost with a new shell), /usr/local/bin has a yard from a root install.
		expect(shadowingYard(mine, { env: { PATH: `${dir("usr-local-bin")}:/usr/bin` }, platform: "linux" })).toBe(old);
		expect(shadowingYard(mine, { env: { PATH: `${dir("usr-local-bin")}:${dir("home-bin")}` }, platform: "linux" })).toBe(old);
		expect(shadowWarning(old, "0.12.1")).toBe(`Another yard (0.12.1) at ${old} comes first on PATH. Remove it: rm ${old}`);
	});

	test("this executable first, also through a link, or no yard on PATH at all: nothing to say", () => {
		const { mine, dir } = setup();
		expect(shadowingYard(mine, { env: { PATH: `${dir("home-bin")}:${dir("usr-local-bin")}` }, platform: "linux" })).toBeNull();
		expect(shadowingYard(mine, { env: { PATH: `${dir("links")}:${dir("usr-local-bin")}` }, platform: "linux" })).toBeNull();
		expect(shadowingYard(mine, { env: { PATH: "/nonexistent" }, platform: "linux" })).toBeNull();
	});
});

describe("updateNotice", () => {
	const update = { current: "0.50.1", latest: "0.51.0", kind: "minor" as const, file: null };
	test("an installed build is told to run yard update", () => {
		expect(updateNotice(update)).toBe("A new version of yard is available: 0.50.1 → 0.51.0. Run: yard update");
	});
	test("a checkout is told its folder and the git commands, never yard update alone", () => {
		const notice = updateNotice(update, "/home/me/ai-workspace");
		expect(notice).toContain('cd "/home/me/ai-workspace" && git pull --ff-only && bun install');
		expect(notice).not.toContain("Run: yard update");
	});
});
