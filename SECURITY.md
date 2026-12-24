# Security

What the app protects against, and what it doesn't. Last reviewed on 22 December 2026 by opening hostile papers and repositories made for the purpose. Every attack that worked is now a test.

## The risk

The app opens papers other people wrote, runs LaTeX and git on them, and can write to disk. So the main threat is someone who sends you a paper.

## Trust

A folder can contain code. None of it runs until you trust the folder, in a Windows dialog that the page can't answer. That includes papers you start in the app; its templates need nothing that asks. The list is in `%APPDATA%\io.github.cnscockburn.latex-enhanced\trusted.json`; delete a line to stop trusting a folder.

It asks only for:

- **Git settings that can name a program**, hooks, and repositories that lead to another computer. Ordinary settings are listed in `src-tauri/src/trust.rs`; anything not listed counts as risky.
- **LuaLaTeX**, which runs Lua from the paper.
- **biber**, which builds and runs Perl from the paper's own data in several places.

Trust covers the folder from then on, including what others later push to it.

## Found and fixed

| What | Before | Now |
| --- | --- | --- |
| A repository's `filter` setting | Ran a program when the paper's menu was opened | Waits for trust |
| A repository's `gpg.program` setting, and hooks | Ran a program when Changes was opened, or on commit | Waits for trust |
| Files disguised as a repository inside a paper | Git took settings from them | Never taken as a repository |
| Rules or data for biber in a paper | Ran code when the pages were made | Waits for trust |
| LuaLaTeX papers | Ran Lua when the pages were made | Waits for trust |
| What the page can reach | Could make or delete any kind of file in an open folder | Only the kinds a paper is made of |

Tried, and already safe: leaving the paper's folder by `..`, links, short names or streams; reaching `.git`; script in maths, text or macros; endless macros; programs planted beside the paper for LaTeX to find; LaTeX writing outside its folder; the window being sent to another site; the page reaching other sites.

## Known limits

- LaTeX can read any file you can, and print it in the PDF. Look at a stranger's PDF before you send it on.
- LaTeX can ask for a file on another computer when it makes pages, which can tell that computer who you are.
- The page can change any existing file in an open folder, whatever its kind.
- A paper built to do so (tens of thousands of unclosed brackets) can make typing slow.
- Work you haven't saved is copied, unencrypted, to `%LOCALAPPDATA%\io.github.cnscockburn.latex-enhanced\unsaved` until you save or discard it. The page can only reach the copy for a folder you have opened, and never names the file.
- Once you have pulled or pushed a paper from the app, it checks that paper's own repository for new commits every ten minutes, and when you return to the window. It goes only to an ordinary `https` or `ssh` address, never opens a sign-in window, and never does it for a paper you haven't shared from the app yourself.
- The installer isn't signed, so Windows can't tell people who made it. Compare it with `SHA256SUMS.txt` from the release.

## How it is maintained

- Every push is tested. `cargo audit` and `npm audit` also run every Monday.
- `tools/smoke.mjs` installs nothing and trusts nothing: it opens the finished app and tries the attacks above from inside the page.
- Dependabot suggests updates once a month.
