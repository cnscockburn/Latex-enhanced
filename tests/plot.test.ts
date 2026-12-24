import raw from "../src/sample.tex?raw";
import { expect, it } from "vitest";
import { axisOption, formula, marks, readPlot, setOption, ticks } from "../src/plot";

const sample = raw.replace(/\r\n/g, "\n");
const apply = (s: string, c: ReturnType<typeof setOption>) => (c ? s.slice(0, c.from) + c.insert + s.slice(c.to) : s);

it("reads the sample figure", () => {
  const p = readPlot(sample)!;
  expect(p).toMatchObject({ xmin: 0, xmax: 150, ymin: 1, grid: true, xlabel: "Amplitude in degrees" });
  expect(p.series.map((s) => [s.name, s.dashed])).toEqual([["Exact", false], ["First correction", true]]);
});
it("changes one option and nothing else", () => {
  const p = readPlot(sample)!, next = apply(sample, setOption(sample, p.opts, p.axis.from, "xmax", "90"));
  expect(next).toBe(sample.replace("xmax=150", "xmax=90"));
});
it("adds and removes options cleanly", () => {
  const p = readPlot(sample)!, s = p.series[1], hid = apply(sample, setOption(sample, s.opts, s.at, "draw", "none"));
  expect(hid).toContain("\\addplot[draw=none, dashed, domain=0:170]");
  const q = readPlot(hid)!.series[1];
  expect(q.hidden).toBe(true);
  expect(apply(hid, setOption(hid, q.opts, q.at, "draw", null))).toBe(sample);
  const plain = readPlot(sample)!.series[0], h2 = apply(sample, setOption(sample, plain.opts, plain.at, "draw", "none"));
  expect(readPlot(h2)!.series[0].hidden).toBe(true);
});
it("evaluates arithmetic and refuses anything else", () => {
  expect(formula("1 + (x*pi/180)^2/16")!(90)).toBeCloseTo(1.15421, 4);
  expect(formula("-x^2")!(3)).toBe(-9);
  expect(formula("2*sin(x)")!(30)).toBeCloseTo(1);
  for (const bad of ["alert(1)", "x;y", "constructor(x)", "2 3", ""]) expect(formula(bad)).toBeNull();
});
it("leaves plots it does not understand alone", () => {
  expect(readPlot("\\begin{axis}\\addplot table {data.csv};\\end{axis}")).toBeNull();
  expect(readPlot("\\includegraphics{a.png}")).toBeNull();
});
it("picks readable ticks", () => { expect(ticks(0, 150)).toEqual([0, 30, 60, 90, 120, 150]); expect(ticks(1, 1.8)).toEqual([1, 1.2, 1.4, 1.6, 1.8]); });

it("reads and draws exact axes", () => {
  const s = "\\begin{axis}[xmin=0, xmax=10, xtick distance=2.5, ymode=log]\\addplot coordinates {(0, 1) (5, 100) (10, 100000)};\\end{axis}", p = readPlot(s)!;
  expect(p.set).toEqual({ x: { min: "0", max: "10", step: "2.5", log: false, list: null }, y: { min: "", max: "", step: "", log: true, list: null } });
  expect(marks(p.xmin, p.xmax, p.set.x)).toEqual([0, 2.5, 5, 7.5, 10]);
  expect(marks(p.ymin, p.ymax, p.set.y)).toEqual([1, 10, 100, 1000, 10000, 100000]);
  expect(axisOption(s, "xtick distance", null)).toContain("[xmin=0, xmax=10, ymode=log]");
});
