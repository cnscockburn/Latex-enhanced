# Privacy and safety

Your papers stay on your computer. Spelling, editing flags and exports are all worked out there.

## What the app sends

| When | What is sent | To |
| --- | --- | --- |
| You look up or check a reference | The DOI or arXiv number, the title, first author and year of that work, or the words you typed | Crossref or DataCite |
| You send or get changes | The paper's versions, through git | The paper's own repository |
| You have sent or got changes for a paper before | A check for other people's changes, every ten minutes while it is open and when you return to the window | The paper's own repository |
| You ask to install a missing package | The package's name | MiKTeX's download servers |

## Papers from other people

Some papers can run programs on your computer: through git settings they arrive with, LuaLaTeX, or biber. The app asks before the first time, and remembers your answer for that folder. Only trust a folder if you made the paper or know who did.

Look through the PDF of a stranger's paper before you send it on. LaTeX can read files on your computer and print them.

## Where your work is kept

- Your files change only when you save.
- Unsaved work is copied every few seconds to the app's own folder on your computer, unencrypted, until you save or discard it.
- LaTeX's working files are kept out of the paper's folder.
- When you save for Word, the app keeps a copy of the paragraphs it sent, so that changes can be brought back.
