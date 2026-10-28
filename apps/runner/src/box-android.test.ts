import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, test } from "bun:test";

/**
 * `yard android` (`docker/box/yard.ts`): an Android emulator in a box. Nothing here downloads or boots anything:
 * `curl`, `yard-display`, the emulator and adb are fakes on `PATH` or in a fake SDK, and `/dev/kvm` is a file
 * (`YARD_KVM_DEVICE`) the test makes or leaves out.
 */
const yard = join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts");
const root = mkdtempSync(join(tmpdir(), "yard-box-android-"));
const dir = join(root, "android");
const bin = join(root, "bin");
const kvm = join(root, "kvm");
const curlCalls = join(root, "curl-calls");
const READY = "11076708 platform-tools emulator system-images;android-34;google_apis;x86_64";
const PNG = "\\211PNG\\r\\n\\032\\n";

const script = (path: string, body: string) => {
	mkdirSync(join(path, ".."), { recursive: true });
	writeFileSync(path, `#!/bin/sh\n${body}\n`);
	chmodSync(path, 0o755);
};
script(join(bin, "curl"), `echo "$@" >> ${curlCalls}; exit 1`);
script(join(bin, "yard-display"), "echo :99");

const cli = (env: Record<string, string>, ...argv: string[]) => {
	const started = Date.now();
	const r = Bun.spawnSync(["bun", yard, "android", ...argv], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, YARD_ANDROID_DIR: dir, YARD_CONTAINER: "menu", YARD_KVM_DEVICE: kvm, YARD_MEMORY_MB: "8192", YARD_ANDROID_BOOT_SECONDS: "20", ...env }, stdout: "pipe", stderr: "pipe" });
	return { code: r.exitCode, out: `${r.stdout}${r.stderr}`, ms: Date.now() - started };
};

afterAll(() => {
	cli({}, "stop");
	rmSync(root, { recursive: true, force: true });
}, 30_000);

describe("yard android", () => {
	test("start without /dev/kvm refuses at once, names the setting and a move, and starts nothing", () => {
		const r = cli({}, "start");
		expect(r.code).toBe(1);
		expect(r.out).toContain('turn on "Android emulator (KVM)" in the workspace\'s Runner settings');
		expect(r.out).toContain("move the workspace to a runner whose machine has KVM");
		expect(r.ms).toBeLessThan(5_000);
		expect(existsSync(join(dir, "boxes"))).toBe(false);
	});

	test("with too little memory it says so before starting anything", () => {
		writeFileSync(kvm, "");
		const r = cli({ YARD_MEMORY_MB: "2048" }, "start");
		expect(r.code).toBe(1);
		expect(r.out).toContain("needs at least 4096 MB");
		expect(existsSync(join(dir, "boxes"))).toBe(false);
	});

	test("start before setup says to set up first", () => {
		const r = cli({}, "start");
		expect(r.code).toBe(1);
		expect(r.out).toContain("yard android setup");
	});

	test("setup again, from any box of the workspace, downloads nothing", () => {
		mkdirSync(dir, { recursive: true });
		writeFileSync(join(dir, ".ready"), `${READY}\n`);
		const r = cli({ YARD_CONTAINER: "icons" }, "setup");
		expect(r.code, r.out).toBe(0);
		expect(r.out).toContain("nothing was downloaded");
		expect(existsSync(curlCalls)).toBe(false);
	});

	test("start boots the emulator and waits for it; shot saves its screen; stop ends it", () => {
		const sdk = join(dir, "sdk");
		script(join(sdk, "cmdline-tools", "latest", "bin", "avdmanager"), `mkdir -p "$ANDROID_AVD_HOME" && touch "$ANDROID_AVD_HOME/yard-menu.ini"`);
		// The fake emulator keeps "emulator" in its command line, as the real one does, and records how it was started.
		script(join(sdk, "emulator", "emulator"), `echo "$DISPLAY $@" > ${join(root, "emulator-args")}; sleep 600`);
		script(join(sdk, "platform-tools", "adb"), `case "$*" in *getprop*) echo 1;; *screencap*) printf '${PNG}rest';; esac`);
		const started = cli({}, "start");
		expect(started.code, started.out).toBe(0);
		expect(started.out).toContain("emulator-5554");
		const args = readFileSync(join(root, "emulator-args"), "utf8");
		expect(args).toStartWith(":99 -avd yard-menu");
		expect(args).toContain("-gpu swiftshader_indirect");
		expect(cli({}, "start").out).toContain("already running");
		const out = join(root, "shots", "home.png");
		const shot = cli({}, "shot", "-o", out);
		expect(shot.code, shot.out).toBe(0);
		expect(readFileSync(out).subarray(0, 4).toString("latin1")).toBe("\x89PNG");
		const stopped = cli({}, "stop");
		expect(stopped.code, stopped.out).toBe(0);
		expect(cli({}, "shot", "-o", out).out).toContain("not running");
	}, 60_000);
});
