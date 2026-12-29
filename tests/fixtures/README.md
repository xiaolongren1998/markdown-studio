# Markdown Compatibility Fixtures

These fixtures are consumed by `tests/unit/markdownAdapter.test.ts` and selected cases by `tests/integration/crepeMarkdown.test.ts`.

## Coverage map

| Fixture | Main purpose | Current automated coverage |
|---|---|---|
| `basic.md` | Headings, paragraphs, inline code, simple lists | Remark AST + real Crepe serialization |
| `headings.md` | H1-H6 | Remark AST + real Crepe serialization |
| `blockquotes.md` | Multi-paragraph and nested blockquotes | Remark AST + real Crepe serialization |
| `lists.md` | Ordered/unordered lists and task items | Remark AST + real Crepe serialization |
| `nested-lists.md` | Nested mixed lists | Remark AST + real Crepe serialization |
| `tables.md` | GFM table and alignment | Remark AST + real Crepe serialization |
| `code-blocks.md` | Inline and fenced code with language identifiers | Remark AST + real Crepe serialization |
| `links.md` | Inline links, titles, autolinks | Remark AST + real Crepe serialization |
| `images.md` | Relative image paths and titles | Remark AST |
| `frontmatter.md` | YAML Front Matter | Remark AST + Crepe source preservation + metadata card rendering |
| `frontmatter-simple.md` | Simple string/date/boolean/number Front Matter | Metadata card load/edit + untouched source preservation |
| `frontmatter-lists.md` | Flow and block string lists | Metadata card list editing + source preservation |
| `frontmatter-multiline.md` | Block scalar multiline strings | Read-only complex YAML notice + validated raw editing |
| `frontmatter-comments.md` | Comments, nested maps and anchors | Read-only complex YAML protection + raw editing cancellation |
| `frontmatter-invalid.md` | Invalid YAML Front Matter | Parse-error notice + no document rewrite |
| `html.md` | Raw HTML block and inline HTML | Remark AST + Crepe source preservation (not structured HTML editing) |
| `math.md` | Inline and block math | Remark AST + real Crepe serialization and transaction |
| `mermaid.md` | Mermaid fenced code | Remark AST + real Crepe serialization and transaction |
| `footnote-simple.md` | Single GFM footnote reference and definition | Remark AST + Crepe source preservation + footnote NodeView numbering/navigation |
| `footnote-multi.md` | Multiple footnotes, repeated reference and inline formatting | Footnote numbering by first reference, edit/delete and round-trip preview |
| `footnote-paragraphs.md` | Multi-paragraph footnote definition | Multi-block definition preservation + read-only label |
| `footnote-chinese.md` | Chinese and case-mixed footnote labels | Footnote identifier normalization + navigation |
| `footnote-missing.md` | Undefined reference and unreferenced definition | Compatibility warnings + non-crashing Crepe display |
| `complex-document.md` | Combined document with extensions and HTML | Remark AST + Crepe lifecycle smoke test + mixed-syntax preservation while editing a heading |
| `extension-highlight.md` | Optional `==highlight==` extension syntax | Default-off Remark AST (plain GFM text) + enabled parse/round-trip + real Crepe serialization + HTML export `<mark>` |
| `extension-super-sub.md` | Optional `^sup^` / `~sub~` extensions alongside `~~strike~~` | Enabled parse/serialize, sub vs delete disambiguation, real Crepe serialization, HTML export `<sup>/<sub>` |
| `extension-deflist.md` | Optional definition list (`term` / `: definition`) | Enabled parse/serialize + closing-rule warning behavior + real Crepe `dl/dt/dd` rendering and round-trip |
| `extension-boundaries.md` | Boundary cases (escapes, spaces, code/HTML/math, mixed CJK) | Extension scanner must not touch ordinary text; covered by parse, source highlight and export tests |
| `extension-malformed.md` | Unclosed / malformed extension syntax | Extension warnings only when the matching switch is enabled; no warnings with default config |
| `extension-mixed.md` | Extensions mixed with YAML Front Matter, footnotes, tables and lists | Extension pipeline chaining with existing P1 features; parse, round-trip and export consistency |
| `edge-cases/escapes.md` | Markdown escape sequences | Remark AST + real Crepe serialization |
| `edge-cases/whitespace.md` | Blank lines, trailing spaces, hard breaks | Remark AST |
| `edge-cases/crlf.md` | CRLF line endings across mixed blocks | Remark AST + exact no-edit round-trip + CRLF preserved after editing one block |
| `edge-cases/bom.md` | UTF-8 BOM at document start | Remark AST + exact no-edit round-trip + BOM preserved after editing one block |
| `fidelity-blocks.md` | Heading, paragraph, table, code, quote, raw HTML, math, mermaid and list blocks | Exact no-edit round-trip + per-block splice isolation while editing |
| `edge-cases/unicode.md` | CJK, Emoji and combining characters | Remark AST + real Crepe serialization |
| `edge-cases/unknown-syntax.md` | Unknown fenced code info string | Remark AST + real Crepe serialization |
| `edge-cases/empty-document.md` | Empty source document | Remark AST + real Crepe initialization |

## Test interpretation

- **Remark AST** means the fixture is parsed by the standalone Remark adapter. It does not prove WYSIWYG support.
- **Real Crepe serialization** means a real Crepe instance is created and `getMarkdown()` is checked. The integration suite also compares ProseMirror document JSON before and after serialize/recreate for core syntax fixtures, and dispatches real ProseMirror transactions to verify edited content.
- **Source preservation** means the original Markdown text is returned for untouched or unchanged source blocks. It does not by itself prove that the syntax is represented as a dedicated editable ProseMirror node.
- **Metadata card** coverage lives in `tests/integration/frontMatterCard.test.tsx`: it mounts real Crepe with the Front Matter remark/schema/NodeView extension, edits fields through the card DOM, and checks serialized Front Matter and body bytes. Complex YAML is verified to stay read-only with validated raw editing, and CRLF documents keep their line endings after edits.
- **Footnote** coverage lives in `tests/integration/footnoteEditor.test.tsx`: it mounts real Crepe with the footnote NodeView plugin, checks numbering by first appearance, jump/back navigation in editable and read-only instances, definition editing, one-transaction deletion, unique-id insertion from `WysiwygEditor`, mixed-syntax preservation and missing/unreferenced definitions. Compatibility warnings for missing or unreferenced definitions are tested in `tests/unit/markdownAdapter.test.ts` and `tests/unit/documentHealth.test.ts`, and HTML/PDF footnote output in `tests/unit/exporter.test.ts`.
- **Extension syntax** coverage lives in `tests/unit/markdownExtensions.test.ts` (parse/serialize/warnings with `MarkdownExtensionsConfig`), `tests/unit/markdownExtensionsExport.test.ts` (HTML fragment/standalone and styles under each switch), `tests/unit/extensionHighlight.test.ts` (CodeMirror decorations), `tests/integration/wysiwygExtensions.test.ts` and `tests/integration/wysiwygRoundTrip.test.ts` (real Crepe with `installMarkdownExtensions`), and `tests/integration/wysiwygEditorExtensions.test.ts` (switching config on a live editor preserves unsaved content). All fixtures in this directory are also parsed by `markdownAdapter.test.ts` with default settings, so extension fixtures must remain plain GFM text when the switches are off. Emoji shortcodes are not implemented in the first version and remain plain text. Note: with `subscript` off, GFM still treats `~text~` as a single-tilde strikethrough; this is stated in the editor/export behavior.
- **Source preservation** coverage lives in `tests/integration/sourcePreservation.test.ts`: every fixture in this directory is opened in a real Crepe instance (`preserveSource: true`) and must return the exact original bytes; additional inline cases cover CRLF, BOM, mixed line endings, missing trailing newline, trailing blank lines, setext headings, reference links and non-canonical list markers. The same suite locks block-level behavior: editing, deleting, inserting, duplicating or dragging (`moveTopLevelBlock`) a top-level block leaves other blocks byte-identical, and edited blocks keep list markers/delimiters. Known rewrite boundaries when a block is touched are asserted explicitly: tables re-pad column widths, reference-style links are inlined and their standalone definition removed, and duplicated setext headings serialize as ATX headings.
- **Crepe lifecycle smoke test** means serialize → destroy → recreate → serialize. It does not imply all extension syntax is supported.
- `tests/integration/editorModeSwitch.test.tsx` mounts the real SourceEditor and WysiwygEditor components, edits through the CodeMirror handle, and verifies Source → WYSIWYG → Source content handoff. It does not mount the full Tauri App shell.
- Unsupported or not-yet-verified syntax must remain explicitly marked as unverified. Do not promote it to full support based on Remark parsing alone.

When adding a fixture:
1. Keep it focused on one primary syntax behavior.
2. Add it to the coverage map.
3. Add a Remark test automatically by placing it under this directory.
4. Add a Crepe assertion only when the expected preservation behavior is intentional and understood.
5. For bug fixes, add a failing assertion before changing parser or serializer configuration.
