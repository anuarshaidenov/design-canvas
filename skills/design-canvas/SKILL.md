---
name: design-canvas
description: Add a design canvas to a project, a local page that shows every screen side by side as plain HTML files, for designing before building. Use when the user wants a canvas or a place to design screens in code, wants an existing app's screens copied onto one, wants to replace Figma or Paper with files in the repo, or is starting a new product design-first.
---

# Design canvas

The canvas is a folder, `canvas/`, with its own small dev server at http://localhost:4400. It works beside any app, or with no app, and the app never loads it. Each screen is one HTML file in `canvas/screens`. New designs are drawn there first, and built in the app once the user picks them.

If the project already has a `canvas/` folder with a `screens` folder in it, go to [Screens](#screens) and do what the user asked.

## 1. Set up

1. Copy the `template` folder next to this file to `canvas/` in the project root.
2. Make it run:
   - **The project has a `package.json`:** add `vite` as a dev dependency if it's missing, in the version the framework already uses (`npm ls vite` or `pnpm why vite`), because a different one can break the app's build. Add the script `"canvas": "vite --config canvas/vite.config.mjs"`. Use the project's own package manager.
   - **It doesn't:** create `canvas/package.json` with `"private": true`, `"type": "module"` and the script `"canvas": "vite"`, and install `vite` there. Make sure Git ignores `canvas/node_modules`. The command from the project root is then `npm --prefix canvas run canvas`.
3. Connect the project's styles: follow [references/styles.md](references/styles.md), or step 2 of [references/new-project.md](references/new-project.md) when there are none yet.
4. Start the canvas in the background, and use the address it prints. When 4400 is busy, usually with another project's canvas, set a free `port` in `canvas/vite.config.mjs` so the address stays the same.

Done when a throwaway screen looks right in a screenshot: one that uses the project's heading font, main color and a spacing class, or in an empty project any Tailwind class. Then delete that screen.

For screenshots, use the browser tool you have. Without one, use Playwright with the `chrome` channel, installed outside the project with `npm install --prefix ~/.cache/design-canvas playwright-core`.

## 2. Fill it

- **The project has screens:** copy them from the running app with [references/capture.md](references/capture.md).
- **The project is empty:** agree on a direction and draw the first screens with [references/new-project.md](references/new-project.md).

## 3. Hand over

1. Add this to the project's `AGENTS.md` or `CLAUDE.md`, whichever holds its instructions, with the real command and address. Create `AGENTS.md` if there is neither.

   ```md
   - The design lives in `canvas/screens`, as one HTML file per screen. Run `<command>` and open <address> to see them all. Draw new screens and experiments there first, and only build them in the app once they are picked.
   - To add a screen, add an HTML file with a `<title>`, `<meta name="viewport" content="width=390, height=844" />` for its size, and then its content. Each folder in `canvas/screens` is a row, and a folder inside a row is a group at its end. Files and folders sort by name.
   - Screens copied from the app don't change when the app does. Never import anything from `canvas/` in the app.
   ```

2. Run the project's own checks and its production build. Have formatters, linters and type checkers skip `canvas/` where they complain about it.
3. Leave the canvas running, and tell the user its address, the command that starts it, which screens are on it, and which ones you couldn't copy and why.

## Screens

```html
<title>Player 1 Join</title>
<meta name="viewport" content="width=390, height=844" />

<div class="flex h-dvh flex-col">…</div>
```

- This is the whole file. Keep the title to two or three words: it is the screen's name on the canvas, and long ones are cut off. The canvas adds the rest of the page and `canvas.css`.
- `2-player/1-join.html` is the first screen in the second row. `2-player/9-errors/1-full.html` starts a group at the end of that row. Put versions of the same screen in one folder, so they sit side by side.
- `width` and `height` set the size of the frame. Give a long page its full height, so nothing is cut off.
- A screen is shown in light mode. For dark mode, add `<meta name="prefers-color-scheme" content="dark" />`, plus the class or attribute the app uses, if any.
- Screens are for looking at: clicks and scrolling don't reach them on the canvas. Draw each state as its own file.
- Images go in `canvas/assets` and are used as `/assets/name.png`. Files in the project's `public` folder work too.
- See one screen on its own at `/screens/2-player/1-join.html`. The canvas updates by itself when a file changes.
- To redesign a copied screen, copy its file and change the copy, so the user can compare the two.
