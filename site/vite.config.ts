import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig } from "vite"

export default defineConfig({
  // Relative URLs, so the build works at /taber/, at a custom domain, or locally.
  base: "./",
  plugins: [react(), tailwindcss()],
  // The landing page imports the extension's grouping code from ../src. That
  // code needs tldts, which resolves from the workspace install.
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
    },
  },
  server: { fs: { allow: [".."] } },
})
