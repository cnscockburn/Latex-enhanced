# Solve a problem

## There is no PDF

- **LaTeX isn't installed.** [Install MiKTeX or TeX Live](install.md#install-latex), then open the paper again.
- **LaTeX found a mistake.** Choose "problems" above the preview. Each one is explained in plain words; click it to go to the place.
- **A package is missing.** With MiKTeX, you can install it from the list of problems. With TeX Live, install it with `tlmgr`.
- **LaTeX was stopped.** Something in the paper never ends. A command may use itself, or a file may include itself.

## The app asks whether to trust a folder

The paper can run programs on your computer. Read [Papers from other people](safety.md#papers-from-other-people) before you answer.

## Changes isn't in the top line

It appears only in the Windows app, once the paper is open from its folder. It also needs [Git](install.md#install-git).

## Part of the paper is shown as code

The app doesn't know that LaTeX. It still prints as usual, and you can edit it as code.

## My unsaved work is gone

Open the same paper again. If the app has a copy of the unsaved changes, it shows them and offers to recover them.

## A word is marked as wrong, but it is right

Right-click it and add it to the paper's dictionary. Each paper has its own.

## A file won't open

- **UTF-16.** LaTeX can't read this encoding. Save the file as UTF-8 in another editor first.
- **Saved in an older encoding.** The file opens and saves in Windows-1252. If you add a letter that encoding doesn't have, the app says which one when you save. Remove it, or change the file to UTF-8 in another editor.

## A comment doesn't show in the PDF

Tasks, notes and suggested edits never print. To leave a comment that does, use `\todo`.
