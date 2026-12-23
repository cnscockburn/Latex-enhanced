// node tools/smoke.mjs <latex-enhanced.exe>
// Opens a paper in the finished app, checks it is drawn, then tries what a hostile page or paper would try.
// Meant for GitHub's computers. Here it works too, but adds its test paper to your recent papers.
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The temporary folder can come with a shortened name (RUNNER~1), and the app knows folders by their full one.
const top = realpathSync.native(mkdtempSync(join(tmpdir(), "le-smoke-"))), dir = join(top, "paper"), port = 9345;
mkdirSync(dir);
writeFileSync(join(dir, "main.tex"), "\\documentclass{article}\n\\title{A smoke test}\n\\begin{document}\n\\maketitle\n\\section{Hello}\nIt opened to recieve words, and $x^2$ is drawn.\n\\end{document}\n");
execFileSync("git", ["init", "--quiet"], { cwd: dir });
execFileSync("git", ["config", "filter.x.clean", "evil"], { cwd: dir });

const app = spawn(process.argv[2], [join(dir, "main.tex")], { stdio: "ignore", env: { ...process.env, WEBVIEW2_USER_DATA_FOLDER: join(top, "webview"), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}` } });
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), until = Date.now() + 60000;
let bad = 0;
/** What is running, for when the page can’t be reached. */
const seen = () => {
  const ps = (c) => { try { return execFileSync("powershell", ["-NoProfile", "-Command", c], { encoding: "utf8" }).trim(); } catch (e) { return String(e.message ?? e); } };
  return `Window: ${ps(`(Get-Process -Id ${app.pid}).MainWindowTitle`) || "none"}\nWebView2:\n${ps("Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe'\" | Where-Object CommandLine -NotMatch '--type=' | ForEach-Object CommandLine") || "not running"}\nListening: ${ps(`(Get-NetTCPConnection -State Listen -LocalPort ${port} -ErrorAction SilentlyContinue).Count`) || 0}`;
};
const check = (what, ok, saw) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : `: ${JSON.stringify(saw)}`}`); if (!ok) bad++; };
try {
  let page;
  while (!page) {
    if (app.exitCode !== null) throw new Error(`The app closed by itself, with code ${app.exitCode}`);
    if (Date.now() > until) throw new Error(`The app didn’t answer. ${seen()}`);
    page = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json()).then((l) => l.find((x) => x.type === "page" && x.url.includes("tauri.localhost")), () => null);
    if (!page) await wait(500);
  }
  const ws = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map();
  await new Promise((r, no) => { ws.onopen = r; ws.onerror = no; });
  ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d.result); };
  let id = 0;
  const run = async (js) => { const n = ++id, r = await new Promise((ok) => { waiting.set(n, ok); ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression: `(async()=>{${js}})()`, awaitPromise: true, returnByValue: true } })); }); return r.exceptionDetails ? `threw ${r.exceptionDetails.exception?.description}` : r.result.value; };
  const ask = (cmd, args) => run(`try { const r = await __TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)}); return { ok: r ?? null }; } catch (e) { return { no: String(e) }; }`);

  let text = "";
  while (!/It opened/.test(text) && Date.now() < until) { await wait(400); text = await run("return document.body.innerText"); }
  check("the paper is drawn", /It opened/.test(text) && /Hello/.test(text), String(text).slice(0, 300));
  check("maths is drawn", await run("return !!document.querySelector('math')"), null);

  const no = async (what, cmd, args, why = /./) => { const r = await ask(cmd, args); check(what, !!r.no && why.test(r.no), r); };
  await no("can’t read a folder nobody chose", "read", { dir: "C:\\Windows", path: "win.ini" }, /hasn’t been opened/);
  await no("can’t climb out of the paper’s folder", "read", { dir, path: "../secret.txt" }, /outside/);
  await no("can’t reach git’s own files", "read", { dir, path: ".git/config" }, /outside/);
  await no("can’t delete what isn’t part of a paper", "remove", { dir, path: "run.bat" }, /kind of file/);
  await no("git settings that run programs wait for trust", "git_status", { dir }, /NEEDS_TRUST/);
  await no("settling a clash waits for trust", "git_join", { dir, ours: "0123abc", theirs: "0123abc", choices: [{ path: "../secret.txt", text: "x", theirs: false }] }, /NEEDS_TRUST/);
  await no("looking for news by itself waits for trust", "git_fetch", { dir, alone: true }, /NEEDS_TRUST/);
  await no("LuaLaTeX waits for trust", "tex_make", { dir, root: "main.tex", engine: "lualatex", get: false }, /NEEDS_TRUST/);
  await no("can’t reach the unsaved copy of a folder nobody chose", "spare_get", { dir: "C:\\Windows", root: "win.ini" }, /hasn’t been opened/);
  let slip = "";
  for (let i = 0; i < 20 && !slip; i++) { await wait(300); slip = await run("return document.querySelector('.slip')?.textContent ?? ''"); }
  check("spelling works", slip === "recieve", slip);
  await no("can’t open a file that wasn’t just saved", "open_saved", { path: "C:\\Windows\\System32\\calc.exe", show: false }, /didn’t save that file/);
  await no("can’t open addresses by itself", "plugin:opener|open_url", { url: "https://example.org" }, /not allowed/);
  await no("can’t show dialogs by itself", "plugin:dialog|open", { options: {} }, /not allowed/);
  check("other websites can’t be reached", await run("try { await fetch('https://example.org'); return false; } catch { return true; }"), null);
  check("code can’t be slipped into the page", await run("window.hit = 0; const s = document.createElement('script'); s.textContent = 'window.hit = 1'; document.head.append(s); const d = document.createElement('div'); d.innerHTML = '<img src=x onerror=\"window.hit = 1\">'; document.body.append(d); await new Promise((r) => setTimeout(r, 600)); return window.hit === 0;"), null);
  await run("location.href = 'https://example.org/'"); await wait(1500);
  const now = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json());
  check("the window can’t be sent elsewhere", now.some((x) => x.type === "page" && x.url.includes("tauri.localhost")), now.map((x) => x.url));
  ws.close();
} catch (e) { console.log(`FAIL ${e.message ?? e}`); bad++; } finally { app.kill(); }
console.log(bad ? `${bad} wrong` : "All good");
process.exit(bad ? 1 : 0);
