# Latex-enhanced

A LaTeX editor that shows your paper typeset while you write it. Your `.tex` file stays a normal LaTeX file: the editor only changes the text you edit.

Status: early prototype. It opens with a sample paper to try.

## Run it

Needs [Node.js](https://nodejs.org).

```
npm install
npm run dev
```

Then open the address it prints, usually http://localhost:5173.

## Use it

- Open a paper with Ctrl+Shift+O and choose its folder. Files pulled in with `\input` or `\include`, the `.bib` files and the figures all come with it, and the paper reads as one document. Use Chrome or Edge to save back to the same files.
- Ctrl+S saves only the files you changed. If one was changed elsewhere in the meantime, you are asked first.
- Type `/` at the start of a line or after a space to add something: a section, list, equation, table, picture, graph, citation, cross-reference, footnote, link, theorem and more. Keep typing to narrow the list, then press Enter. `/table 4x3`, `/cite bainbridge` and `/ref fig 3` go straight there.
- Each kind of element has its own input beside the text: a grid for tables, points (typed or pasted) or a formula for graphs, a symbol palette for equations, thumbnails for pictures. Click an element already in the paper to get the same input, and press Esc to go back. "Show as code" gives you the LaTeX.
- If something you add needs a package, a theorem definition or a label, that is added too, and new packages and definitions are named in the top line. Undo takes it all back.
- Pictures dropped or pasted into the paper are copied into its folder, beside the others. A file is never replaced.
- Click a citation, or an entry in the reference list, to edit the reference as ordinary fields. Only the words you change are changed in the `.bib` file. "Show as code" gives you the entry itself. "Add or remove works" changes what is cited.
- "Check with Crossref" compares a reference with Crossref's record for its DOI, or looks for a missing DOI. "Check DOIs with Crossref" above the reference list does them all. When adding a citation you can also look up a new work there, and it is added to your `.bib` file. Nothing is sent until you ask, and then only the DOI, the title, first author and year of the cited work, or the words you typed to look up.
- The outline follows what you are reading; click a section to go there. In a narrow window it is the section name in the top line.
- Click the file name to see the paper as a map: every part to scale, with a line for each cross-reference between parts. Colour shows what kind of thing is pointed at, thickness how often. Point at a part to see what it leans on and what leans on it. With nothing selected, the side lists what to check: references to labels that don't exist, figures and tables that are never mentioned or mentioned out of order, and citations missing from the reference list.
- Arrange the paper on the map. Drag a part by its handle (or Alt with an arrow key) to move it, drag in a new section or an unused file from the bar at the bottom, or drop a `.tex` file from your desktop. A section of the main file can be given its own file, and a file can be taken out of the paper without deleting it. New files are written when you save. Ctrl+Z undoes each step.
- `/ref` and clicking a cross-reference open a small map of the paper with a line from where you are to what you're pointing at.
- Tables: pick a size or paste a table from a spreadsheet, Word, a web page, Markdown, CSV or LaTeX, into the picker, a cell or straight into the text (Ctrl+Shift+V pastes only the words). Drag the handles to move rows and columns, click an edge to add one, and drag over cells to copy or clear them together.
- Ctrl+K finds every command and section.
- Ctrl+O opens a single file, Ctrl+B is bold, Ctrl+I is italic.

## Not there yet

PDF output, find in document, and a Windows installer. LaTeX the editor does not know is shown as code.
