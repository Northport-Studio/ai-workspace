import { describe, expect, test } from "bun:test";
import { detectCapabilities, detectHostGpu, detectKvm, windowsSession } from "./capabilities.ts";
import { declaredCapabilities } from "./declared.ts";

/** A machine whose commands answer as given; anything else is not there. */
const machine = (answers: Record<string, string>) => async (argv: string[]) => {
	const key = argv.slice(0, 2).join(" ");
	return key in answers ? { code: 0, stdout: answers[key]! } : { code: 127, stdout: "" };
};

describe("runner capabilities", () => {
	const config = { driver: "docker" as const, posixMode: "numeric" as const };

	test("sandboxedDocker only when Docker lists the sysbox-runc runtime", async () => {
		const sysbox = await detectCapabilities(config, machine({ "docker version": "27.1.1", "docker info": '{"runc":{},"sysbox-runc":{"path":"/usr/bin/sysbox-runc"}}' }));
		expect(sysbox.sandboxedDocker).toBe(true);
		expect(sysbox.docker).toBe("27.1.1");
		const plain = await detectCapabilities(config, machine({ "docker version": "27.1.1", "docker info": '{"runc":{},"nvidia":{}}' }));
		expect(plain.sandboxedDocker).toBe(false);
		// No Docker at all, or direct mode: never.
		expect((await detectCapabilities(config, machine({}))).sandboxedDocker).toBe(false);
		expect((await detectCapabilities({ driver: "process", posixMode: "host" }, machine({ "docker version": "27.1.1", "docker info": '{"sysbox-runc":{}}' }))).sandboxedDocker).toBe(false);
	});

	test("the GPU still needs both nvidia-smi and Docker's nvidia runtime", async () => {
		const gpu = await detectCapabilities(config, machine({ "docker version": "27.1.1", "docker info": '{"runc":{},"nvidia":{}}', "nvidia-smi --query-gpu=name": "NVIDIA RTX 4090" }));
		expect(gpu.gpu).toEqual(["NVIDIA RTX 4090"]);
		expect(gpu.sandboxedDocker).toBe(false);
		const noRuntime = await detectCapabilities(config, machine({ "docker version": "27.1.1", "docker info": '{"runc":{}}', "nvidia-smi --query-gpu=name": "NVIDIA RTX 4090" }));
		expect(noRuntime.gpu).toEqual([]);
	});

	test("KVM is asked through Docker with the box image, and is null when Docker cannot hand it over", async () => {
		const seen: string[][] = [];
		const run = async (argv: string[]) => {
			seen.push(argv);
			if (argv[1] === "version") return { code: 0, stdout: "27.1.1" };
			if (argv[1] === "info") return { code: 0, stdout: '{"runc":{}}' };
			if (argv[1] === "run") return { code: 0, stdout: "993" };
			return { code: 127, stdout: "" };
		};
		const kvm = await detectCapabilities({ ...config, boxImage: "yard-box:latest" }, run);
		expect(kvm.kvm).toEqual({ gid: 993 });
		const probe = seen.find((a) => a[1] === "run")!;
		expect(probe.join(" ")).toContain("--device /dev/kvm");
		expect(probe.join(" ")).toContain("--cap-drop ALL");
		expect(probe).toContain("yard-box:latest");
		// No device (`docker run` fails), garbage output, no image known, or no Docker: none.
		expect((await detectCapabilities({ ...config, boxImage: "yard-box:latest" }, machine({ "docker version": "27.1.1", "docker info": "{}" }))).kvm).toBeNull();
		expect((await detectCapabilities({ ...config, boxImage: "yard-box:latest" }, machine({ "docker version": "27.1.1", "docker info": "{}", "docker run": "stat: cannot statx" }))).kvm).toBeNull();
		expect((await detectCapabilities(config, run)).kvm).toBeNull();
		expect((await detectCapabilities({ ...config, boxImage: "yard-box:latest" }, machine({}))).kvm).toBeNull();
		expect(await detectKvm(undefined, run)).toBeNull();
	});

	describe("direct mode on Windows", () => {
		const direct = { driver: "process" as const, posixMode: "off" as const };
		const host = (env: Record<string, string> = {}) => ({ platform: "win32" as const, env, pid: 4242 });
		const signedIn = { "tasklist /FI": '"bun.exe","4242","Console","1","180,000 K"' };

		test("the GPU is the machine's own: nvidia-smi without Docker, else the video controllers, virtual adapters left out", async () => {
			const smi = await detectCapabilities(direct, machine({ ...signedIn, "nvidia-smi --query-gpu=name": "NVIDIA GeForce RTX 3080" }), host());
			expect(smi.gpu).toEqual(["NVIDIA GeForce RTX 3080"]);
			expect(smi.declared).toBeUndefined();
			const cim = await detectHostGpu("win32", machine({ "powershell -NoProfile": "Microsoft Basic Display Adapter\r\nNVIDIA GeForce RTX 3080\r\nParsec Virtual Display Adapter\r\nMicrosoft Remote Display Adapter" }));
			expect(cim).toEqual(["NVIDIA GeForce RTX 3080"]);
			expect(await detectHostGpu("win32", machine({ "powershell -NoProfile": "Microsoft Basic Display Adapter" }))).toEqual([]);
			expect(await detectHostGpu("darwin", machine({ "system_profiler SPDisplaysDataType": "Graphics/Displays:\n\n    Apple M2 Pro:\n\n      Chipset Model: Apple M2 Pro\n      Type: GPU" }))).toEqual(["Apple M2 Pro"]);
			expect(await detectHostGpu("linux", machine({}))).toEqual([]);
		});

		test("a desktop session is the process's session, not SESSIONNAME, which the logon task does not pass on", async () => {
			// Started by the logon task: no SESSIONNAME, session 1.
			expect((await detectCapabilities(direct, machine(signedIn), host())).display).toBe(true);
			// A service: session 0, whatever the environment says.
			expect((await detectCapabilities(direct, machine({ "tasklist /FI": '"bun.exe","4242","Services","0","90,000 K"' }), host({ SESSIONNAME: "Console" }))).display).toBe(false);
			// tasklist unreadable: SESSIONNAME decides.
			expect((await detectCapabilities(direct, machine({}), host({ SESSIONNAME: "Console" }))).display).toBe(true);
			expect((await detectCapabilities(direct, machine({}), host())).display).toBe(false);
			// Another process's row is not ours.
			expect(await windowsSession(4242, machine({ "tasklist /FI": '"bun.exe","9","Console","1","1 K"' }))).toBeNull();
			expect(await windowsSession(4242, machine({ "tasklist /FI": "INFO: No tasks are running which match the specified criteria." }))).toBeNull();
		});

		test("what the owner declared wins over detection and is named in `declared`", async () => {
			const caps = await detectCapabilities({ ...direct, declared: declaredCapabilities({}, { gpu: "NVIDIA GeForce RTX 3080", display: "on" }) }, machine({}), host());
			expect(caps).toMatchObject({ gpu: ["NVIDIA GeForce RTX 3080"], display: true, declared: ["gpu", "display"] });
			const hidden = await detectCapabilities({ ...direct, declared: declaredCapabilities({ RUNNER_GPU: "off", RUNNER_DISPLAY: "off" }, null) }, machine({ ...signedIn, "nvidia-smi --query-gpu=name": "NVIDIA GeForce RTX 3080" }), host());
			expect(hidden).toMatchObject({ gpu: [], display: false, declared: ["gpu", "display"] });
		});
	});

	test("Docker mode: a GPU named by hand does not count (boxes reach one only through the nvidia runtime); off does", async () => {
		const named = await detectCapabilities({ ...config, declared: declaredCapabilities({ RUNNER_GPU: "NVIDIA RTX 4090" }, null) }, machine({ "docker version": "27.1.1", "docker info": '{"runc":{}}' }));
		expect(named.gpu).toEqual([]);
		expect(named.declared).toBeUndefined();
		const off = await detectCapabilities({ ...config, declared: declaredCapabilities({ RUNNER_GPU: "off" }, null) }, machine({ "docker version": "27.1.1", "docker info": '{"runc":{},"nvidia":{}}', "nvidia-smi --query-gpu=name": "NVIDIA RTX 4090" }));
		expect(off).toMatchObject({ gpu: [], declared: ["gpu"] });
	});

	test("reports the compose file version it was deployed from, null when there is none", async () => {
		expect((await detectCapabilities({ ...config, composeFile: 2 }, machine({}))).composeFile).toBe(2);
		expect((await detectCapabilities(config, machine({}))).composeFile).toBeNull();
	});
});
