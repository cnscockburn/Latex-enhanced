# Latex-enhanced

A LaTeX editor whose main goal is to be beautiful to read and a pleasure to write in. Early prototype.

- `main` is the default branch.
- Stack: TypeScript, Vite, CodeMirror 6, Temml (LaTeX maths to MathML), pdf.js (draws PDF figures, loaded only when needed), Vitest, and Tauri 2 for the Windows app (stable 2.x, not the 3.0 alphas). Ask before adding another framework.

## Commands

- `npm run dev`: run at http://localhost:5173
- `npm test`: unit tests
- `npm run build`: type check and build to `dist/`
- `npm run previews`: makes the template pictures again from their printed pages. Needs LaTeX with the packages they use.
- `npm run app`: the Windows app, on port 5174. `npm run app:build` makes the installer.
- `cd src-tauri; cargo test`: tests for files, git, LaTeX and trust. `cargo clippy --all-targets -- -D warnings` must pass too.
- `node tools/smoke.mjs <exe>`: opens the finished app and tries attacks from inside the page. It adds a test paper to the recent ones. It looks for the wording of some errors in `src-tauri/src`, so change both together; it only runs on `main`, or with `[installer]` in the commit message.
- The version is only in `package.json`. `npm version` tags it, and pushing the tag drafts a release (`.github/workflows/`). `[installer]` in a commit message builds and tries the installer on a branch.

## How it works

- The `.tex` text is the only document. Everything on screen is CodeMirror decorations over it; never rewrite text the user did not edit.
- `src/parse.ts` reads the LaTeX. Anything it does not know is shown as code.
- `src/project.ts` joins a paper's files into that one document and splits it back on save. Private-use characters (`\ue000` to `\ue003`) mark where each file starts and ends; the `sealed` filter in `src/editor.ts` stops edits from breaking them. `.bib` files and preamble inputs sit hidden after the end.
- `src/bib.ts` reads `.bib` entries, `src/bibtext.ts` turns a field into plain words and an edit back into the smallest change to the file, `src/refcard.ts` is the reference form. `src/images.ts` loads figures.
- `src/gather.ts` finds DOIs, arXiv numbers and BibTeX in pasted text, `src/addrefs.ts` is the box that shows each one before it is added, and `addRefs()` in `src/elements.ts` writes them, making a `.bib` file if the paper has none. An arXiv number goes in `howpublished`, because common styles never print `eprint`.
- `src/pictures.ts` finds and renames mentions of pictures and lays them side by side, `src/library.ts` is the picture library. Renaming copies the file at once; `settleNames()` in `src/main.ts` deletes the old one only after a save, only if the copy is identical and no `.tex` file asks for it. `refreshPictures()` in `src/images.ts` redraws pictures that change on disk.
- `src/crossref.ts` checks and looks up references (arXiv through DataCite). It asks one question at a time (Crossref's limit), only when the user clicks, and never sends anything about the user. Compare loosely: a false alarm is worse than a missed detail.
- `src/add.ts` is the `/` menu, the pop-up and its pickers. `things()` there is the one list of what can be added; Ctrl+K uses it too. `src/chooser.ts` is the searchable list they share.
- `src/seen.ts` gives the words a reader sees, with where each letter is written in the source. Finding and spelling both work on it, so use it for anything about words rather than searching the LaTeX.
- `src/search.ts` finds and works out replacements (pure), `src/find.ts` is its box. A replacement never touches a command that begins or ends inside the match. Words inside something drawn whole (captions, tables, the title) can't take a CodeMirror mark, so `paintIn()` highlights them on the page.
- `src/words.ts` decides whether a word is right (pure), `src/speller.ts` runs it in a worker with both dictionaries, `src/spell.ts` draws the underlines and the menu. A false alarm is worse than a missed slip: add to `KNOWN` or `FRONT` there, with a test. Added words are kept by the app, one list for each paper.
- `src/spare.ts` keeps a copy of unsaved work and offers it back. `keeper` in `src/main.ts` must be told when work is saved or thrown away, or an old copy is offered next time. `src-tauri/src/spare.rs` stores it; the page never names a file there, and a lock stops two windows sharing one copy.
- `src/correct.ts` is autocorrect, and `src/slips.ts` decides what a slip must have been (pure): a fixed list, then the dictionary, and only when there is one answer. A word the person puts back is left alone. A wrong correction is worse than a missed slip.
- `src/typing.ts` turns ordinary typing into LaTeX. `typed()` is pure: it says what one character becomes, and must return null wherever `inWords` is false (maths, code, comments, command settings). Anything that rewrites what was typed is `shape`, so Backspace can take it back. Changes that are already worked out in full carry the `exact` annotation, which `guard` leaves alone.
- Tasks, suggested edits, notes and aims are comments under their paragraph (`TODO:`, `EDIT:`, `NOTE:`, `AIM:`, with `%   |`, `-`, `+` and `>` lines beneath). README.md gives the format, which other tools may write, so don't change it lightly. `src/notes.ts` reads and changes them (pure), along with `\todo`, the `changes` package and authors' own comment commands; `notesIn()` in `src/editor.ts` is the one way to get them. Their lines are hidden, and a flag in the margin of the paragraph (`host`) stands for them; `pen` in the model is the one being typed, which stays visible. No edit may join paper text onto a comment, or turn a note into paper text, and adding one must never change what is printed.
- `src/tasks.ts` is the box with Tasks and Editing flags, and `src/selbar.ts` the bar over selected words. `src/exporter.ts` is Export: the checks, the PDF and the files for a journal. `src/flags.ts` finds the flags and `src/ready.ts` works out the checks (both pure). `longFor()` sets the length of a long sentence from the paper's own. A flag is never written in the paper unless the person adds it, and a false alarm is worse than a missed one. Dismissed flags, kinds of flag turned off, the word limit and blind review are kept by the app for each paper.
- `src/mode.ts` is Edit, Review and View. Outside Edit its filter drops anything with the user event `input`, `delete` or `move`, so a change made from a box that should still work there must use another (`arrange`). `sealed` stays first in `extensions()`. `src/review.ts` is the card under the words where a task, note or new wording is written, in Edit and Review, and turns typing in Review into a suggested edit; `src/tasks.ts` only lists them.
- `src/citeform.ts` is the input for a citation and for a reference written in the paper itself.
- `src/passage.ts` draws a changed passage as it reads, for Changes and for recovery. What it can't show as words it shows as code, cut to the lines around the change.
- `src/peek.ts` shows what a citation, cross-reference or footnote points at on hover.
- `src/forms.ts` has the input for each kind of element, `src/piece.ts` the small editor inside them, `src/symbols.ts` the maths palette. A form is a view of the element's source: it reads `host.src()` and hands back the whole source changed, and the panel applies the smallest difference. If a form cannot read a source faithfully, the panel shows code instead.
- `src/elements.ts` works out packages, labels, reference targets and new `.bib` entries. Anything an insertion needs elsewhere goes in the same transaction, so one undo removes it. `src/grid.ts` reads and edits tables, `src/tableform.ts` is the table input, `src/points.ts` a graph's points, and `src/paste.ts` reads a pasted table (spreadsheet, web, Word, Markdown, CSV, LaTeX).
- `src/survey.ts` works out the paper's parts (files, and sections of the main file), what refers to what, and what looks wrong. `src/map.ts` draws it (the Structure view), and `src/reflist.ts` is the small version for choosing what a cross-reference points at.
- `src/arrange.ts` works out the text changes for moving, adding, splitting off and taking out parts. `scene()` in `src/main.ts` applies them with `filter: false`, the only edits allowed past `sealed`. New files are written on save, with `place.add`, which never overwrites. A new paper gets its own folder inside the one kept in `home.json`, chosen in a Windows dialog.
- `src/templates/` holds the formats a new paper can start from, as ordinary LaTeX, with pictures of the printed pages in `previews/`. `src/templates.ts` lists them and fills in the title and author, and `src/starter.ts` is the gallery. Lines between `%%example` and `%%end` are kept only when example text is asked for. After changing one, run `npm run previews`. Anything it prints must be visible in the editor, so put placeholders in a title field or the text, not in the preamble.
- The app is the same page in a window. `src/native.ts` is the only file that talks to Rust: it gives a `Place` (`src/file.ts`) backed by the disk, with `git` on it. `inApp` says which one is running.
- `src-tauri/src/files.rs` reads and writes only inside folders the person chose, never in `.git`. `src-tauri/src/git.rs` runs the installed git with fixed arguments. Don't add a command that takes arguments or paths straight from the page, and nothing that can lose work: no reset, checkout or forced push. A clash is never left half-finished: `merge` puts everything back and says what clashed, and `join` finishes it in one go with what the person chose, or puts it all back.
- `src-tauri/src/tex.rs` runs the installed LaTeX with fixed options, never latexmk (its settings file can run code), and never with shell escape. Everything LaTeX makes goes in the app's cache, never the paper's folder. Packages are downloaded only when the person clicks.
- `src-tauri/src/trust.rs` decides what a folder may run. Every git command goes through `safe()`, and LuaLaTeX and biber wait for trust. Without it they answer `NEEDS_TRUST`, and the page offers the dialog. Never let the page grant trust itself. `SECURITY.md` records what was tried; add to it when that changes.
- `src/pages.ts` is the PDF preview, `src/texlog.ts` turns LaTeX's log into plain sentences, `src/synctex.ts` links the page with the text, and `src/bundle.ts` packs the files for a journal. `whereIs`, `startOf` and `carry` in `src/project.ts` turn a place in the joined text into a file and line, and back.
- `countWords` in `src/survey.ts` counts the paper by part. What the total takes in is a setting (`abstract`, `refs`).
- `src/menu.ts` has the paper's menu, the word count and Settings. Ctrl+K opens on a short list; give anything new `deep: true` unless it is a likely next step.
- `src/versions.ts` is the Changes view (and the bar that steps through the changes in the paper), `src/diff.ts` compares texts in whole words, `src/git.ts` has the types, turns git's errors into plain sentences, and suggests commit messages. `src/trace.ts` follows a passage back (Passage history) through versions and files, and `src/clash.ts` joins two people's changes by paragraph, then by word (both pure). A heading starts a new passage even with no empty line above it (`STARTS` in `src/diff.ts`).
- Milestones are git tags under `milestone/`. `refs/latex-enhanced/milestone/` records which of them others have, and only the rest can have their name taken off. `newsOf()` in `src/main.ts` looks for others' work, only once the person has pulled or pushed that paper here.
- `src/editor.ts` holds the `model` state field: the parsed document, plus the `session` shown in the right column.
- `src/panel.ts` is the right column, `src/render.ts` draws objects, `src/plot.ts` reads and edits simple pgfplots graphs, `src/file.ts` opens and saves, `src/palette.ts` is every menu.
- `here()` in `src/main.ts` is the one current section. The outline, top line and fading must all use it.
- In development, `window.view`, `window.model` and `window.openPlace` are available in the browser console.

## The words

- Everything the app says has one voice: plain British English that names the action and what it acts on ("Restore this version", "Remove from paper"). Use the ordinary word, not a figure of speech or a maxim. The app never says "I", and nothing in it waits, wants or knows.
- One name for each thing: task, suggested edit, editing flag, note, problem (not issue), PDF preview, Export, Structure, Changes, version and Save version (not commit), Send changes and Get changes (not push and pull), Passage history, milestone, document setup, dictionary, references (not works). Remove (from the paper), delete (a row or column), restore (an earlier version), recover (unsaved work), merge (two people's changes).
- An error says what happened, then what to do. Example text in templates is a short, ordinary example of that kind of document. It never gives advice about writing. No maxims anywhere: no neat contrasts, no “do X, not Y”, no sentence that could go on a poster.

## Watch out

- Text sizes, corners and shadows come from the scale at the top of `src/style.css` (`--small`, `--ui`, `--lead`, `--r1` to `--r3`, `--lift`, `--over`). The main action on a screen is one solid button (`r-go` or `tk-first`); everything else is a link.
- Anything drawn in the page with `role="button"` hides its insides from screen readers. Give it a name that says what is in it (`spoken()` in `src/render.ts`), or make it a group.
- Styles share one namespace. Search `src/style.css` for a class before using its name: `.chip`, `.p-head` and `.ghost` once clashed.
- `@codemirror/view` is pinned to 6.44.3. In 6.44.4, `DOMReader.isAtDocEnd` loops forever when a line before a block widget (an equation or table) is read back from the page. Before upgrading, check that it is fixed.
- Vite folds small files into the script as `data:` addresses, which the app's security policy refuses to fetch. Import with `?url&no-inline`, and check in the finished app.
- The app has a content security policy in `src-tauri/tauri.conf.json`. A new outside service has to be added to `connect-src`, or it fails only in the app.
- STIX Two Math needs its own `@font-face` without `unicode-range`, or root signs and tall brackets vanish.
- CodeMirror puts spacer images beside hidden commands, and lines can wrap at them. `src/style.css` takes them out of the flow with `position: absolute`. Never use `display: none` on them, or on a line's `<br>`: `coordsAtPos` then answers 0, the cursor vanishes there, and `here()` lights the wrong section.
- The `inside` filter in `src/editor.ts` keeps the cursor between `bodyFrom` and `bodyTo`. Text typed after `\end{document}` would be hidden and never printed.
