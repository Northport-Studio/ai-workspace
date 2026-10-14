# Grammars of the review digest

Prebuilt tree-sitter grammars, compiled to WebAssembly, that [languages.ts](../languages.ts) loads lazily, one per
language. They run inside `web-tree-sitter` (pinned in `apps/runner/package.json`), whose ABI they must match: a
grammar built for another ABI fails to load and its files are read as lines.

| File | Grammar |
| --- | --- |
| tree-sitter-typescript.wasm, tree-sitter-tsx.wasm | https://github.com/tree-sitter/tree-sitter-typescript |
| tree-sitter-javascript.wasm | https://github.com/tree-sitter/tree-sitter-javascript |
| tree-sitter-rust.wasm | https://github.com/tree-sitter/tree-sitter-rust |
| tree-sitter-go.wasm | https://github.com/tree-sitter/tree-sitter-go |
| tree-sitter-python.wasm | https://github.com/tree-sitter/tree-sitter-python |
| tree-sitter-json.wasm | https://github.com/tree-sitter/tree-sitter-json |
| tree-sitter-hcl.wasm | https://github.com/tree-sitter-grammars/tree-sitter-hcl |
| tree-sitter-yaml.wasm | https://github.com/tree-sitter-grammars/tree-sitter-yaml |
| tree-sitter-toml.wasm | https://github.com/tree-sitter-grammars/tree-sitter-toml |
| tree-sitter-sql.wasm | `@derekstride/tree-sitter-sql` 0.3.11, built with `tree-sitter build --wasm` |

To add a language: put its `.wasm` here, a symbol query under `../queries/`, and one entry in `LANGUAGES`. Record
the file's checksum below.

## Checksums (sha256)

```
9504573f352b20be7f2f1911754d710622aedc15afff16d5ed8fb5645681aee7  tree-sitter-go.wasm
86bb80cd151bd3ab1e44ed431a9c1874978db31519c62055efb50f028a1d0118  tree-sitter-hcl.wasm
5fb488d0cabb4775a594bab85682de5ad6ce83c0d6ac997a9f82dd084d571240  tree-sitter-javascript.wasm
d2119fb98d5912719b13f9458574f8608d2d29dfbe45f6be1f860ea1fe2a2405  tree-sitter-json.wasm
16108b50df4ee9a30168794252ab55e7c93bfc5765d7fa0aa3e335752c515f47  tree-sitter-python.wasm
f65f354215611fd94ad34134b3427eb3d58cbb745df7b6509ba722184db73d57  tree-sitter-rust.wasm
4a59f45cd2a79c07317927094620040e90c095ba7f602a6f30d751cf38ea2089  tree-sitter-sql.wasm
1ac6a83826c35a68857f8325e00c78f6bcbef4eb6db3931a6cf3041f76e5e09f  tree-sitter-toml.wasm
79e5da75ea62855a0cd67177685f0164eac87d5f630b3cbe1e0a099751ad30f8  tree-sitter-tsx.wasm
778025db5a8be0e70f8ccc3671e486dfeddd048c25d9e8a70c26de2e1bf6f97d  tree-sitter-typescript.wasm
e752dc21c3591df9b45692fe417d101f45d1828c28c44d79005f4066dc7e4e91  tree-sitter-yaml.wasm
```
