/** Entry the browser test bundles: runs the vault test vector in a page and leaves the result on `globalThis`. */
import * as vault from "./index.ts";
import { runVaultTestVector } from "./vector.ts";

runVaultTestVector(vault).then(
	(out) => Object.assign(globalThis, { vaultVector: out }),
	(err: unknown) => Object.assign(globalThis, { vaultVector: { error: String(err) } }),
);
