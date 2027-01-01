import { readFile } from "node:fs/promises";
import { hostExec, type HostExec } from "../exec.ts";

/** Local routing metadata only. An unknown gateway never proves two machines share a LAN. */
export async function gatewayMac(os = process.platform, exec: HostExec = hostExec): Promise<string | null> {
	try {
		let output: string;
		if (os === "linux") {
			const routes = (await readFile("/proc/net/route", "utf8")).trim().split("\n").slice(1).map((line) => line.trim().split(/\s+/));
			const route = routes.filter((r) => r[1] === "00000000" && (Number.parseInt(r[3]!, 16) & 2) !== 0).sort((a, b) => Number(a[6]) - Number(b[6]))[0];
			if (!route) return null;
			const address = route[2]!.match(/../g)!.reverse().map((h) => Number.parseInt(h, 16)).join(".");
			const neighbour = (await readFile("/proc/net/arp", "utf8")).split("\n").map((line) => line.trim().split(/\s+/)).find((r) => r[0] === address && r[5] === route[0] && (Number.parseInt(r[2]!, 16) & 2) !== 0);
			output = neighbour?.[3] ?? "";
		} else if (os === "darwin") {
			const route = await exec(["/sbin/route", "-n", "get", "default"], { timeoutMs: 3000 });
			const address = route.stdout.match(/gateway:\s*(\d+\.\d+\.\d+\.\d+)/)?.[1];
			if (!address) return null;
			output = (await exec(["/usr/sbin/arp", "-n", address], { timeoutMs: 3000 })).stdout;
		} else if (os === "win32") {
			output = (await exec(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", "$r = Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Sort-Object RouteMetric | Select-Object -First 1; if ($r) { (Get-NetNeighbor -InterfaceIndex $r.InterfaceIndex -IPAddress $r.NextHop -ErrorAction SilentlyContinue).LinkLayerAddress }"], { timeoutMs: 5000 })).stdout;
		} else return null;
		const mac = output.match(/\b[\da-f]{1,2}(?:[:-][\da-f]{1,2}){5}\b/i)?.[0].toLowerCase().split(/[:-]/).map((part) => part.padStart(2, "0")).join(":");
		return mac && mac !== "00:00:00:00:00:00" && mac !== "ff:ff:ff:ff:ff:ff" ? mac : null;
	} catch {
		return null;
	}
}
