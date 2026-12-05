/**
 * Grok sign-in by device code: `grok login --device-auth` prints a URL and a short code
 * (`__fixtures__/grok-device-login.txt`, the real output of grok 1.0.70 with the code masked), and writes `auth.json`
 * under `GROK_HOME` once the person approves. The same conversation as Codex's.
 */
import { startDeviceLogin } from "./codex.ts";
import type { LoginContext, LoginDriver } from "./driver.ts";

export function startGrokLogin(ctx: LoginContext): LoginDriver {
	return startDeviceLogin(ctx, { name: "grok", command: ["grok", "login", "--device-auth"], env: { GROK_HOME: ctx.credsBoxDir }, credentialFile: "auth.json" });
}
