# Install

Latex-enhanced runs on Windows 10 and 11.

> No release has been published yet. Until there is one, [run it from the code](#run-it-from-the-code).

## Install the app

1. Download the file ending in `-setup.exe` from the project's [releases](https://github.com/cnscockburn/Latex-enhanced/releases).
2. Run it. It installs for you alone and doesn't ask for an administrator password.
3. The installer isn't signed, so Windows may warn you the first time. Choose "More info", then "Run anyway".

To check the download, compare it with `SHA256SUMS.txt` from the same release.

To update, run the newer installer. Your papers and settings stay as they are.

## Install LaTeX

You can write without LaTeX, but making a PDF and drawing diagrams need it. Install one of these:

- [MiKTeX](https://miktex.org/download). If a paper needs a package you don't have, the app can install it when you ask.
- [TeX Live](https://tug.org/texlive/windows.html). It is a larger download, with most packages included.

## Install Git

[Changes](versions.md), which keeps earlier versions and shares the paper, needs [Git](https://git-scm.com). Everything else works without it.

## Run it from the code

You need [Git](https://git-scm.com), [Node.js](https://nodejs.org), [Rust](https://rustup.rs) and the Visual Studio C++ build tools.

```
git clone https://github.com/cnscockburn/Latex-enhanced
cd Latex-enhanced
npm install
npm run app
```

To make the installer yourself, run `npm run app:build`. It is saved in `src-tauri/target/release/bundle/nsis/`.
