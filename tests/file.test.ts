import { expect, it } from "vitest";
import raw from "../src/sample.tex?raw";
import { decode, encode } from "../src/file";

const bytes = (s: string) => new TextEncoder().encode(s);
it("gives back exactly the bytes it was given", () => {
  for (const s of ["a\nb\n", "a\r\nb\r\n", "\ufeffé\r\nb", "no newline", "", raw.replaceAll("\r\n", "\n")]) { const d = decode(bytes(s)); expect(encode(d.text, d.format)).toEqual(bytes(s)); }
});
it("opens files with mixed line endings or an old encoding, and changes only what was edited", () => {
  const mixed = "a\r\nb\nc\rd\r\n\r\ne", d = decode(bytes(mixed));
  expect(d.text).toBe("a\nb\nc\nd\n\ne"); expect(encode(d.text, d.format)).toEqual(bytes(mixed));
  expect(encode(d.text.replace("c\n", "new\nc\n"), d.format)).toEqual(bytes("a\r\nb\nnew\r\nc\rd\r\n\r\ne"));
  const old = Uint8Array.from([0x63, 0x61, 0x66, 0xe9, 0x20, 0x93, 0x81, 0x94, 0x0d, 0x0a]), o = decode(old);
  expect(o.text).toBe("café “\u0081”\n"); expect(encode(o.text, o.format)).toEqual(old);
  expect(() => encode("日", o.format)).toThrow(/no “日”/);
});
it("refuses what isn’t LaTeX at all", () => {
  expect(() => decode(new Uint8Array([0xff, 0xfe, 0x61, 0]))).toThrow(/UTF-16/);
  expect(() => decode(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0xff]))).toThrow(/text file/);
});
