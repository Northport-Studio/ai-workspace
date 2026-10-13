import { describe, expect, test } from "bun:test";
import { detectCapabilities } from "./capabilities.ts";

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

	test("reports the compose file version it was deployed from, null when there is none", async () => {
		expect((await detectCapabilities({ ...config, composeFile: 2 }, machine({}))).composeFile).toBe(2);
		expect((await detectCapabilities(config, machine({}))).composeFile).toBeNull();
	});
});
