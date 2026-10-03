# Legal documents

The Terms of Service and the Privacy Policy, as Markdown. The web app reads
every `*.md` file here except this one at build time
(`apps/web/src/lib/marketing/legal-docs.ts`) and renders it into a static
page: `terms.md` at `/terms`, `privacy.md` at `/privacy`, and any other file
at `/legal/<slug>`.

## Front matter

| Field | Meaning |
| --- | --- |
| `title` | The page heading and the window title. |
| `slug` | The page's address; must match the file name. |
| `description` | The search-engine description. |
| `effective` | The date the version takes effect, `YYYY-MM-DD`. |
| `version` | A whole number, raised on every material change. |
| `summary` | The "In short." list at the top; each item is one line of Markdown. |

## Body

Plain Markdown (no HTML). Every `##` heading ends with an explicit anchor,
`## 7. How long we keep it {#retention}`, so links such as
`/privacy#retention` keep working when a heading is reworded.

Facts that appear in several places are placeholders, filled in from
`LEGAL` in `apps/web/src/lib/marketing/legal.ts`: `{{operator}}`,
`{{site}}`, `{{privacyEmail}}`, `{{legalEmail}}`, `{{supportEmail}}`. An
unknown placeholder fails the build.

## Changing a document

These texts are a starting point written for how Yard works. Have a lawyer
review them and fill in the operator's legal name, address and governing law
before relying on them. On a material change raise `version`, set
`effective` to the date it applies from, and tell account holders as the
documents themselves promise.
