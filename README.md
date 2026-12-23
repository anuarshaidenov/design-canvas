# Design canvas

A skill that gives your project a design canvas: one local page with every screen side by side, as plain HTML files in your repo. Design and compare there with your agent, and build in the app only what you pick.

- **Existing app:** your agent opens each screen in the running app, saves it as clean HTML, and compares every copy with the original.
- **Empty project:** your agent draws the first screens in a few directions, and you pick one before there is any app.

The canvas has its own small dev server, so it works next to any stack and never reaches production.

## Install

```sh
npx skills@latest add anuarshaidenov/design-canvas
```

Then ask your agent: "Add a design canvas to this project."

You need Node 22 or newer. Copying screens from an app also needs Google Chrome.

## Use

Start it with `npm run canvas` and open http://localhost:4400.

| To do this | Do this |
| --- | --- |
| Move | Scroll, drag, or use the arrow keys |
| Zoom | Pinch, Cmd-scroll, or press `+` and `-` |
| See everything | Press `1` |
| Go to a screen | Click its name, or double-click the screen |
| Open a screen in its own tab | Cmd-click its name |

Screens are the HTML files in `canvas/screens`. Each folder is a row, and the canvas updates as files change.

Copied screens are a snapshot. When the app changes, ask your agent to copy them again.
