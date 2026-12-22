# Latex-enhanced

A LaTeX editor whose main goal is to be beautiful to read and a pleasure to write in. Early prototype.

- `main` is the default branch.
- Stack: TypeScript, Vite, CodeMirror 6, Temml (LaTeX maths to MathML), pdf.js (draws PDF figures, loaded only when needed), Vitest. Planned: a Windows app with Tauri. Ask before adding another framework.

## Commands

- `npm run dev`: run at http://localhost:5173
- `npm test`: unit tests
- `npm run build`: type check and build to `dist/`

## How it works

- The `.tex` text is the only document. Everything on screen is CodeMirror decorations over it; never rewrite text the user did not edit.
- `src/parse.ts` reads the LaTeX. Anything it does not know is shown as code.
- `src/project.ts` joins a paper's files into that one document and splits it back on save. Private-use characters (`\ue000` to `\ue003`) mark where each file starts and ends; the `sealed` filter in `src/editor.ts` stops edits from breaking them. `.bib` files and preamble inputs sit hidden after the end.
- `src/bib.ts` reads `.bib` entries, `src/images.ts` loads figures.
- `src/editor.ts` holds the `model` state field: the parsed document, plus the `session` shown in the right column.
- `src/panel.ts` is the right column, `src/render.ts` draws objects, `src/plot.ts` reads and edits simple pgfplots graphs, `src/file.ts` opens and saves, `src/palette.ts` is every menu.
- `here()` in `src/main.ts` is the one current section. The outline, top line and fading must all use it.
- In development, `window.view`, `window.model` and `window.openPlace` are available in the browser console.

## Watch out

- `@codemirror/view` is pinned to 6.44.3. In 6.44.4, `DOMReader.isAtDocEnd` loops forever when a line before a block widget (an equation or table) is read back from the page. Before upgrading, check that it is fixed.
- STIX Two Math needs its own `@font-face` without `unicode-range`, or root signs and tall brackets vanish.
- CodeMirror puts spacer images beside hidden commands, and lines can wrap at them. `src/style.css` takes them out of the flow.
