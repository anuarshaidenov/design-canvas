#!/usr/bin/env node
/**
 * Saves screens of a running app as HTML files for the canvas, then compares
 * each copy with the original. See references/capture.md.
 *
 *   node capture.mjs <plan.mjs> [--only <text>] [--force] [--out <folder>]
 */
import { createHash } from "node:crypto"
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs"
import { createRequire } from "node:module"
import { homedir, tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { parseArgs } from "node:util"

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    only: { type: "string" },
    force: { type: "boolean", default: false },
    out: { type: "string", default: path.join(tmpdir(), "design-canvas") },
  },
})
if (positionals.length !== 1) {
  fail("Usage: node capture.mjs <plan.mjs> [--only <text>] [--force] [--out <folder>]")
}

const planFile = path.resolve(positionals[0])
const { default: plan } = await import(pathToFileURL(planFile))
const canvasDir = path.resolve(path.dirname(planFile), plan.canvasDir ?? ".")
const canvasUrl = (plan.canvasUrl ?? "http://localhost:4400").replace(/\/$/, "")
const screensDir = path.join(canvasDir, "screens")
const assetsDir = path.join(canvasDir, "assets")

/** Developer tools that frameworks draw over the page. */
const devTools = [
  "nextjs-portal",
  "vite-error-overlay",
  "#webpack-dev-server-client-overlay",
  ".tsqd-parent-container",
  ".TanStackRouterDevtools",
  "astro-dev-toolbar",
  "nuxt-devtools-frame",
  "vite-plugin-checker-error-overlay",
  "#svelte-inspector-host",
  "[data-testid='tanstack_devtools']",
]

const playwright = loadPlaywright()
const screens = plan.screens.filter(
  (screen) => !flags.only || screen.file.includes(flags.only)
)
if (screens.length === 0) fail("No screen in the plan matches.")

// A screen on the canvas may have been redesigned since it was captured.
const existing = screens.filter((screen) =>
  existsSync(path.join(screensDir, `${screen.file}.html`))
)
if (existing.length > 0 && !flags.force) {
  fail(
    `These screens exist already. Use --force to replace them, and lose any changes made to them:\n${existing.map((screen) => `  ${screen.file}`).join("\n")}`
  )
}
const canvas = await fetch(`${canvasUrl}/screens.json`).catch(() =>
  fail(`The canvas isn't running at ${canvasUrl}.`)
)
const served = decodeURI(canvas.headers.get("design-canvas") ?? "")
if (served !== realpathSync(canvasDir)) {
  fail(
    `${canvasUrl} is another project's canvas${served && ` (${served})`}. Set canvasUrl in the plan to this one's address.`
  )
}

mkdirSync(assetsDir, { recursive: true })
mkdirSync(flags.out, { recursive: true })

const chrome = await launchChrome()
let shared
let context
let failed = 0
/** Chrome can't take a picture of a page much taller than this. */
const tallest = 8000
/** Files saved so far, by address. */
const downloads = new Map()

try {
  if (plan.open) {
    shared = await plan.open(playwright)
  } else {
    context = await chrome.newContext({
      colorScheme: plan.colorScheme ?? "light",
      reducedMotion: "reduce",
      // So the app picks the sharp version of each image.
      deviceScaleFactor: 2,
    })
  }
  if (plan.setup) {
    const page = shared ?? (await context.newPage())
    await plan.setup(page)
    if (!shared) await page.close()
  }

  // One window can only show one screen at a time. A browser can open several.
  const queue = [...screens]
  const checks = []
  const work = async () => {
    while (queue.length > 0) {
      const screen = queue.shift()
      const page = shared ?? (await context.newPage())
      try {
        const saved = await capture(page, { ...plan, ...screen })
        checks.push(check(saved).catch((error) => report(screen, error)))
      } catch (error) {
        await report(screen, error, page)
      }
      if (!shared) await page.close()
    }
  }
  await Promise.all(Array.from({ length: shared ? 1 : 4 }, work))
  await Promise.all(checks)
} finally {
  if (plan.close) await plan.close()
  await chrome.close()
}
if (failed > 0) process.exitCode = 1

async function report(screen, error, page) {
  failed++
  console.log(`FAILED  ${screen.file}\n         ${error.message.split("\n").slice(0, 3).join("\n         ")}`)
  if (!page) return
  const picture = path.join(flags.out, `${flat(screen.file)}.failed.png`)
  await page.screenshot({ path: picture }).catch(() => {})
  console.log(`         ${picture}`)
}

/** Saves the screen that is open in the page. */
async function capture(page, screen) {
  const viewport = { width: 1440, height: 900, ...screen.viewport }
  page.setDefaultTimeout(10_000)
  await page.setViewportSize(viewport)
  await page.mouse.move(0, 0)
  if (screen.url) await page.goto(screen.url)
  await settle(page)
  if (screen.before) {
    await screen.before(page)
    await settle(page)
  }
  const hidden = [...devTools, ...(screen.remove ?? [])].join(", ")
  const unhide = await addStyles(page, `${hidden} { display: none !important }`)

  // The window keeps its size, or a section as tall as the window would grow.
  const height = screen.full ? await fullHeight(page) : viewport.height
  const area = { x: 0, y: 0, width: viewport.width, height }
  if (height > tallest) area.height = tallest
  const original = await page.screenshot({
    scale: "css",
    fullPage: height > viewport.height,
    clip: area,
  })

  const { urls, pictures, sheets, warnings, dark, colorScheme, pixelRatio } =
    await page.evaluate(inspect, { hidden, css: Boolean(screen.css) })
  if (height > tallest) {
    warnings.push(`the page is ${height}px tall, so only its first ${tallest}px were compared`)
  }

  const files = {}
  for (const url of urls) {
    const saved = await saveAsset(page, url)
    if (saved) files[url] = saved
    else warnings.push(`could not save ${url.slice(0, 200)}`)
  }
  for (const id of pictures) files[id] = await savePicture(page, id)

  const styles = []
  for (const sheet of sheets) {
    const css = await sheetText(page, sheet, warnings)
    if (css.trim()) styles.push(css)
  }
  let stylesheet = ""
  if (styles.length > 0) {
    const name = saveFile(Buffer.from(styles.join("\n")), ".css")
    stylesheet = `<link rel="stylesheet" href="${name}" />\n`
  }

  const { html, body, content } = await page.evaluate(serialize, {
    hidden,
    files,
    css: Boolean(screen.css),
  })
  await unhide()

  const target = path.join(screensDir, `${screen.file}.html`)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(
    target,
    `<!doctype html>
<html${html}>
<head>
<meta charset="utf-8" />
<title>${escapeText(screen.name ?? path.basename(screen.file))}</title>
<meta name="viewport" content="width=${viewport.width}, height=${height}" />
${height === viewport.height ? "" : `<meta name="window-height" content="${viewport.height}" />\n`}${dark ? `<meta name="prefers-color-scheme" content="dark" />\n` : ""}${colorScheme ? `<meta name="color-scheme" content="${colorScheme}" />\n` : ""}${stylesheet}</head>
<body${body}>
${content}
</body>
</html>
`
  )

  return { file: screen.file, area, height, original, dark, pixelRatio, warnings }
}

/** Opens the copy on the canvas and compares it with the original. */
async function check({ file, area, height, original, dark, pixelRatio, warnings }) {
  const copyContext = await chrome.newContext({
    viewport: { width: area.width, height },
    deviceScaleFactor: pixelRatio,
    // The other mode, to prove the copy doesn't follow the computer's setting.
    colorScheme: dark ? "light" : "dark",
    reducedMotion: "reduce",
  })
  const copyPage = await copyContext.newPage()
  copyPage.on("response", (response) => {
    if (response.status() >= 400 && !response.url().endsWith("/favicon.ico")) {
      warnings.push(`the copy asks for a missing file: ${response.url()}`)
    }
  })
  await copyPage.goto(
    `${canvasUrl}/screens/${file.split("/").map(encodeURIComponent).join("/")}.html`
  )
  await settle(copyPage)
  const copy = await copyPage.screenshot({ scale: "css", clip: area })
  await copyPage.goto("about:blank")
  const { percent, image } = await copyPage.evaluate(compare, {
    original: original.toString("base64"),
    copy: copy.toString("base64"),
  })
  await copyContext.close()

  const picture = path.join(flags.out, `${flat(file)}.png`)
  writeFileSync(picture, Buffer.from(image, "base64"))
  console.log(`${percent.toFixed(2).padStart(6)}%  ${file}\n         ${picture}`)
  for (const warning of new Set(warnings)) console.log(`         ! ${warning}`)
}

/** Scrolls through the page, so everything that waits for that has loaded. */
async function fullHeight(page) {
  await page.evaluate(async () => {
    for (const image of document.images) image.loading = "eager"
    for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight) {
      scrollTo({ top: y, behavior: "instant" })
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    scrollTo({ top: 0, behavior: "instant" })
  })
  await settle(page)
  return page.evaluate(() => document.documentElement.scrollHeight)
}

/** Waits until the page stops changing, but never longer than a few seconds. */
async function settle(page) {
  await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {})
  await page.evaluate(async () => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    const ready = async () => {
      await document.fonts.ready
      await Promise.all(
        [...document.images]
          .filter((image) => image.loading !== "lazy")
          .map((image) => image.decode().catch(() => {}))
      )
      await wait(100)
      const endless = (animation) =>
        animation.effect?.getComputedTiming().endTime === Infinity
      await Promise.all(
        document
          .getAnimations()
          .filter((item) => item.playState === "running" && !endless(item))
          .map((animation) => animation.finished.catch(() => {}))
      )
      await wait(100)
    }
    await Promise.race([ready(), wait(4000)])
  })
}

/** Adds styles the page's security policy can't block. Returns how to undo it. */
async function addStyles(page, css) {
  const sheet = await page.evaluateHandle((text) => {
    const added = new CSSStyleSheet()
    added.replaceSync(text)
    added.designCanvas = true
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, added]
    return added
  }, css)
  return () =>
    sheet.evaluate((added) => {
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
        (item) => item !== added
      )
    })
}

/** Runs in the page: finds what the copy needs besides the HTML. */
function inspect({ hidden, css }) {
  // Animations started by a script leave no trace in the HTML, so write where
  // they are now into the elements.
  for (const animation of document.getAnimations()) {
    if (animation.constructor !== Animation) continue
    try {
      animation.commitStyles()
    } catch {
      // A pseudo-element or a hidden element has nowhere to write it.
    }
  }

  const urls = new Set()
  const pictures = []
  const warnings = []
  const addUrl = (value) => {
    if (!value || /^(data:|#)/.test(value)) return
    urls.add(new URL(value, document.baseURI).href)
  }
  const label = (element) =>
    `<${element.localName}${element.id ? ` id="${element.id}"` : ""}${element.classList.length ? ` class="${[...element.classList].slice(0, 3).join(" ")}"` : ""}>`

  const visit = (root) => {
    for (const element of root.querySelectorAll("*")) {
      if (element.closest(hidden)) continue
      if (element.localName === "img") addUrl(element.currentSrc)
      if (/^(image|use)$/.test(element.localName)) {
        addUrl((element.href?.baseVal ?? "").split("#")[0])
      }
      if (/^(canvas|video|iframe|object|embed)$/.test(element.localName)) {
        const box = element.getBoundingClientRect()
        if (box.width > 0 && box.height > 0) {
          const id = `picture-${pictures.length}`
          element.setAttribute("data-canvas-picture", id)
          pictures.push(id)
        }
      }
      for (const [, , url] of (element.getAttribute("style") ?? "").matchAll(
        /url\((["']?)(.*?)\1\)/g
      )) {
        addUrl(url)
      }
      if (element.scrollTop > 0 || element.scrollLeft > 0) {
        warnings.push(`${label(element)} is scrolled, but the copy starts at the top`)
      }
      if (element.matches("dialog:modal, :popover-open")) {
        warnings.push(`${label(element)} is a native dialog or popover, so check its place and backdrop`)
      }
      if (element.shadowRoot) visit(element.shadowRoot)
    }
  }
  visit(document)
  if (document.activeElement?.matches("input, textarea, select, button, a")) {
    warnings.push(`${label(document.activeElement)} has focus, but the copy doesn't show it`)
  }

  // The text a stylesheet was written as, because the browser's own version of
  // it can lose shorthands that use variables. Styles added by script have no
  // text, so those do come from the browser.
  const describe = (sheet) => {
    const node = sheet.ownerNode
    if (sheet.href) return { href: sheet.href, media: sheet.media.mediaText }
    let rules = ""
    try {
      rules = [...sheet.cssRules].map((rule) => rule.cssText).join("\n")
    } catch {
      return { href: document.baseURI, text: "" }
    }
    const written = node?.textContent?.trim()
    return {
      href: document.baseURI,
      media: sheet.media.mediaText,
      text: written || rules,
    }
  }
  const sheets = css
    ? [
        ...document.styleSheets,
        ...document.adoptedStyleSheets.filter((sheet) => !sheet.designCanvas),
      ]
        .filter((sheet) => !sheet.disabled)
        .map(describe)
    : []

  return {
    urls: [...urls],
    pictures,
    sheets,
    warnings,
    dark: matchMedia("(prefers-color-scheme: dark)").matches,
    colorScheme: document.querySelector("meta[name=color-scheme]")?.content,
    pixelRatio: devicePixelRatio,
  }
}

/** Runs in the page: writes the page as it looks now, without its scripts. */
function serialize({ hidden, files, css }) {
  const skipped = css
    ? "script, noscript, link, meta, title, style:not(svg style)"
    : "script, noscript, link, meta, title"
  const empty =
    /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/
  const droppedAttributes =
    /^(on.*|nonce|integrity|autofocus|srcset|sizes|loading|crossorigin|data-canvas-picture|data-tsd-source)$/
  const spaced = /^(block|flex|grid|list-item|table|flow-root)$/

  const text = (value) =>
    value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  // Tailwind reads the file as text, so `[&_svg]:size-4` must stay as it is.
  // Only an `&` that could start a character code needs escaping.
  const quote = (value) => {
    const safe = value.replace(/&(?=[a-z0-9#])/gi, "&amp;")
    return safe.includes('"') && !safe.includes("'")
      ? `'${safe}'`
      : `"${safe.replace(/"/g, "&quot;")}"`
  }
  const file = (value) =>
    value && !/^(data:|#)/.test(value)
      ? files[new URL(value, document.baseURI).href]
      : undefined
  const inlineUrls = (value) =>
    value.replace(/url\((["']?)(.*?)\1\)/g, (match, _quote, url) =>
      file(url) ? `url(${file(url)})` : match
    )

  function attributes(element) {
    const result = new Map()
    for (const { name, value } of element.attributes) {
      if (!droppedAttributes.test(name)) result.set(name, value)
    }
    const style = inlineUrls(result.get("style") ?? "")
    if (style) result.set("style", style)
    else result.delete("style")

    // What someone typed or picked isn't in the HTML, so write it there.
    if (element.localName === "input") {
      result.delete("checked")
      if (element.checked) result.set("checked", "")
      if (element.type === "hidden") result.delete("value")
      else if (element.type === "password") {
        result.set("value", "•".repeat(element.value.length))
      } else if (!/^(file|checkbox|radio)$/.test(element.type) && element.value) {
        result.set("value", element.value)
      }
    }
    if (element.localName === "option") {
      result.delete("selected")
      if (element.selected) result.set("selected", "")
    }
    if (element.localName === "img") {
      const src = file(element.currentSrc) ?? element.currentSrc
      if (src) result.set("src", src)
      // The browser picked one of several sizes, so its own size is no guide.
      if (element.hasAttribute("srcset") || element.closest("picture")) {
        if (!result.has("width") && !result.has("height")) {
          result.set("width", element.naturalWidth)
          result.set("height", element.naturalHeight)
        }
      }
    }
    if (/^(image|use)$/.test(element.localName)) {
      for (const name of ["href", "xlink:href"]) {
        const [url, id] = (result.get(name) ?? "").split("#")
        if (file(url)) result.set(name, file(url) + (id ? `#${id}` : ""))
      }
    }
    return result
  }

  const write = (map) =>
    [...map]
      .map(([name, value]) => (value === "" ? ` ${name}` : ` ${name}=${quote(String(value))}`))
      .join("")

  /** Whether line breaks between the children can't add a visible space. */
  function canBreak(element, nodes) {
    if (nodes.some((node) => node.nodeType === Node.TEXT_NODE)) return false
    if (element instanceof SVGElement) return !element.closest("text")
    const { display, whiteSpace } = getComputedStyle(element)
    if (/flex|grid|^table/.test(display)) return true
    if (!spaced.test(display) || /pre|break-spaces/.test(whiteSpace)) return false
    return nodes.every((node) => {
      const style = getComputedStyle(node)
      return (
        spaced.test(style.display) ||
        /absolute|fixed/.test(style.position) ||
        style.float !== "none"
      )
    })
  }

  function children(parent, element, depth) {
    const nodes = [...parent.childNodes].filter((node) =>
      node.nodeType === Node.TEXT_NODE
        ? node.data !== ""
        : node.nodeType === Node.ELEMENT_NODE &&
          !node.matches(skipped) &&
          !node.matches(hidden)
    )
    const parts = nodes.map((node) => writeNode(node, depth + 1))
    if (parts.length === 0) return ""
    if (!canBreak(element, nodes)) return parts.join("")
    const indent = "  ".repeat(depth + 1)
    return `\n${parts.map((part) => indent + part).join("\n")}\n${"  ".repeat(depth)}`
  }

  function writeNode(node, depth) {
    if (node.nodeType === Node.TEXT_NODE) {
      return node.parentElement?.localName === "style" ? node.data : text(node.data)
    }

    const picture = files[node.getAttribute("data-canvas-picture")]
    if (picture) {
      const { width, height } = node.getBoundingClientRect()
      const map = attributes(node)
      for (const name of ["width", "height", "src", "srcdoc", "poster", "data"]) map.delete(name)
      map.set("src", picture)
      map.set("alt", "")
      map.set(
        "style",
        `${map.get("style") ?? ""};width:${width}px;height:${height}px;max-width:none;box-sizing:border-box;border:0;padding:0;background:none`.replace(/^;/, "")
      )
      return `<img${write(map)}>`
    }

    // A picture's other sources would win over the image the browser picked.
    if (node.localName === "source" && node.closest("picture")) return ""

    const name = node.localName
    const open = `<${name}${write(attributes(node))}>`
    if (empty.test(name)) return open
    if (name === "textarea") return `${open}\n${text(node.value)}</textarea>`

    let shadow = ""
    if (node.shadowRoot) {
      const adopted = node.shadowRoot.adoptedStyleSheets
        .flatMap((sheet) => [...sheet.cssRules])
        .map((rule) => rule.cssText)
        .join("\n")
      shadow = `<template shadowrootmode="open">${adopted ? `<style>${adopted}</style>` : ""}${[...node.shadowRoot.childNodes]
        .filter((child) => child.nodeType === 1 || child.nodeType === 3)
        .map((child) => writeNode(child, depth + 1))
        .join("")}</template>`
    }
    return `${open}${shadow}${children(node, node, depth)}</${name}>`
  }

  const result = {
    html: write(attributes(document.documentElement)),
    body: write(attributes(document.body)),
    content: children(document.body, document.body, -1).trim(),
  }
  for (const element of document.querySelectorAll("[data-canvas-picture]")) {
    element.removeAttribute("data-canvas-picture")
  }
  return result
}

/** Runs in an empty page: the original, the copy and what differs, in a row. */
async function compare({ original, copy }) {
  const load = async (base64) => {
    const image = new Image()
    image.src = `data:image/png;base64,${base64}`
    await image.decode()
    return image
  }
  const images = [await load(original), await load(copy)]
  const width = Math.max(...images.map((image) => image.width))
  const height = Math.max(...images.map((image) => image.height))
  const gap = 16
  const canvas = document.createElement("canvas")
  canvas.width = width * 3 + gap * 2
  canvas.height = height
  const context = canvas.getContext("2d", { willReadFrequently: true })
  images.forEach((image, index) => {
    context.drawImage(image, index * (width + gap), 0)
  })

  const a = context.getImageData(0, 0, width, height).data
  const b = context.getImageData(width + gap, 0, width, height).data
  const result = context.createImageData(width, height)
  let different = 0
  for (let i = 0; i < a.length; i += 4) {
    const difference = Math.max(
      Math.abs(a[i] - b[i]),
      Math.abs(a[i + 1] - b[i + 1]),
      Math.abs(a[i + 2] - b[i + 2])
    )
    // Small differences are only the soft edges of text.
    const counts = difference > 32
    if (counts) different++
    const grey = 255 - (255 - (a[i] + a[i + 1] + a[i + 2]) / 3) * 0.15
    result.data.set(counts ? [255, 0, 0, 255] : [grey, grey, grey, 255], i)
  }
  context.putImageData(result, (width + gap) * 2, 0)
  return {
    percent: (different / (width * height)) * 100,
    image: canvas.toDataURL("image/png").split(",")[1],
  }
}

/** Saves an image or font, and returns its address on the canvas. */
async function saveAsset(page, url) {
  const asset = await download(page, url)
  if (!asset) return undefined
  const known = /\.(png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf)$/i.exec(
    new URL(url).pathname
  )?.[0]
  const types = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/gif": ".gif",
    "image/webp": ".webp",
    "image/avif": ".avif",
    "image/svg+xml": ".svg",
    "font/woff2": ".woff2",
    "font/woff": ".woff",
  }
  const extension = types[asset.type?.split(";")[0]] ?? known
  return extension && saveFile(asset.body, extension.toLowerCase())
}

function download(page, url) {
  if (!downloads.has(url)) downloads.set(url, fetchFile(page, url))
  return downloads.get(url)
}

async function fetchFile(page, url) {
  if (url.startsWith("file:")) {
    try {
      return { body: readFileSync(fileURLToPath(url.split(/[?#]/)[0])) }
    } catch {
      // It may be inside an app's archive, which only the app can read.
    }
  }
  if (/^https?:/.test(url)) {
    const response = await page
      .context()
      .request.get(url)
      .catch(() => undefined)
    if (response?.ok()) {
      return { body: await response.body(), type: response.headers()["content-type"] }
    }
  }
  const found = await page
    .evaluate(async (address) => {
      const response = await fetch(address)
      if (!response.ok) return undefined
      const reader = new FileReader()
      reader.readAsDataURL(await response.blob())
      await new Promise((resolve) => (reader.onload = resolve))
      return reader.result
    }, url)
    .catch(() => undefined)
  const [, type, base64] = /^data:(.*?);base64,(.*)$/s.exec(found ?? "") ?? []
  return base64 && { body: Buffer.from(base64, "base64"), type }
}

/** The styles of one stylesheet, with its imports, fonts and images saved. */
async function sheetText(page, { href, media, text }, warnings) {
  let css = text ?? (await download(page, href))?.body.toString("utf8")
  if (css === undefined) {
    warnings.push(`could not read the styles in ${href}`)
    return ""
  }

  let imports = ""
  for (const [rule, , , url, condition] of css.matchAll(
    /@import\s+(url\()?(["']?)([^"')]+)\2\)?([^;]*);/g
  )) {
    css = css.replace(rule, "")
    const imported = await sheetText(page, { href: new URL(url, href).href }, warnings)
    const layer = /layer(?:\((.*?)\))?/.exec(condition)
    const query = condition.replace(/layer(\(.*?\))?/, "").trim()
    let wrapped = layer ? `@layer ${layer[1] ?? ""} {\n${imported}\n}` : imported
    if (query) wrapped = `@media ${query} {\n${wrapped}\n}`
    imports += `${wrapped}\n`
  }

  const urls = new Set(
    [...css.matchAll(/url\((["']?)(.*?)\1\)/g)].map((match) => match[2])
  )
  for (const url of urls) {
    if (/^(data:|#|$)/.test(url)) continue
    const saved = await saveAsset(page, new URL(url, href).href)
    if (saved) {
      css = css
        .replaceAll(`url(${url})`, `url(${saved})`)
        .replaceAll(`url("${url}")`, `url(${saved})`)
        .replaceAll(`url('${url}')`, `url(${saved})`)
    }
  }
  css = imports + css.replace(/\/\*# sourceMappingURL.*?\*\//g, "")
  return media && media !== "all" ? `@media ${media} {\n${css}\n}` : css
}

/** A canvas, video or embedded page can't be copied, so this takes a picture. */
async function savePicture(page, id) {
  const element = page.locator(`[data-canvas-picture="${id}"]`)
  const undo = await addStyles(
    page,
    `* { visibility: hidden !important; transition: none !important }
     html, body { background: transparent !important }
     [data-canvas-picture="${id}"] { visibility: visible !important }`
  )
  try {
    const picture = await element.screenshot({ omitBackground: true, timeout: 5000 })
    return saveFile(picture, ".png")
  } finally {
    await undo()
  }
}

function saveFile(content, extension) {
  const hash = createHash("sha256").update(content).digest("hex").slice(0, 12)
  writeFileSync(path.join(assetsDir, hash + extension), content)
  return `/assets/${hash}${extension}`
}

async function launchChrome() {
  const { chromium } = playwright
  return chromium
    .launch({ channel: "chrome" })
    .catch(() => chromium.launch())
    .catch(() =>
      fail("No browser found. Install Google Chrome, or run: npx playwright-core install chromium")
    )
}

/** Uses the project's own Playwright, or a copy kept outside the project. */
function loadPlaywright() {
  const cache = path.join(homedir(), ".cache/design-canvas")
  for (const folder of [canvasDir, process.cwd(), cache]) {
    const require = createRequire(path.join(folder, "index.js"))
    for (const name of ["playwright-core", "playwright", "@playwright/test"]) {
      try {
        return require(name)
      } catch {
        // Try the next one.
      }
    }
  }
  return fail(
    `Playwright is missing. Install it outside the project:\n  npm install --prefix "${cache}" playwright-core`
  )
}

function flat(file) {
  return file.replaceAll("/", "--")
}

function escapeText(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;")
}

function fail(message) {
  console.error(message)
  process.exit(1)
}
