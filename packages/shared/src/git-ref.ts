/**
 * Whether `name` is a branch name `git check-ref-format --branch` accepts, checked before it reaches a runner (an
 * environment's branch, docs/hosting.md, Environments). Stricter than git in one way: no leading `-`, so it can never
 * be read as an option.
 */
export function isGitBranchName(name: string): boolean {
	if (name.length === 0 || name.length > 250) return false;
	if (name.startsWith("-") || name.startsWith("/") || name.endsWith("/") || name.endsWith(".") || name === "@") return false;
	if (name.includes("..") || name.includes("//") || name.includes("@{")) return false;
	// Control characters, space and the characters git refuses anywhere in a ref.
	if (/[\u0000- \u007f~^:?*[\\]/.test(name)) return false;
	return name.split("/").every((part) => part.length > 0 && !part.startsWith(".") && !part.endsWith(".lock"));
}
