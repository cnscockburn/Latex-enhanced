import { defineConfig } from "vite";

// The Windows app is built in src-tauri; its files change constantly while it compiles.
export default defineConfig({ clearScreen: false, server: { watch: { ignored: ["**/src-tauri/**"] } } });
