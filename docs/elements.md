# Tables, equations and figures

Click an equation, table, graph or picture and its input opens beside the text. Press `Esc` to go back to writing. "Show as code" gives you the LaTeX.

## Equations

Write the LaTeX and see the equation change as you type. The symbols below the box are grouped by kind; click one to add it. Tick "Numbered" to give the equation a number.

![An equation selected in the paper, with its LaTeX and a palette of symbols beside it](equation)

## Tables

Choose a size, or paste a table from a spreadsheet, Word, a web page, Markdown, CSV or LaTeX. Then edit it as a grid:

- Click an edge to add a row or column.
- Drag a handle to move one.
- Drag over cells to copy or clear them together.

![A table selected in the paper, with its cells in a grid beside it](table)

## Graphs

Type or paste the points, or write a formula. Each axis can have its own limits, number spacing and logarithmic scale. Graphs are drawn with `pgfplots`.

## Pictures

Drop or paste a picture and write its caption. The file is named from the caption and saved in the paper's folder. Several at once make one figure, side by side. The app never replaces a file you have.

"Pictures", under the file name, shows every picture in the folder, and whether it is missing, in the paper or not used. Rename one there and every mention of it changes too.

## Diagrams

"Diagrams", under the file name, keeps your TikZ diagrams in one file, `diagrams.tex`. The paper uses each by name with `\diagram{name}`, so the same one can appear in several places.

Write a diagram beside its drawing, start from an example, or move a drawing that is already in the text into the file. Drawing them needs [LaTeX](install.md#install-latex).

## Anything else

LaTeX that the app doesn't know is shown as code, and stays exactly as it was.
