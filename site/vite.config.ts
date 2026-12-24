import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  // Relative URLs, so the build works at /taber/, at a custom domain, or locally.
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  // The demo imports the extension's own grouping code from ../src.
  server: { fs: { allow: [".."] } },
})
