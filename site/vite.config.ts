import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  // Relative URLs, so the build works at /taber/, at a custom domain, or locally.
  base: "./",
  plugins: [react(), tailwindcss()],
  // The demo imports the extension's own grouping code from ../src. That code
  // needs tldts, which is resolved from this app so the root install is optional.
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      tldts: path.resolve(import.meta.dirname, "node_modules/tldts"),
    },
  },
  server: { fs: { allow: [".."] } },
})
