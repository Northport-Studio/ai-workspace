/**
 * The runner's device identity, for runner device pinning: an Ed25519 key
 * made once in the data directory (0600, the runner's own file, never in a
 * workspace) and the OS machine id. The API pins a runner to the first device
 * it connects from; a connection from another device waits for an admin.
 *
 * The machine id is read with the OS's own tools (`/etc/machine-id`,
 * `ioreg` on macOS, `reg query` on Windows): system programs, not repository
 * code. Only `sha256(publicKey:machineId)` leaves the machine. Where there is
 * no machine id (some containers), the hash covers the key alone, and the key
 * is what identifies the device.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { arch, hostname, platform } from "node:os";
import { join } from "node:path";
import { deviceProofMessage, type LinkDevice } from "@yard/shared/protocol";
import type { HostExec } from "./exec.ts";
import { writeFileAtomic } from "./persist.ts";

export interface DeviceIdentity {
	info: LinkDevice;
	/** Signs the API's challenge: base64 Ed25519 over `deviceProofMessage(nonce)`. */
	sign(nonce: string): Promise<string>;
	/** Signs any other message with the device key (the direct domain's proof). */
	signMessage?(message: string): Promise<string>;
}

const ALG = { name: "Ed25519" } as const;
export const deviceKeyPath = (dataDir: string) => join(dataDir, "device.key");

/** `IOPlatformUUID` from `ioreg -rd1 -c IOPlatformExpertDevice`. */
export function parseIoreg(output: string): string | null {
	return output.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/)?.[1] ?? null;
}

/** `MachineGuid` from `reg query HKLM\SOFTWARE\Microsoft\Cryptography /v MachineGuid`. */
export function parseRegQuery(output: string): string | null {
	return output.match(/MachineGuid\s+REG_SZ\s+(\S+)/)?.[1] ?? null;
}

/** The OS's id for this machine, or null when it has none we can read. */
export async function machineId(exec: HostExec, os = platform()): Promise<string | null> {
	try {
		if (os === "linux") {
			for (const file of ["/etc/machine-id", "/var/lib/dbus/machine-id"]) {
				if (existsSync(file)) {
					const id = readFileSync(file, "utf8").trim();
					if (id) return id;
				}
			}
			return null;
		}
		if (os === "darwin") {
			const out = await exec(["ioreg", "-rd1", "-c", "IOPlatformExpertDevice"], { timeoutMs: 5_000 });
			return out.code === 0 ? parseIoreg(out.stdout) : null;
		}
		if (os === "win32") {
			const out = await exec(["reg", "query", "HKLM\\SOFTWARE\\Microsoft\\Cryptography", "/v", "MachineGuid"], { timeoutMs: 5_000 });
			return out.code === 0 ? parseRegQuery(out.stdout) : null;
		}
	} catch {
		// No id: the device key alone identifies this machine.
	}
	return null;
}

export const machineIdHash = (publicKey: string, id: string | null): string => createHash("sha256").update(`${publicKey}:${id ?? "none"}`).digest("hex");

async function loadOrCreateKey(dataDir: string): Promise<{ privateKey: CryptoKey; publicKey: string }> {
	const file = deviceKeyPath(dataDir);
	if (existsSync(file)) {
		const saved = JSON.parse(readFileSync(file, "utf8")) as { privateKey: string; publicKey: string };
		const privateKey = await crypto.subtle.importKey("pkcs8", Buffer.from(saved.privateKey, "base64"), ALG, false, ["sign"]);
		return { privateKey, publicKey: saved.publicKey };
	}
	const pair = (await crypto.subtle.generateKey(ALG, true, ["sign", "verify"])) as CryptoKeyPair;
	const publicKey = Buffer.from(await crypto.subtle.exportKey("raw", pair.publicKey)).toString("base64");
	const privateKey = Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey)).toString("base64");
	writeFileAtomic(file, `${JSON.stringify({ publicKey, privateKey, createdAt: new Date().toISOString() })}\n`, 0o600);
	return { privateKey: pair.privateKey, publicKey };
}

/** This machine's identity for the link. `override` replaces the machine id (tests). */
export async function loadDevice(dataDir: string, exec: HostExec, override?: { machineId?: string | null; hostname?: string }): Promise<DeviceIdentity> {
	const key = await loadOrCreateKey(dataDir);
	const id = override && "machineId" in override ? (override.machineId ?? null) : await machineId(exec);
	const signMessage = async (message: string): Promise<string> => Buffer.from(await crypto.subtle.sign(ALG, key.privateKey, new TextEncoder().encode(message))).toString("base64");
	return {
		info: { publicKey: key.publicKey, machineIdHash: machineIdHash(key.publicKey, id), hostname: (override?.hostname ?? hostname()).slice(0, 255), os: platform(), arch: arch() },
		sign: (nonce) => signMessage(deviceProofMessage(nonce)),
		signMessage,
	};
}
