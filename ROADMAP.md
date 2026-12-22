# Roadmap

What to build next, in order. The app is for one person at a time; papers are shared through git.

## Release 1: Safe to write in every day

- **Find and replace.** Ctrl+F searches the whole paper, in every file, with results grouped by section. It matches the words you see, with a switch for code. Replacements are previewed, and one undo takes them all back.
- **Spelling.** Quiet underlines in the text only, never in commands, citations or maths. British or American, with a word list for each paper. Names in the `.bib` file count as correct.
- **Recovery.** A copy is kept every few seconds in the app's own folder, not the paper's. After a crash, the app shows what differs and asks before restoring. Ctrl+S stays the only thing that changes the paper's files.

## Release 2: Git that feels like writing

- **History of a passage.** Select a paragraph, see how it has changed, and bring back an older wording.
- **Named milestones**, such as "Submitted to journal", and a comparison between any two, perhaps as a marked-up PDF.
- **Gentler syncing.** Say when there is something to pull, and suggest a commit message from the sections that changed.
- **Clashes.** Show both versions side by side as prose. Choose one, the other, or edit a blend.

## Release 3: Review and submit

- **Comments** in the margin, attached to a passage, with replies and "done". Stored as LaTeX comments, so they travel with the file and never print.
- **Suggested edits**, accepted or rejected one at a time.
- **Ready to submit?** One list of the problems the app already finds, plus unresolved comments, leftover notes, unused figures, missing DOIs, word limits and anonymity for blind review.

Settle first: how suggested edits are stored. LaTeX has no standard way, and the paper must still print normally while some are pending. Comments should use the same format.

## Later

- **Drafts:** try a restructure on the side, then keep it or drop it (git branches, without the word).

## Ideas, not chosen yet

- Cite from a Zotero library and keep the `.bib` file in step.
- Move a paper from one journal's template to another.
- Reply to reviewers: link each comment to the change made, then produce the response letter.
- Beamer slides, Word export, a Mac version.
- Writing help, shown as suggested edits. It would send text to an outside service, so off by default.

## Not planned

- Live editing by several people at once. It needs servers and accounts, and the app is meant to stay simple and local.
