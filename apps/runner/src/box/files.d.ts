// Files imported with `with { type: "file" }`: Bun gives back a path to the
// file, and bundles the file into a compiled runner. The box build context
// ships this way (see context.ts).
declare module "*.sh" {
	const path: string;
	export default path;
}
declare module "*.py" {
	const path: string;
	export default path;
}
declare module "*/Dockerfile" {
	const path: string;
	export default path;
}
declare module "*/Dockerfile.docker" {
	const path: string;
	export default path;
}
declare module "*/Dockerfile.gpu" {
	const path: string;
	export default path;
}
declare module "*/free" {
	const path: string;
	export default path;
}
declare module "*.wasm" {
	const path: string;
	export default path;
}
declare module "*.scm" {
	const text: string;
	export default text;
}
declare module "*.ps1" {
	const path: string;
	export default path;
}
