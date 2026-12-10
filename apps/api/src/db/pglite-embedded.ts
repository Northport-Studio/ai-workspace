/**
 * PGlite's WebAssembly modules and data bundle, imported as files so a compiled `yard server instance` carries them inside the
 * executable (Bun gives back a path into its embedded file system; from a checkout, the path in node_modules). PGlite
 * looks for them next to its own module otherwise, which a compiled executable does not have.
 */
// @ts-ignore Files, not modules: Bun embeds each and gives back its path. (Ignore, not expect-error: the runner declares *.wasm.)
import pgliteWasm from "../../node_modules/@electric-sql/pglite/dist/pglite.wasm" with { type: "file" };
// @ts-ignore As above.
import initdbWasm from "../../node_modules/@electric-sql/pglite/dist/initdb.wasm" with { type: "file" };
// @ts-ignore As above.
import pgliteData from "../../node_modules/@electric-sql/pglite/dist/pglite.data" with { type: "file" };

/** The options `createDb` hands to PGlite (`DbOptions.pglite`). */
export async function embeddedPgliteOptions(): Promise<Record<string, unknown>> {
	const [pglite, initdb, data] = await Promise.all([Bun.file(pgliteWasm as string).arrayBuffer(), Bun.file(initdbWasm as string).arrayBuffer(), Bun.file(pgliteData as string).arrayBuffer()]);
	return { pgliteWasmModule: await WebAssembly.compile(pglite), initdbWasmModule: await WebAssembly.compile(initdb), fsBundle: new Blob([data]) };
}
