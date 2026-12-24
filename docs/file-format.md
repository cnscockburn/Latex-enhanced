# Tasks and edits in the file

Tasks, suggested edits and points are ordinary LaTeX comments directly under the paragraph they are about. They travel with the paper, never print, and can be written by any editor or script.

```
The period is nearly constant, in order to keep time.
% TODO(Ana) [source]: Who first measured this?
%   | nearly constant
%   >(Ben) Try Huygens, 1673.
% EDIT: Shorter
%   - in order to
%   + to
% POINT: The period hardly changes for small swings
```

## Tasks

- The name in round brackets is optional.
- The kind in square brackets is `source`, `check`, `expand`, `reword`, `ask` or a word of your own. `[x]` marks the task as done.
- A line starting `|` quotes the words the task is about.
- A line starting `>` is a reply.
- `FIXME` and `XXX` are read as tasks too.

## Suggested edits

`-` is the wording now, and `+` is the wording suggested. To suggest deleting the words, leave out what follows `+`.

If the words have changed since, the edit can't be accepted by mistake.

## Points

`POINT` says what the paragraph above it is for, and appears in [Plan](planning.md). With an empty line above it, the paragraph is still to be written.

To plan something to go with a point, add a line below it such as `% POINT [table]: Periods by angle`. The kind can be `figure`, `graph`, `diagram`, `table`, `equation`, `quotation` or `code`.

## Notes and aims

`NOTE` is a note to yourself, and `AIM` says what a section is for.
