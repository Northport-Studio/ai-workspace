import { describe, expect, test } from "bun:test";
import { detectCapabilities, detectKvm } from "./capabilities.ts";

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

	test("reports the compose file version it was deployed from, null when there is none", async () => {
		expect((await detectCapabilities({ ...config, composeFile: 2 }, machine({}))).composeFile).toBe(2);
		expect((await detectCapabilities(config, machine({}))).composeFile).toBeNull();
	});
});
