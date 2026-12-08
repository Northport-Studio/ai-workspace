/**
 * The macOS signing certificate for the Tauri build, on a Mac (it was scripts/apple-certificate.sh).
 *
 * Tauri imports APPLE_CERTIFICATE with `security import -f pkcs12`, which only says "Unable to decode the provided
 * data" when anything is off. This turns what people usually paste into the secret into one PKCS#12 that `security`
 * reads, or says what is wrong:
 *   - base64 with line breaks, spaces or quotes around it (as `base64 -i cert.p12` prints it);
 *   - a PEM bundle (certificate and private key), as text or base64;
 *   - a .p12 that OpenSSL 3 exported with AES and PBKDF2, which macOS's `security` cannot read;
 *   - a .p12 base64-encoded twice.
 * It then imports the result into a throwaway keychain and checks that it holds the signing identity.
 *
 * Reads APPLE_CERTIFICATE, APPLE_CERTIFICATE_PASSWORD, APPLE_SIGNING_IDENTITY, APPLE_ID, APPLE_PASSWORD and
 * APPLE_TEAM_ID, and answers the values the build should use. Without a certificate it can use (unset, or one of the
 * problems below) it answers none of them, so the app is built unsigned and not notarized, with a warning that says
 * what is wrong. APPLE_SIGNING_REQUIRED=1 makes such a certificate fail the build instead. No value is ever printed.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ReleaseError } from "./common.ts";

class Unusable extends Error {}

const BASE64 = /^[A-Za-z0-9+/]+=*$/;

export function appleSigningEnv(source: Record<string, string | undefined> = process.env): Record<string, string> {
	try {
		return prepare(source);
	} catch (err) {
		if (!(err instanceof Unusable)) throw err;
		if (source.APPLE_SIGNING_REQUIRED === "1") throw new ReleaseError(`macOS signing certificate: ${err.message}`);
		console.warn(`warning: macOS signing certificate: ${err.message} The app is built unsigned and not notarized.`);
		return {};
	}
}

function prepare(source: Record<string, string | undefined>): Record<string, string> {
	const raw = source.APPLE_CERTIFICATE ?? "";
	if (!raw.trim()) throw new Unusable("APPLE_CERTIFICATE is not set.");
	const password = source.APPLE_CERTIFICATE_PASSWORD ?? "";
	// Homebrew's OpenSSL 3 when there is one (GitHub's macOS images have it); macOS's own LibreSSL reads and writes
	// the legacy PKCS#12 this needs as well.
	const openssl = ["/opt/homebrew/opt/openssl@3/bin/openssl", "/usr/local/opt/openssl@3/bin/openssl"].find((p) => existsSync(p)) ?? "openssl";
	const work = mkdtempSync(join(tmpdir(), "yard-apple-"));
	const keychain = join(work, "check.keychain-db");
	// Passwords go to openssl through the environment, never on its command line.
	const sh = (cmd: string[], env: Record<string, string> = {}) => {
		const p = Bun.spawnSync(cmd, { env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
		return { ok: p.exitCode === 0, out: p.stdout.toString(), err: p.stderr.toString() };
	};
	const hasSecurity = sh(["which", "security"]).ok;
	try {
		// Text as pasted: drop surrounding quotes, then either PEM text or base64 (line breaks and spaces removed).
		const text = raw.replace(/^\s*["']/, "").replace(/["']\s*$/, "");
		let input: Buffer;
		if (text.includes("-----BEGIN")) input = Buffer.from(`${text}\n`);
		else {
			const b64 = text.replace(/\s/g, "");
			const notBase64 = "APPLE_CERTIFICATE is not base64. Set it to the output of: base64 -i DeveloperID.p12 | pbcopy";
			if (!BASE64.test(b64)) throw new Unusable(notBase64);
			input = Buffer.from(b64, "base64");
			if (!input.length) throw new Unusable(notBase64);
			// Encoded twice: what came out is base64 text again (and not a PEM bundle).
			const again = input.toString("latin1");
			if (!again.includes("-----BEGIN") && /^[A-Za-z0-9+/=\s]+$/.test(again)) {
				input = Buffer.from(again.replace(/\s/g, ""), "base64");
				if (!input.length) throw new Unusable("APPLE_CERTIFICATE decodes to text that is neither a PKCS#12 file nor a PEM bundle.");
			}
		}
		const inputPath = join(work, "input");
		writeFileSync(inputPath, input);
		const bundle = join(work, "bundle.pem");
		const pass = { APPLE_CERTIFICATE_PASSWORD: password };

		// Everything as PEM, so it can be written out again in a form `security` reads.
		if (input.toString("latin1").includes("-----BEGIN")) {
			writeFileSync(bundle, input);
			if (input.toString("latin1").includes("-----BEGIN ENCRYPTED PRIVATE KEY-----")) {
				const key = sh([openssl, "pkey", "-in", bundle, "-passin", "env:APPLE_CERTIFICATE_PASSWORD"], pass);
				if (!key.ok) throw new Unusable("The private key in the PEM bundle of APPLE_CERTIFICATE does not open with APPLE_CERTIFICATE_PASSWORD.");
				const cert = sh([openssl, "x509", "-in", bundle]);
				writeFileSync(bundle, (cert.ok ? cert.out : "") + key.out);
			}
		} else {
			const modern = sh([openssl, "pkcs12", "-in", inputPath, "-passin", "env:APPLE_CERTIFICATE_PASSWORD", "-nodes", "-out", bundle], pass);
			const legacy = modern.ok ? modern : sh([openssl, "pkcs12", "-legacy", "-in", inputPath, "-passin", "env:APPLE_CERTIFICATE_PASSWORD", "-nodes", "-out", bundle], pass);
			if (!legacy.ok) {
				if (/mac verify|invalid password|bad decrypt/i.test(modern.err + legacy.err)) throw new Unusable("APPLE_CERTIFICATE_PASSWORD does not open the PKCS#12 in APPLE_CERTIFICATE: set it to the password the .p12 was exported with.");
				throw new Unusable("APPLE_CERTIFICATE is not a PKCS#12 (.p12) file or a PEM bundle. Export the Developer ID Application certificate with its private key from Keychain Access as .p12, then set the secret to: base64 -i DeveloperID.p12 | pbcopy");
			}
		}
		const pem = readFileSync(bundle, "utf8");
		if (!pem.includes("-----BEGIN CERTIFICATE-----")) throw new Unusable("APPLE_CERTIFICATE holds no certificate.");
		if (!/-----BEGIN (RSA |EC )?PRIVATE KEY-----/.test(pem))
			throw new Unusable("APPLE_CERTIFICATE holds the certificate without its private key. In Keychain Access, expand the Developer ID Application certificate, select it together with its key, and export both as one .p12.");

		// Out again with SHA-1/3DES, the PKCS#12 `security import` reads (OpenSSL 3's default AES one it cannot), under a
		// fresh password.
		const newPassword = new Bun.CryptoHasher("sha256").update(crypto.getRandomValues(new Uint8Array(32))).digest("hex").slice(0, 48);
		const p12 = join(work, "signing.p12");
		const exported = sh([openssl, "pkcs12", "-export", "-in", bundle, "-out", p12, "-passout", "env:NEW_PASSWORD", "-certpbe", "PBE-SHA1-3DES", "-keypbe", "PBE-SHA1-3DES", "-macalg", "sha1"], { NEW_PASSWORD: newPassword });
		if (!exported.ok) throw new Unusable(`The certificate and key in APPLE_CERTIFICATE could not be written as a PKCS#12: ${exported.err.split("\n")[0]}`);

		let identity = source.APPLE_SIGNING_IDENTITY ?? "";
		if (hasSecurity) {
			sh(["security", "create-keychain", "-p", "check", keychain]);
			const imported = sh(["security", "import", p12, "-k", keychain, "-P", newPassword, "-f", "pkcs12", "-T", "/usr/bin/codesign"]);
			if (!imported.ok) throw new Unusable(`macOS cannot import the certificate in APPLE_CERTIFICATE: ${imported.err.split("\n")[0]}`);
			const found = [...sh(["security", "find-identity", "-p", "codesigning", keychain]).out.matchAll(/^\s*\d+\) [0-9A-F]{40} "(.*)"/gm)].map((m) => m[1]!);
			if (!found.length) throw new Unusable("APPLE_CERTIFICATE holds no code signing identity (a certificate with its private key, such as Developer ID Application).");
			if (!identity) {
				identity = found[0]!;
				console.log(`APPLE_SIGNING_IDENTITY is not set: signing as "${identity}", from the certificate.`);
			} else if (!found.includes(identity)) {
				throw new Unusable(`APPLE_SIGNING_IDENTITY is "${identity}", but the certificate in APPLE_CERTIFICATE signs as: ${found.join("; ")}. Set APPLE_SIGNING_IDENTITY to that name.`);
			}
		}

		const env: Record<string, string> = { APPLE_CERTIFICATE: readFileSync(p12).toString("base64"), APPLE_CERTIFICATE_PASSWORD: newPassword };
		if (identity) env.APPLE_SIGNING_IDENTITY = identity;
		for (const name of ["APPLE_ID", "APPLE_PASSWORD", "APPLE_TEAM_ID"]) if (source[name]) env[name] = source[name]!;
		console.log(`The signing certificate is ready${identity ? ` for "${identity}"` : ""}.`);
		return env;
	} finally {
		if (hasSecurity && existsSync(keychain)) sh(["security", "delete-keychain", keychain]);
		rmSync(work, { recursive: true, force: true });
	}
}
