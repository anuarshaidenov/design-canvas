const gap = 80
/** Large screens are seen from further away, and their names need more room. */
let rowGap = 200
/** Sets a subfolder apart from the rest of its row. */
const groupGap = 400
const minZoom = 0.02
const maxZoom = 4

const viewport = document.querySelector("#viewport")
const world = document.querySelector("#world")
const zoomReset = document.querySelector("#zoom-reset")
const empty = document.querySelector("#empty")

/** The screens and their places, in canvas pixels. */
let placed = []
const frames = new Map()

/* Where we are looking. It survives a reload, so you don't lose your place. */

const saved = sessionStorage.getItem("canvas-view")
let view = saved ? JSON.parse(saved) : { x: 0, y: 0, zoom: 1 }

function setView(next) {
  view = next
  world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.zoom})`
  world.style.setProperty("--zoom", String(view.zoom))
  // Zoomed out this far, the names no longer fit between the rows.
  world.toggleAttribute("data-far", view.zoom * rowGap < 24)
  zoomReset.textContent = `${Math.round(view.zoom * 100)}%`
  if (placed.length > 0) {
    sessionStorage.setItem("canvas-view", JSON.stringify(view))
  }
}

/** Zooms while the point at `x`, `y` in the window stays where it is. */
function zoomTo(zoom, x = innerWidth / 2, y = innerHeight / 2) {
  const next = Math.min(maxZoom, Math.max(minZoom, zoom))
  const ratio = next / view.zoom
  setView({
    x: x - (x - view.x) * ratio,
    y: y - (y - view.y) * ratio,
    zoom: next,
  })
}

/** Centers an area of the canvas, as large as the window allows. */
function show(area) {
  const margin = 64
  const zoom = Math.min(
    (innerWidth - margin * 2) / area.width,
    (innerHeight - margin * 2) / area.height,
    1
  )
  setView({
    x: (innerWidth - area.width * zoom) / 2 - area.x * zoom,
    y: (innerHeight - area.height * zoom) / 2 - area.y * zoom,
    zoom,
  })
}

function showAll() {
  if (placed.length === 0) return
  show({
    x: 0,
    y: 0,
    width: Math.max(...placed.map((screen) => screen.x + screen.width)),
    height: Math.max(...placed.map((screen) => screen.y + screen.height)),
  })
}

/* The screens */

/** Each folder is a row. A folder inside it is a group at the end of the row. */
function place(screens) {
  const result = []
  rowGap = Math.max(200, ...screens.map((screen) => screen.width * 0.25))
  let x = 0
  let y = 0
  let rowHeight = 0
  let previous

  for (const screen of screens) {
    const folders = screen.path.split("/").slice(0, -1)
    if (previous && folders[0] !== previous[0]) {
      x = 0
      y += rowHeight + rowGap
      rowHeight = 0
    } else if (previous && folders.join("/") !== previous.join("/")) {
      x += groupGap - gap
    }
    result.push({ ...screen, x, y })
    x += screen.width + gap
    rowHeight = Math.max(rowHeight, screen.height)
    previous = folders
  }
  return result
}

function createFrame(path) {
  const url = `/screens/${path}`
  const frame = document.createElement("div")
  frame.className = "frame"

  const label = document.createElement("a")
  label.href = url
  label.title = `canvas/screens/${path}`
  label.draggable = false
  const showFrame = () => show(placed.find((item) => item.path === path))
  label.addEventListener("click", (event) => {
    // Cmd-click still opens the screen in its own tab.
    if (event.metaKey || event.ctrlKey) return
    event.preventDefault()
    showFrame()
  })
  // Not on focus, which also fires when you come back to this browser tab.
  label.addEventListener("keyup", (event) => {
    if (event.key === "Tab") showFrame()
  })

  const page = document.createElement("iframe")
  page.src = url
  page.inert = true

  frame.appendChild(label)
  frame.appendChild(page)
  world.appendChild(frame)
  return frame
}

async function load() {
  const response = await fetch("/screens.json")
  const wasEmpty = placed.length === 0
  placed = place(await response.json())
  if (wasEmpty && !saved) showAll()
  empty.hidden = placed.length > 0

  for (const [path, frame] of frames) {
    if (placed.some((screen) => screen.path === path)) continue
    frame.remove()
    frames.delete(path)
  }
  for (const screen of placed) {
    const frame = frames.get(screen.path) ?? createFrame(screen.path)
    frames.set(screen.path, frame)
    frame.style.left = `${screen.x}px`
    frame.style.top = `${screen.y}px`
    frame.style.width = `${screen.width}px`
    frame.style.height = `${screen.height}px`
    frame.querySelector("a").textContent = screen.name
    frame.querySelector("iframe").title = screen.name
  }
}

/* Input */

window.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault()
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1
    // A trackpad pinch arrives as a wheel event with Ctrl held.
    if (event.ctrlKey || event.metaKey) {
      const delta = Math.max(-50, Math.min(50, event.deltaY * unit))
      zoomTo(view.zoom * Math.exp(-delta * 0.01), event.clientX, event.clientY)
    } else {
      setView({
        ...view,
        x: view.x - event.deltaX * unit,
        y: view.y - event.deltaY * unit,
      })
    }
  },
  { passive: false }
)

viewport.addEventListener("pointerdown", (event) => {
  if (event.target instanceof HTMLAnchorElement || event.button > 1) return
  event.preventDefault()
  viewport.setPointerCapture(event.pointerId)
})
viewport.addEventListener("pointermove", (event) => {
  if (!viewport.hasPointerCapture(event.pointerId)) return
  setView({
    ...view,
    x: view.x + event.movementX,
    y: view.y + event.movementY,
  })
})

viewport.addEventListener("dblclick", (event) => {
  const x = (event.clientX - view.x) / view.zoom
  const y = (event.clientY - view.y) / view.zoom
  const screen = placed.find(
    (item) =>
      x >= item.x &&
      x <= item.x + item.width &&
      y >= item.y &&
      y <= item.y + item.height
  )
  if (screen) show(screen)
})

const zoomIn = () => zoomTo(view.zoom * 1.25)
const zoomOut = () => zoomTo(view.zoom / 1.25)
const zoomActual = () => zoomTo(1)

const pan = (x, y) => () =>
  setView({ ...view, x: view.x + x, y: view.y + y })

const shortcuts = {
  Equal: zoomIn,
  Minus: zoomOut,
  Digit0: zoomActual,
  Digit1: showAll,
  ArrowLeft: pan(100, 0),
  ArrowRight: pan(-100, 0),
  ArrowUp: pan(0, 100),
  ArrowDown: pan(0, -100),
}

window.addEventListener("keydown", (event) => {
  // Cmd+1 switches browser tabs, and Cmd+arrow goes back.
  const zooms = ["Equal", "Minus", "Digit0"].includes(event.code)
  const run = shortcuts[event.code]
  if (!run || event.altKey) return
  if ((event.metaKey || event.ctrlKey) && !zooms) return
  event.preventDefault()
  run()
})

document.querySelector("#zoom-in").addEventListener("click", zoomIn)
document.querySelector("#zoom-out").addEventListener("click", zoomOut)
document.querySelector("#zoom-fit").addEventListener("click", showAll)
zoomReset.addEventListener("click", zoomActual)

/* Live updates */

const changes = new EventSource("/changes")
changes.addEventListener("message", async ({ data }) => {
  await load()
  for (const [path, frame] of frames) {
    if (data === "*" || data === path) {
      frame.querySelector("iframe").contentWindow.location.reload()
    }
  }
})

setView(view)
await load()
