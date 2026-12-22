declare module "nspell" { export default function nspell(aff: string | Uint8Array, dic: string | Uint8Array): { correct(w: string): boolean; suggest(w: string): string[] }; }
