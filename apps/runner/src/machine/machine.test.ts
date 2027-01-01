import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { photoSource } from "../photos/index.ts";
import { revealArgv, revealFile } from "./reveal.ts";
import { broadcastOf, magicPacket, wakeInfo } from "./wake.ts";

describe("wake", () => {
	test("the magic packet is six 0xFF bytes and the MAC sixteen times", () => {
		const p = magicPacket("aa:bb:cc:dd:ee:0f");
		expect(p.length).toBe(102);
		expect([...p.subarray(0, 6)]).toEqual([255, 255, 255, 255, 255, 255]);
		for (let i = 0; i < 16; i++) expect([...p.subarray(6 + i * 6, 12 + i * 6)]).toEqual([0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0x0f]);
		expect(() => magicPacket("aa:bb")).toThrow();
	});

	test("the broadcast address comes from the netmask", () => {
		expect(broadcastOf("192.168.1.20", "255.255.255.0")).toBe("192.168.1.255");
		expect(broadcastOf("10.0.5.9", "255.255.0.0")).toBe("10.0.255.255");
	});

	test("the wake address skips loopback, bridges, VPNs and cards with no MAC", () => {
		const iface = (address: string, mac: string, internal = false) => ({ address, netmask: "255.255.255.0", family: "IPv4" as const, mac, internal, cidr: null });
		expect(
			wakeInfo({
				lo: [iface("127.0.0.1", "00:00:00:00:00:00", true)],
				docker0: [iface("172.17.0.1", "02:42:ac:11:00:02")],
				utun3: [iface("10.8.0.2", "00:00:00:00:00:00")],
				en0: [iface("192.168.1.20", "AA:BB:CC:DD:EE:FF")],
			}),
		).toEqual({ mac: "aa:bb:cc:dd:ee:ff", broadcast: "192.168.1.255" });
		expect(wakeInfo({ lo: [iface("127.0.0.1", "00:00:00:00:00:00", true)] })).toBeNull();
	});
});

describe("reveal", () => {
	test("each OS gets its own file manager, as argv", () => {
		expect(revealArgv("/h/a b.jpg", "darwin")).toEqual(["open", "-R", "/h/a b.jpg"]);
		expect(revealArgv("C:\\h\\a.jpg", "win32")).toEqual(["explorer.exe", "/select,C:\\h\\a.jpg"]);
		expect(revealArgv("/h/photos/a.jpg", "linux")).toEqual(["xdg-open", "/h/photos"]);
	});

	test("only a desktop runner reveals, and only inside the project", async () => {
		const home = mkdtempSync(join(tmpdir(), "reveal-"));
		mkdirSync(join(home, "photos"));
		writeFileSync(join(home, "photos/a.jpg"), "x");
		symlinkSync("/", join(home, "evil"));
		const ran: string[][] = [];
		const exec = async (argv: string[]) => (ran.push(argv), { code: 0 });
		await expect(revealFile(home, "photos/a.jpg", { desktop: false, exec })).rejects.toThrow(/desktop app/);
		await expect(revealFile(home, "../etc/passwd", { desktop: true, exec })).rejects.toThrow();
		await expect(revealFile(home, "evil/etc/passwd", { desktop: true, exec })).rejects.toThrow();
		expect(ran).toEqual([]);
		expect(await revealFile(home, "photos/a.jpg", { desktop: true, exec, platform: "darwin" })).toEqual({ shown: true });
		expect(ran[0]?.slice(0, 2)).toEqual(["open", "-R"]);
	});
});

test("a photo's source is the first machine in its sync history, else this one", () => {
	expect(photoSource({ m1: 3, m2: 1 }, "self")).toBe("m1");
	expect(photoSource(undefined, "self")).toBe("self");
	expect(photoSource({}, null)).toBeNull();
});
