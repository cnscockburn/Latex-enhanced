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
- Type as normal. Click an equation, citation, table or graph to edit its LaTeX beside the text, and press Esc to go back. Clicking a citation also shows its `.bib` entry.
- The outline follows what you are reading; click a section to go there. In a narrow window it is the section name in the top line.
- Click the file name for the paper's files and recent papers. Ctrl+K finds every command and section.
- Ctrl+O opens a single file, Ctrl+B is bold, Ctrl+I is italic.

## Not there yet

PDF output, find in document, and a Windows installer. LaTeX the editor does not know is shown as code.
