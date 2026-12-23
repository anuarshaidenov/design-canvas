import { existsSync } from "node:fs"
import path from "node:path"
import { defineConfig, searchForWorkspaceRoot } from "vite"

import { canvas } from "./viewer/plugin.mjs"

const canvasDir = import.meta.dirname
const projectDir = path.dirname(canvasDir)
const ownPackage = existsSync(path.join(canvasDir, "package.json"))

export default defineConfig({
  root: canvasDir,
  // Screens can use the project's own images, such as `/logo.svg`.
  publicDir: path.join(projectDir, "public"),
  appType: "custom",
  // Not the app's own cache, which this would overwrite.
  cacheDir: path.join(
    ownPackage ? canvasDir : projectDir,
    "node_modules/.vite-canvas"
  ),
  optimizeDeps: { noDiscovery: true },
  css: { postcss: projectDir },
  server: {
    port: 4400,
    // The project's styles and fonts are outside this folder.
    fs: { allow: [searchForWorkspaceRoot(projectDir), projectDir] },
  },
  plugins: [canvas()],
})
