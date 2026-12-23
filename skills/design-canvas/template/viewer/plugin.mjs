import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs"
import path from "node:path"

const canvasDir = path.dirname(import.meta.dirname)
const screensDir = path.join(canvasDir, "screens")
const assetsDir = path.join(canvasDir, "assets")
const stylesheet = `<link rel="stylesheet" href="/canvas.css" />`

/**
 * Every HTML file in `screens/`, in the order it appears on the canvas. The
 * path is also its address: `/screens/2-player/1-join.html`.
 */
function listScreens() {
  return readdirSync(screensDir, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".html"))
    .map((file) => file.split(path.sep).join("/"))
    .sort(
      (a, b) =>
        compare(path.posix.dirname(a), path.posix.dirname(b)) || compare(a, b)
    )
    .map((file) => {
      const html = readFileSync(path.join(screensDir, file), "utf8")
      const size = /content="width=(\d+),\s*height=(\d+)"/.exec(html)
      return {
        path: file,
        name:
          /<title>(.*?)<\/title>/s.exec(html)?.[1].trim() ||
          path.basename(file, ".html"),
        width: Number(size?.[1] ?? 1440),
        height: Number(size?.[2] ?? 900),
      }
    })
}

function compare(a, b) {
  return a.localeCompare(b, "en", { numeric: true })
}

/**
 * Runs in each screen, to show it as the screen says and not as this computer
 * or the canvas would:
 * - in light or dark mode. Light is the default.
 * - for a whole page, with `100vh` as tall as the app's window was. Here the
 *   window is as tall as the page.
 */
function setUpScreen() {
  const setting = (name) =>
    document.querySelector(`meta[name=${name}]`)?.content
  const scheme = setting("prefers-color-scheme") ?? "light"
  const windowHeight = Number(setting("window-height"))
  const fixHeights = (style) => {
    if (!windowHeight || !style) return
    for (const name of [...style]) {
      const value = style.getPropertyValue(name)
      const fixed = value.replace(
        /(-?[\d.]+)[sld]?vh\b/g,
        (_match, percent) => `${(percent / 100) * windowHeight}px`
      )
      if (fixed !== value) {
        style.setProperty(name, fixed, style.getPropertyPriority(name))
      }
    }
  }
  const followsComputer = /light.*dark|dark.*light/
  const visit = (sheet) => {
    let rules = []
    try {
      rules = sheet.cssRules
    } catch {
      // A stylesheet from another website, such as Google Fonts, can't be read.
    }
    for (const rule of rules) {
      if (rule.media) {
        rule.media.mediaText = rule.media.mediaText.replace(
          /\(prefers-color-scheme:\s*(light|dark)\)/g,
          (_match, wanted) =>
            wanted === scheme ? "(min-width: 0px)" : "(max-width: 0px)"
        )
      }
      fixHeights(rule.style)
      if (followsComputer.test(rule.style?.colorScheme)) {
        rule.style.colorScheme = scheme
      }
      if (rule.styleSheet) visit(rule.styleSheet)
      if (rule.cssRules) visit(rule)
    }
  }
  for (const sheet of document.styleSheets) visit(sheet)
  for (const element of document.querySelectorAll("[style*=vh]")) {
    fixHeights(element.style)
  }
  const root = document.documentElement
  if (followsComputer.test(getComputedStyle(root).colorScheme)) {
    root.style.colorScheme = scheme
  }
}

/**
 * A drawn screen holds only its content, so this adds the rest of the page. A
 * screen captured from the app is a whole page and only needs the stylesheet.
 */
function screenPage(file) {
  const html = readFileSync(path.join(screensDir, file), "utf8")
  const page = /<head>/.test(html)
    ? html.replace("<head>", () => `<head>\n${stylesheet}`)
    : `<!doctype html>\n<html lang="en">\n<meta charset="utf-8" />\n${stylesheet}\n${html}`
  return `${page}\n<script>(${setUpScreen})()</script>\n`
}

/** Shows `screens/` on one page, and updates it when a screen changes. */
export function canvas() {
  return {
    name: "design-canvas",
    apply: "serve",
    configureServer(server) {
      const viewers = new Set()

      // Vite doesn't know that Tailwind reads the screens to make `canvas.css`,
      // so without this it keeps serving the old one.
      let newestScreen = 0
      const refreshStyles = () => {
        const newest = Math.max(
          0,
          ...listScreens().map(
            (screen) => statSync(path.join(screensDir, screen.path)).mtimeMs
          )
        )
        if (newest === newestScreen) return
        newestScreen = newest

        const graph =
          server.environments?.client?.moduleGraph ?? server.moduleGraph
        const styles = path.join(canvasDir, "canvas.css")
        const file = styles.split(path.sep).join("/")
        for (const module of graph.getModulesByFile(file) ?? []) {
          graph.invalidateModule(module)
        }
      }

      // Tells open canvases which screen changed, or `*` for all of them. Vite's
      // own reload would reload the whole canvas for every edit.
      server.watcher.on("all", (_event, file) => {
        const isScreen = file.startsWith(screensDir + path.sep)
        const isShared =
          file.endsWith(".css") || file.startsWith(assetsDir + path.sep)
        if (isScreen ? !file.endsWith(".html") : !isShared) return

        const changed = path.relative(screensDir, file).split(path.sep)
        for (const viewer of viewers) {
          viewer.write(`data: ${isScreen ? changed.join("/") : "*"}\n\n`)
        }
      })

      server.middlewares.use((req, res, next) => {
        const url = decodeURI((req.url ?? "").split("?")[0])
        const send = (type, body) => {
          res.setHeader("Content-Type", type)
          res.setHeader("Cache-Control", "no-store")
          res.end(body)
        }

        if (url === "/canvas.css") refreshStyles()

        if (url === "/") {
          const page = path.join(import.meta.dirname, "index.html")
          const project = path.basename(path.dirname(canvasDir))
          send(
            "text/html",
            readFileSync(page, "utf8").replace("%PROJECT%", () => project)
          )
        } else if (url === "/screens.json") {
          // Lets the capture script tell this canvas from another project's.
          res.setHeader("Design-Canvas", encodeURI(realpathSync(canvasDir)))
          send("application/json", JSON.stringify(listScreens()))
        } else if (url === "/changes") {
          res.writeHead(200, {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-store",
          })
          res.write("\n")
          viewers.add(res)
          req.on("close", () => viewers.delete(res))
        } else {
          const screen = listScreens().find(
            (item) => url === `/screens/${item.path}`
          )
          if (screen) send("text/html", screenPage(screen.path))
          else next()
        }
      })
    },
  }
}
