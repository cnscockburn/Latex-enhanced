#!/usr/bin/env bash
# Makes the pictures of the templates from their real printed pages. Needs LaTeX with the packages they use, and pdftoppm.
# Run it from the project's folder after changing anything in src/templates: npm run previews
set -euo pipefail
out=$(mktemp -d); trap 'rm -rf "$out"' EXIT
command -v cygpath >/dev/null && out=$(cygpath -m "$out")
OUT="$out" npx vitest run tests/templates.test.ts
to="$PWD/src/templates/previews"
page() { # template, page, number of the picture
  pdftoppm -r 90 -png -singlefile -f "$2" -l "$2" "$out/$1/main.pdf" "$to/$1-$3"
}
for t in essay columns classic ieee elsevier apa report thesis notes letter; do
  (cd "$out/$t" && for _ in 1 2; do pdflatex -interaction=nonstopmode -halt-on-error main.tex >log.txt </dev/null || { grep '^!' log.txt; exit 1; }; done)
  page "$t" 1 1
done
page apa 3 2; page report 2 2; page thesis 3 2
