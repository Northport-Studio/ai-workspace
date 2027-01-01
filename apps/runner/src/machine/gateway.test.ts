import { expect, test } from "bun:test";
import type { HostExec } from "../exec.ts";
import { gatewayMac } from "./gateway.ts";

test("macOS resolves the default gateway before reading its neighbour entry", async () => {
	const calls: string[][] = [];
	const exec: HostExec = async (argv) => {
		calls.push(argv);
		return { code: 0, stderr: "", stdout: argv.includes("route") || argv[0] === "/sbin/route" ? "gateway: 192.168.1.1\n" : "? (192.168.1.1) at 2:11:22:33:44:55 on en0 ifscope [ethernet]" };
	};
	expect(await gatewayMac("darwin", exec)).toBe("02:11:22:33:44:55");
	expect(calls[1]).toEqual(["/usr/sbin/arp", "-n", "192.168.1.1"]);
});

test("Windows normalizes hardware addresses, and unresolved gateways never identify a LAN", async () => {
	const result = (stdout: string): HostExec => async () => ({ code: 0, stderr: "", stdout });
	expect(await gatewayMac("win32", result("02-11-22-33-44-55\r\n"))).toBe("02:11:22:33:44:55");
	for (const missing of ["", "00-00-00-00-00-00", "FF-FF-FF-FF-FF-FF", "(incomplete)"]) expect(await gatewayMac("win32", result(missing))).toBeNull();
});
