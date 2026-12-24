/** Whether the paper is being written, reviewed or only read. */
import { EditorState, StateEffect, StateField } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

export type Mode = "edit" | "review" | "view";
export const setMode = StateEffect.define<Mode>();
export const mode = StateField.define<Mode>({
  create: () => "edit",
  update: (m, tr) => tr.effects.reduce((was, e) => (e.is(setMode) ? e.value : was), m),
  provide: (f) => [EditorState.readOnly.from(f, (m) => m === "view"), EditorView.editable.from(f, (m) => m !== "view")],
});
export const modeOf = (state: EditorState): Mode => state.field(mode, false) ?? "edit";
/** Outside Edit nothing typed, pasted, cut or dragged reaches the paper. Notes, and what is chosen in a box of its own, still do. */
const kept = EditorState.transactionFilter.of((tr) => (tr.docChanged && modeOf(tr.startState) !== "edit" && (["input", "delete", "move"].some((e) => tr.isUserEvent(e))) ? [] : tr));
export const modes = [mode, kept];
