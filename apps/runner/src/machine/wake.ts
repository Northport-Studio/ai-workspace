/**
 * Wake-on-LAN (since 0.74.0): this machine says where it can be woken (`capabilities.wake`: the MAC and broadcast
 * address of its main network card), and wakes a sleeping machine on its own network (`machine.wake`) with the
 * standard magic packet: six 0xFF bytes, then the target's MAC sixteen times, sent as UDP broadcast to ports 9 and 7.
 */
import { createSocket } from "node:dgram";
import type { NetworkInterfaceInfo } from "node:os";
import type { WakeInfo } from "@yard/shared/protocol";

/** The 102-byte magic packet for a MAC such as `aa:bb:cc:dd:ee:ff`. */
export function magicPacket(mac: string): Buffer {
	const bytes = mac.split(/[:-]/).map((h) => Number.parseInt(h, 16));
	if (bytes.length !== 6 || bytes.some((b) => !Number.isInteger(b) || b < 0 || b > 255)) throw new Error(`not a MAC address: ${mac}`);
	const packet = Buffer.alloc(6 + 16 * 6, 0xff);
	for (let i = 0; i < 16; i++) Buffer.from(bytes).copy(packet, 6 + i * 6);
	return packet;
}

/** The broadcast address of an IPv4 address and netmask: `192.168.1.20/255.255.255.0` → `192.168.1.255`. */
export function broadcastOf(address: string, netmask: string): string {
	const a = address.split(".").map(Number);
	const m = netmask.split(".").map(Number);
	return a.map((x, i) => (x | (~(m[i] ?? 0) & 255)) & 255).join(".");
}

/**
 * Where this machine can be woken: its first external IPv4 card with a real MAC (not a VPN, Docker bridge or loopback).
 * Null when it has none, as on a box or a phone.
 */
export function wakeInfo(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>): WakeInfo | null {
	const skip = /^(lo|docker|br-|veth|virbr|tun|tap|utun|wg|tailscale|zt|vmnet|vboxnet|llw|awdl|bridge)/i;
	for (const [name, list] of Object.entries(interfaces)) {
		if (skip.test(name) || !list) continue;
		for (const i of list) {
			if (i.family !== "IPv4" || i.internal) continue;
			const mac = i.mac.toLowerCase();
			if (mac === "00:00:00:00:00:00" || !/^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/.test(mac)) continue;
			// A link-local address (169.254/16) means the card has no network.
			if (i.address.startsWith("169.254.")) continue;
			return { mac, broadcast: broadcastOf(i.address, i.netmask) };
		}
	}
	return null;
}

/** Sends the magic packet for `mac` to `broadcast` on ports 9 and 7; resolves with how many packets went out. */
export function sendWake(mac: string, broadcast: string): Promise<number> {
	const packet = magicPacket(mac);
	return new Promise((resolve, reject) => {
		const socket = createSocket("udp4");
		socket.once("error", (err) => {
			socket.close();
			reject(err);
		});
		socket.bind(() => {
			socket.setBroadcast(true);
			const ports = [9, 7];
			let sent = 0;
			let done = 0;
			let failed: Error | null = null;
			for (const port of ports) {
				socket.send(packet, port, broadcast, (err) => {
					if (err) failed = err;
					else sent++;
					if (++done < ports.length) return;
					socket.close();
					if (sent === 0 && failed) reject(failed);
					else resolve(sent);
				});
			}
		});
	});
}
