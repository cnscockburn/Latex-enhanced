# Latex-enhanced

A LaTeX editor that shows your paper typeset while you write it. Your `.tex` file stays a normal LaTeX file: the editor only changes the text you edit.

The [docs](https://cnscockburn.github.io/Latex-enhanced/) explain how to use it. `npm run docs` makes them into a website in `site/`.

Status: early prototype. It opens with a sample paper to try.

## Install it

For Windows 10 and 11. Download the `-setup.exe` from the latest [release](https://github.com/cnscockburn/Latex-enhanced/releases) and run it. It installs for you alone, with no administrator password. To update, install the newer one over it: your papers and settings stay.

- It isn't signed, so Windows may warn the first time: choose "More info", then "Run anyway".
- PDFs need LaTeX: [MiKTeX](https://miktex.org/download) or [TeX Live](https://tug.org/texlive/windows.html). Changes needs [Git](https://git-scm.com).

## Run it from the code

Needs [Node.js](https://nodejs.org).

```
npm install
npm run dev
```

Then open the address it prints, usually http://localhost:5173.

### The Windows app

Also needs [Rust](https://rustup.rs) and the Visual Studio C++ build tools.

- `npm run app` runs it while you work on it.
- `npm run app:build` makes the installer, in `src-tauri/target/release/bundle/nsis/`.

Start a new paper from ten templates: essays, two-column papers, IEEE, Elsevier and APA articles, reports, theses, lecture notes and letters. Press Ctrl+K, type "new", and choose from pictures of the finished pages. The first time, you choose a folder for your papers; each new paper then gets its own folder inside it.

The app reopens your last paper, saves straight to disk, creates new papers, makes PDFs and works with git. PDFs need LaTeX on your computer: [MiKTeX](https://miktex.org/download) or [TeX Live](https://tug.org/texlive/).

## Use it

- Open a paper with Ctrl+Shift+O and choose its folder. Files added with `\input` or `\include`, the `.bib` files and the figures open with it, and the paper reads as one document. Use Chrome or Edge to save back to the same files.
- The top line has everything you need most: Save, the word count, Plan, Tasks, Changes, Export and the PDF preview. "Save" turns blue when there is something to save.
- Select some words with the mouse for a small bar: bold, italic, add a task, or suggest an edit.
- The switch in the top line goes between Edit, Review and View (Ctrl+Shift+E). In Review, typing over the paper suggests an edit and leaves the text as it is, and selecting words offers a task or a note about them. You can sign what you add. In View the paper can only be read, with tasks and suggestions hidden.
- Ctrl+S saves only the files you changed. If one was changed elsewhere in the meantime, you are asked first.
- "Save as" (Ctrl+Shift+S), under the file name, puts the whole paper in a new folder and carries on there. "Save a copy" does the same and stays with the paper you have open. If a paper's folder has been moved or deleted, the message offers "Save as".
- If the app or the computer stops before you save, opening the paper again shows the unsaved changes and offers to recover them. The copy is made every few seconds in the app’s own folder; your files change only when you save.
- Ctrl+F finds words anywhere in the paper, in every file, as they are displayed: a phrase is found even with a command in the middle of it, and `50%` finds `50\%`. Results are grouped by section. Type a replacement to see each change before you make it, and untick any you don’t want; references start unticked, so other people’s titles stay as published. One undo reverses them all. "Search the code" searches the LaTeX instead. F3 goes to the next one.
- Words that look wrong have a dotted line under them. Right-click one, or press F7 to go through them. It works out British or American from the paper (its `babel` setting, or how it already spells), or choose in "Settings". Authors and titles in your `.bib` files count as right, and each paper has its own dictionary of added words. Everything is checked on your computer.
- Autocorrect puts common slips right as you type ("teh", "recieve"), and marks the word for a moment. It changes a word only when there is one thing it can be, and leaves names, capitals and words the paper already uses. Backspace straight afterwards brings back what you typed, and that word is then left alone. "Settings" turns it off.
- Ctrl+Enter (in the Windows app) shows the PDF preview beside your text, and updates it each time you save. Click a line in the preview to go to it in the text; the preview follows as you move through the text. "Full size" fills the window. LaTeX's working files are kept out of your paper's folder.
- LaTeX's errors and warnings are listed under "problems" in plain words. Each missing label or reference is listed once, with every place that uses it. Click a place to go to it. The list opens by itself only for new mistakes. If a package is missing, you can install it from there with MiKTeX; nothing is downloaded until you click.
- "Export" checks the paper and saves it. The checks cover tasks, edits, flags, comments that would print, the PDF, references, DOIs, spelling, unused pictures, your word limit, and names that would show in a blind review. "Save the PDF" asks where to put it. "Save the files" packs what a journal or arXiv asks for into one `.zip`: the LaTeX files, the pictures and styles they use, and the finished reference list, without your tasks and notes. Click a check to see it in the paper; the bar at the bottom steps through the others of its kind and goes back to Export where you left it.
- "Word", in Export, saves a `.docx` with real headings, equations that can be edited, and numbers and cross-references that Word keeps in step. Your suggested edits can go as tracked changes and your tasks as comments. To use your own styles, choose a Word file that has them.
- When the Word file comes back, drop it on the window, or choose "Open the marked-up file" in Export. Each change is shown in the paper, to accept or reject, and each comment can be kept as a task. Changes made without tracking are found too, on the computer that sent the file.
- "Markdown", in Export, saves the paper as Markdown with its pictures and references beside it.
- To start a paper from notes, open or drop a `.md` file. You see how it will read, choose a format, and see anything that is missing or can't be carried over before the paper is made.
- The top line counts the words in this section and in the whole paper. Click it for the parts, and to choose whether the abstract and the references count towards the total.
- Type `/` at the start of a line or after a space to add something: a section, list, equation, table, picture, graph, citation, cross-reference, footnote, link, theorem and more. Keep typing to narrow the list, then press Enter. `/table 4x3`, `/cite bainbridge` and `/ref fig 3` skip the steps in between.
- Each kind of element has its own input beside the text: a grid for tables, points (typed or pasted) or a formula for graphs, with exact limits, number spacing and logarithmic scales for each axis, a symbol palette for equations, thumbnails for pictures. A citation has its page, the words before it and how it reads in the sentence. Click an element already in the paper to get the same input, and press Esc to go back. "Show as code" gives you the LaTeX.
- If something you add needs a package, a theorem definition or a label, that is added too, and new packages and definitions are named in the top line. Undo removes all of it.
- Type as you would anywhere. `%`, `&`, `#` and `_` come out as themselves, and quotes, `...`, `->` and `>=` become the proper marks. Text you paste or dictate is treated the same way, unless it is already LaTeX.
- `# `, `## ` and `### ` make headings, `- ` and `1. ` lists, `> ` a quotation, `**bold**`, `*emphasis*` and `` `code` `` bold, emphasis and code. Tab on an empty point starts a list inside the list. Press Backspace straight after any of these to return to what you typed.
- `$` opens the maths box, and a second `$` closes it and returns to the sentence. `x_` and `10^` open it too. If you meant a dollar sign, press Backspace.
- `@` searches references, figures, tables, sections and equations in one list. Esc leaves a plain `@`.
- `/task` adds something to do, `%%` writes a note to yourself, and `/aim` says what a section is for; the aim also shows in the outline. All of them are LaTeX comments, so they are never printed.
- A flag in the margin marks a paragraph with tasks or suggested edits. Rest the pointer on it to read them, or click it to open them.
- "Tasks" (Ctrl+Shift+L) lists everything left to do, by section or by kind: find a source, check a fact, write more, reword, ask someone. Select some words first and the task is about them (Ctrl+Alt+M). Tick a task when it is done, reply to it, or click it to go to the words.
- "Suggest an edit" (Ctrl+Alt+E) keeps a new wording beside the old one until you accept or reject it. Only the words that differ are changed.
- "Editing flags" looks for gaps left to fill in, repeated words, unfinished sentences, dangling openings, claims with no reference, inconsistent spelling, undefined abbreviations, long sentences and longer wording than needed. A sentence counts as long when it is much longer than the others in the same paper. "What the app looks for" explains each one, and turns off any you don't want in this paper. It runs on your computer and writes nothing in the paper. Fix a flag, dismiss it, or add it to your tasks.
- Under "Style", the flags are about sentences that are correct but hard to read: long or dense ones, nouns in place of verbs, three passive sentences in a row, repeated caution, sentences that begin alike, "There are" openings and long paragraphs. Export lists these, but never as something to fix. "About 21 words in a sentence", at the top, opens a bar for every sentence by section; click one to go to it.
- Comments made with `\todo`, the `changes` package or an author's own command such as `\jane{…}` appear in Tasks too, marked as printing. You can turn one into a task that doesn't print.
- Rest the pointer on a citation, cross-reference or footnote to see what it refers to.
- The line you are writing stays at a steady height once it is past the middle of the window. "Settings", under the file name, has settings for that, for the theme, text size and contrast, for fading everything but the current paragraph or section, and for the word count.
- Drop or paste a picture and write its caption. The file is named from the caption unless you type a name, and the file goes in the paper's folder, beside the others. Several at once make one figure, side by side. A file is never replaced.
- "Plan" lists the sections of the paper. Click one to open it in its place: it shows what each paragraph says, with the pictures, graphs, diagrams, tables, equations and quotations that go with it, and the other sections shrink to one line each. A switch gives more room to the text or to the artifacts. Type a point, press Enter for the next, and drag the dots to move paragraphs, onto another section if you like. A hollow dot is a paragraph still to be written: click it, then "Write it". "Add", beside a point, plans a figure, table or anything else for it, and "Make" puts it in the paper with those words as its caption, without leaving Plan. For a picture or diagram, click one the paper already has, or add a new one. "Add" also has "Cross-reference", which writes "(see Figure 2)" at the end of the paragraph for anything you choose in the paper.
- "Diagrams", under the file name, keeps every TikZ diagram in one file, `diagrams.tex`. The paper uses them by name, with `\diagram{name}`, so the same one can appear in several places. Write one beside its drawing, start from an example, rename it, copy it, or move a drawing that is already in the text into the file. The app draws them with your LaTeX. The file is ordinary LaTeX and works in any editor.
- "Pictures", under the file name, shows every picture in the folder: missing, in the paper, or not used. Rename one and every mention changes with it; the old file is removed when you save, unless another `.tex` file still uses it. You can also swap one for another. If a script makes a figure again, the new one appears within a few seconds.
- "Add reference", above the reference list, takes DOIs, links, arXiv numbers, BibTeX or a title, several at a time, and shows each one before it goes in. References you already have are marked. Paste any of these but a title into a sentence to add and cite it in one go, or press Esc to leave what you pasted. Only the number or title is sent, to Crossref or DataCite, and only when you press Enter.
- Click a citation, or an entry in the reference list, to edit the reference as ordinary fields. Only the words you change are changed in the `.bib` file. "Show as code" gives you the entry itself. "Add or remove references" changes what is cited.
- "Check with Crossref" compares a reference with Crossref's record for its DOI, or looks for a missing DOI. "Check DOIs with Crossref" above the reference list does them all. When adding a citation you can also look up a new work there, and it is added to your `.bib` file. Nothing is sent until you click, and then only the DOI, the title, first author and year of the cited work, or the words you typed to look up.
- The outline follows what you are reading; click a section to go there. In a narrow window it is the section name in the top line.
- Click the file name for everything about the paper: its PDF preview, plan, pictures and changes, and your other papers.
- The lines in Plan join a section or paragraph to what it refers to (the tick boxes at the top choose which kinds to show), and the side panel lists the same links for whatever you click. Click a line or a link to go to its other end inside Plan; "Back to" and the section's name (or Alt+Left) returns. Only "Open in paper" leaves Plan, and "Back to Plan" brings you back to the same place. With no section open, the panel lists what to check: references to labels that don't exist, figures and tables that are never mentioned or mentioned out of order, and citations missing from the reference list.
- Manage the sections in Plan. "Edit", beside a section, renames it, writes its aim, adds a section inside it, moves it or gives it its own file. "Add a section", or the + between two sections, adds one. Drag a section by the dots beside it (or Alt with an arrow key) to move it, drag in an unused file from the bar at the bottom, or drop a `.tex` file from your desktop. A section of the main file can be given its own file, and a file can be taken out of the paper without deleting it. New files are written when you save. Ctrl+Z undoes each step.
- `/ref` and clicking a cross-reference open a small map of the paper with a line from the cursor to the item you have selected.
- Tables: pick a size or paste a table from a spreadsheet, Word, a web page, Markdown, CSV or LaTeX, into the picker, a cell or straight into the text (Ctrl+Shift+V pastes only the words). Drag the handles to move rows and columns, click an edge to add one, and drag over cells to copy or clear them together.
- "Changes" (Ctrl+Shift+G, in the Windows app) shows what you have changed since the last version you saved, as edited prose. "Save version" keeps the paper as it is now, with a note of what changed. A note is suggested from the sections you changed; keep it or write your own. The paper's own files are ticked, and other files in the folder are left for you to choose. Click a change to see it in the paper, then step through the rest from the bar at the bottom, or go back to Changes.
- Click an earlier version to see what it changed, or restore it as an edit you can undo. "Name this version" makes a milestone, such as "Submitted to journal", and "Compared with" shows everything that changed between any two versions. Versions are ordinary git commits and milestones are git tags, so other git tools see them too.
- "Passage history" (Ctrl+Shift+H, in the Windows app) shows every earlier wording of the current paragraph, or of the paragraphs you selected, even if they moved between files. You can restore any of them.
- "Send changes" and "Get changes" share the paper (git's push and pull), using the git already on your computer and its sign-in. If you and someone else changed the same words, both versions are shown side by side as prose: keep yours, take theirs, use both changes together where they fit, or write your own. Nothing changes until you merge. Once you have sent or got changes from the app, it looks every ten minutes for other people's and shows the number beside the file name. It never gets them by itself, never overwrites what others sent and never discards changes.
- Ctrl+K opens a short list of likely commands. Type to find any command, section, file or setting.
- Ctrl+O opens a single file, Ctrl+B is bold, Ctrl+I is italic.

## Tasks and suggested edits in the file

Tasks and edits are ordinary comments directly under the paragraph they are about, so they travel with the paper and any editor, script or assistant can add them:

```latex
The period is nearly constant, in order to keep time.
% TODO(Ana) [source]: Who first measured this?
%   | nearly constant
%   >(Ben) Try Huygens, 1673.
% EDIT: Shorter
%   - in order to
%   + to
% POINT: The period hardly changes for small swings
```

- The name in round brackets is optional. The kind in square brackets is `source`, `check`, `expand`, `reword`, `ask` or a word of your own. `[x]` marks a task as done.
- `|` quotes the words the task is about, and `>` is a reply.
- In an edit, `-` is the wording now and `+` the wording suggested. Leave out what follows `+` to suggest deleting the words. If the words have changed since, the edit can't be accepted by mistake.
- `POINT` says what the paragraph above it is for, and appears in Plan. With an empty line above it, the paragraph is still to be written. A line such as `% POINT [table]: Periods by angle` below it plans something to go with it: `figure`, `graph`, `diagram`, `table`, `equation`, `quotation` or `code`.
- `FIXME` and `XXX` are read as tasks.

## Papers from other people

Some papers can run programs on your computer: through git settings they arrive with, LuaLaTeX, or biber. The app asks before the first time, and remembers your answer for that folder. [SECURITY.md](SECURITY.md) has the details.

## Release a new version

1. On an up-to-date `main`, run `npm version minor` (or `patch`). It changes the version, commits, and tags it.
2. Run `git push --follow-tags`. GitHub builds the installer, installs it, tries it, and drafts a release.
3. Read the draft under Releases, and publish it.

## Not there yet

- A marked-up PDF of the changes between two versions.
- A visual form of LaTeX the editor does not know. It is shown as code.
