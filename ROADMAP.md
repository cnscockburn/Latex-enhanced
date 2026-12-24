# Roadmap

What to build next, in order. The app is for one person writing: beautiful, elegant, intuitive, and about the words first. Papers are shared through git.

A feature earns its place if it helps someone write, or gets a paper in or out of the app. It must work without the internet, stay out of sight until it is wanted, and leave the `.tex` files as ordinary LaTeX.

Built so far: find and replace, spelling, recovery, passage history, milestones, merging, tasks, suggested edits, editing flags, Export with its checks, the Edit, Review and View modes, and Release 4 below.

Designs for everything below: https://claude.ai/artifact/4t2RijfcVyjCRPk7T5mFZr

## Release 4: In and out

Drafts often begin as notes, and supervisors often want Word.

1. **Markdown import.** Open or drop a `.md` file and see it as a paper before anything is made. Headings, lists, tables, maths, footnotes, pictures and `[@citations]` carry over. Anything that can't is listed.
2. **Word export.** Real Word headings, equations that can be edited, numbered captions and working cross-references. Tasks and suggested edits can go as Word comments and tracked changes.
3. **Markdown export.** Clean Markdown with the pictures beside it and citations as `[@key]`.
4. **Changes back from Word.** Open the file someone marked up. Their tracked changes become suggested edits and their comments become tasks, each on the words it is about.

Built. The app does the converting itself, so there is nothing else to install. Pandoc was not tried. The app keeps a copy of the paragraphs in each Word file it saves, to match them when the file comes back.

## Release 5: Shape the paper

5. **Plan.** Built. A point for each paragraph, beside the figures, tables, equations and quotations that go with it, with one switch for which side gets more room. Points are kept as comments in the paper.
   **Diagrams.** Built. Every TikZ diagram in one file, with a library to write, choose and reuse them. Making diagrams automatically is for later.
6. **Set aside.** Take a passage out of the paper and keep it to hand, in a file of its own that never prints.
7. **Drafts.** Try a restructure on the side, compare it with the paper, then keep it or delete it (git branches, without the word).

## Release 6: Sources

8. **Zotero.** Search a Zotero library on the same computer while citing. What you cite is added to the paper's `.bib` file.
9. **A source beside the text.** Read a cited PDF in the right column. Select words to quote them with the page number, or keep a note.

## Release 7: Refine

10. **Listen.** Hear the paper read aloud by the computer's own voices, with the sentence lit as it is read. Mark a sentence as a task without stopping.
11. **Notation.** Every symbol in the paper, what it stands for and where it is explained. Points out a symbol used for two things, or used before it is explained.
12. **Graphs from a data file.** Choose a `.csv` and its columns. The graph is redrawn when the file changes.

## Release 8: Submit again

13. **Another journal.** Make a copy of the paper in a different journal's format, with a list of what carries over and what needs attention. The original is left alone.
14. **Reply to reviewers.** Paste the reviews, answer each point, link it to the change that was made, and save the letter.
15. **Marked-up PDF.** The paper with its changes since a milestone shown on the page.
16. **Descriptions for pictures.** Describe each figure for people who use a screen reader, and make a tagged PDF.

Settle first: tagged PDFs need a recent LaTeX and don't yet work with every package. Export should say so for the paper at hand.

## Later

17. **Slides.** Start a talk from the paper's sections, figures and equations (Beamer).
18. **A Mac version.**

## What other editors do

| Editor | What it does well | What to do differently |
| --- | --- | --- |
| TeXstudio | Wizards, structure, checking references, macros, previews of maths | Everything is on screen at once, and the text is code. Keep the help and hide the machinery. |
| Overleaf | A visual editor, track changes, Word and Markdown through Pandoc | Needs a connection and an account. Its own advice is to use a Word round trip for plain text edits only. |
| LyX | Writing by meaning, without code | Keeps its own file format. Here the `.tex` file stays the document. |
| Texifier | The page typeset as you type | The page is the preview; the writing is still source. |
| Typst | Very quick, and modern | A different language, which most journals don't take. |
| Scrivener | Cards, snapshots, targets, research beside the draft | Best at planning long work. Plan, Set aside and Sources bring that to LaTeX. |
| Zettlr, Typora | Calm Markdown writing, Zotero (Zettlr) | Markdown runs out at the demands of a journal. Import it and carry on. |

## Not planned

- Writing help from an AI model, or anything else that sends the paper to a service.
- Live editing or sharing online. Collaboration goes through git, and through Word for people who don't use it.
- Accounts, cloud storage, or a phone version.
- Macros and scripting.
