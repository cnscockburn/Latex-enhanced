import { expect, it } from "vitest";
import { blankTable, clear, colLeft, fill, moveCol, moveRow, readGrid, rowAbove, setHead, tableOf } from "../src/grid";
import { aligns, readTable } from "../src/paste";

const cells = (s: string) => readGrid(s)!.rows.map((r) => r.cells.map((c) => s.slice(c.from, c.to)));
const T = fill(blankTable(3, 3), 0, 0, [["a", "b", "c"], ["1", "2", "3"], ["4", "5", "6"]]);
it("moves rows and columns, leaving the rules alone", () => {
  expect(cells(moveRow(T, 2, 1))).toEqual([["a", "b", "c"], ["4", "5", "6"], ["1", "2", "3"]]);
  expect(cells(moveCol(T, 0, 2))).toEqual([["b", "c", "a"], ["2", "3", "1"], ["5", "6", "4"]]);
  expect(moveRow(moveRow(T, 0, 2), 2, 0)).toBe(T);
  const w = "\\begin{tabular}{@{}l|p{3cm}r@{}}\n  a & b \\\\ \\hline\n  1 & 2 & 3 \\\\\n\\end{tabular}", m = moveCol(w, 0, 2);
  expect(cells(m)).toEqual([["b", "", "a"], ["2", "3", "1"]]);
  expect(m).toContain("{@{}p{3cm}|rl@{}}");
});
it("adds before the first row and column", () => {
  expect(cells(rowAbove(T, 0))[0]).toEqual(["", "", ""]);
  expect(cells(rowAbove(T, 2))[2]).toEqual(["", "", ""]);
  expect(cells(colLeft(T, 0)).map((r) => r[0])).toEqual(["", "", ""]);
});
it("turns the heading off and on again", () => {
  const off = setHead(T, false);
  expect(readGrid(off)!.head).toBe(false);
  expect(cells(off)).toEqual(cells(T));
  expect(setHead(off, true)).toBe(T);
});
it("empties a block", () => expect(cells(clear(T, { r: 1, c: 1 }, { r: 2, c: 2 }))).toEqual([["a", "b", "c"], ["1", "", ""], ["4", "", ""]]));
it("reads tables from other programs", () => {
  expect(readTable("", "x\ty\n5%\tR&D\n")).toEqual([["x", "y"], ["5\\%", "R\\&D"]]);
  expect(readTable("", "x\t\"two\nlines\"\n1\t2")).toEqual([["x", "two lines"], ["1", "2"]]);
  expect(readTable("", "| Name | N |\n|:--|--:|\n| **A** | 3 |")).toEqual([["Name", "N"], ["\\textbf{A}", "3"]]);
  expect(readTable("", "name,n,p\na,3,.05\n\"b, c\",4,0.1")).toEqual([["name", "n", "p"], ["a", "3", ".05"], ["b, c", "4", "0.1"]]);
  expect(readTable("", T)).toEqual([["a", "b", "c"], ["1", "2", "3"], ["4", "5", "6"]]);
});
it("leaves ordinary writing alone", () => {
  for (const t of ["One, two.\nThree, four.", "Just a line", "a\nb", "First, we ran it.\nThen, we stopped, briefly."]) expect(readTable("", t)).toBeNull();
});
it("lines numbers up to the right", () => {
  const d = [["Name", "N", "Share"], ["a", "3", "5\\%"], ["b", "-4.1", "6\\%"]];
  expect(aligns(d)).toEqual(["l", "r", "r"]);
  expect(readGrid(tableOf(d, aligns(d)))!.cols.map((c) => c.al).join("")).toBe("lrr");
  expect(cells(tableOf(d, aligns(d)))).toEqual(d);
});
