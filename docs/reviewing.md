# Review

## Edit, Review and View

The switch in the top line has three settings. `Ctrl+Shift+E` moves to the next one.

- **Edit** is for writing.
- **Review** leaves the text as it is. Typing over the paper suggests an edit, and selecting words offers a task or a note about them.
- **View** is for reading, with tasks and suggestions hidden.

## Tasks

Select some words and press `Ctrl+Alt+M` to add a task about them, or type `/task`. A task can be to find a source, check a fact, write more, reword or ask someone.

Tasks (`Ctrl+Shift+L`) lists everything left to do, by section or by kind. Tick a task when it is done, reply to it, or click it to go to the words. A flag in the margin marks a paragraph that has any.

![The list of tasks beside the paper, with a suggested edit to accept or reject](tasks)

## Suggested edits

Select some words and press `Ctrl+Alt+E` to write a new wording. It stays beside the old one until you accept or reject it.

## Editing flags

"Editing flags", in Tasks, looks for repeated words, unfinished sentences, claims with no reference, undefined abbreviations and similar slips. Fix a flag, dismiss it, or add it to your tasks. "What the app looks for" explains each kind, and turns off any you don't want in this paper.

Under "Style" are sentences that are correct but hard to read:

- long sentences, compared with the others in the paper, and dense ones full of abstract nouns
- nouns in place of verbs, such as "performed an analysis of"
- three or more passive sentences in a row, or six in a section on methods
- repeated caution, such as "may possibly"
- sentences that begin alike, "There are" openings, wordy phrases and long paragraphs

Where the shorter wording is certain, one click makes the change. The line at the top, such as "About 21 words in a sentence", opens a bar for every sentence, section by section. Click a bar to go to that sentence.

![Editing flags, with the length of every sentence and the flags about style](flags)

The flags are worked out on your computer and write nothing in the paper.

## Notes and aims

Type `%%` to write a note to yourself, or `/aim` to say what a section is for. An aim also shows in the outline.

Tasks, edits, notes and aims are LaTeX comments, so they never print and travel with the paper. [The file format](file-format.md) shows how they are written.

## Comments that print

Comments made with `\todo`, the `changes` package or an author's own command appear in Tasks too, marked as printing. You can turn one into a task that doesn't print.
