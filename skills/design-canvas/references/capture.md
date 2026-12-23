# Copy screens from a running app

`scripts/capture.mjs` opens each screen in the real app, saves what the browser shows as clean HTML, and compares that copy with the original.

## 1. Choose the screens

List what the app has from its routes and code: pages, and the states that look different (empty, error, open dialog, each step of a flow). Show the user the list, grouped the way it would sit on the canvas, with the sizes you plan to use, and mark the ones that are hard to reach. Let them choose before you capture.

## 2. Run the app with test data

Copying needs the app running. If the project's instructions say agents must not run it, ask the user first.

Copies end up in the repo, with every name, email and amount that was on the screen. Use seeded or made-up data and a test account, and never the user's real data or production. If the app has a database, a data folder or a single running instance that the user depends on, start a separate one. Ask the user when you can't find a safe way in.

## 3. Write the plan

Save it as `canvas/plan.mjs`, so the screens can be copied again later. Read passwords from environment variables.

```js
const app = "http://localhost:3000"

export default {
  viewport: { width: 1440, height: 900 },
  css: false, // true: also save the app's CSS, see styles.md
  async setup(page) {
    // Runs once, before the screens. They share its cookies and storage.
    await page.goto(`${app}/login`)
    await page.getByLabel("Email").fill("test@example.com")
    await page.getByLabel("Password").fill(process.env.TEST_PASSWORD)
    await page.getByRole("button", { name: "Log in" }).click()
    await page.waitForURL("**/dashboard")
  },
  screens: [
    { file: "1-start/1-home", name: "Home", url: app, full: true },
    { file: "1-start/2-home-phone", name: "Home phone", url: app, viewport: { width: 390, height: 844 } },
    {
      file: "2-projects/2-new",
      name: "New project",
      url: `${app}/projects`,
      before: (page) => page.getByRole("button", { name: "New" }).click(),
    },
  ],
}
```

`page` is a Playwright page. Every option can be set for the whole plan or for one screen:

| Option | What it does |
| --- | --- |
| `viewport` | Size of the window. The default is 1440 × 900. |
| `full` | Copies the whole page, not only the part in view. For a very long page, such as documentation, leave it off: the canvas has to zoom so far out that nothing can be read. An app that scrolls inside a panel needs a taller `viewport` instead. |
| `before` | Steps after the page loads, to reach a state. |
| `css` | Saves the app's own CSS with the screen. |
| `remove` | A list of selectors to leave out, such as a cookie banner. |

For the whole plan only: `colorScheme` (`"light"` or `"dark"`), `canvasUrl` when the canvas isn't on port 4400, and `open`.

Pages open four at a time and don't wait for each other, so each screen has to reach its state from its own `url`. To mock data or block a request, call `page.context().route(…)` in `setup`: `before` runs after the page has loaded.

`open` is for apps that aren't websites. It returns the page to use, and `close` ends it. All screens then share that one window, in order. For Electron:

```js
async open({ _electron }) {
  electron = await _electron.launch({ executablePath, args: [appFolder, `--user-data-dir=${newFolder}`] })
  return electron.firstWindow()
},
close: () => electron.close(),
```

## 4. Capture and compare

With the app and the canvas both running:

```sh
node <this skill>/scripts/capture.mjs canvas/plan.mjs
```

It uses Google Chrome, and says what to install if Playwright is missing. `--only <text>` captures the screens whose file name contains that text. `--force` replaces screens that exist, including any redesign made in those files.

Each line shows how much of the copy differs, and a picture with the original, the copy and the differences in red. **Look at the picture of every screen**, because a missing icon is a tiny percentage. Check that the original on the left is right too: if it was captured half loaded, the copy matches it perfectly. Under 1% is normally only the edges of text. Fix the cause in the styles or the plan and capture again, rather than editing the copies by hand.

| What you see | Usual cause |
| --- | --- |
| Icons too large, spacing or a few styles missing | A stylesheet that isn't in `canvas.css`, or CSS modules or scoped styles: use `css: true` |
| Wrong font | The font isn't loaded in `canvas.css` |
| A tooltip or a hover style | The mouse is over something: end `before` with `page.mouse.move(0, 0)` |
| Everything is right but shifted | A scrollbar, or something that was removed from the page |
| The content is different | An animation, a random value or the time of day: wait for a fixed state in `before` |
| Skeletons or a spinner | Wait for the content in `before` |

Canvases, videos and embedded pages are saved as pictures. Focus rings and scroll positions aren't kept, and the script tells you where that happens.

Done when every chosen screen is on the canvas with only text edges in red, or is on the list of exceptions you give the user, with the reason. Then open the canvas itself and check the rows and their order.
