import { expect, it } from "vitest";
import raw from "../src/sample.tex?raw";
import { decode, encode } from "../src/file";

const bytes = (s: string) => new TextEncoder().encode(s);
it("gives back exactly the bytes it was given", () => {
  for (const s of ["a\nb\n", "a\r\nb\r\n", "\ufeffé\r\nb", "no newline", "", raw.replaceAll("\r\n", "\n")]) { const d = decode(bytes(s)); expect(encode(d.text, d.format)).toEqual(bytes(s)); }
});
it("refuses files it could damage", () => {
  expect(() => decode(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toThrow(/UTF-8/);
  expect(() => decode(bytes("a\r\nb\nc"))).toThrow(/line endings/);
});
