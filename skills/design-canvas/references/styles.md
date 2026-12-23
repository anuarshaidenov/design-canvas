# Connect the project's styles

`canvas/canvas.css` is loaded by every screen. Import the project's own stylesheets there, so a design uses the same colors, fonts and classes as the app. Paths are relative to `canvas/`.

Find every global stylesheet, not only the main one. Search the code for CSS imports: components often import their own file, and fonts are often imported in the entry file (`@fontsource/…`). Import them all.

## Tailwind 4

```css
@import "../src/styles.css";
@source "./screens";
```

Vite needs a Tailwind plugin. If the project has a PostCSS config with `@tailwindcss/postcss`, the canvas finds it by itself. Otherwise add `@tailwindcss/vite` to the plugins in `canvas/vite.config.mjs`, and install it if it's missing.

By default the app's own Tailwind reads the whole project, so classes used only on the canvas would end up in the production CSS. In the app's stylesheet, limit it to the folders that hold the app's code: `@import "tailwindcss" source("./");`, with a path relative to that stylesheet. Use this and not `@source not "../canvas"`, which would hide the screens from the canvas too. Check that every folder with classes in it is still covered, and add an `@source` for each one outside that path.

## Tailwind 3

The app's `content` setting doesn't cover `canvas/`, which keeps production clean. Give the canvas its own config, `canvas/tailwind.config.mjs`, with the app's config in `presets` and `content` set to the screens as an absolute path. Then set `css.postcss` in `canvas/vite.config.mjs` to `{ plugins: [tailwindcss({ config: "<absolute path>" })] }`.

## Plain CSS and Sass

Import the CSS files. For Sass, import the compiled CSS, or use `css: true` as below.

## CSS modules, scoped styles, styled-components, Emotion, `next/font`

Scoped styles are the `<style>` blocks in Astro, Vue and Svelte components. These class and font names only exist in the running app. Import what is global, and use `css: true` when you [capture](capture.md): each copied screen then keeps the exact styles the app had. New screens on the canvas can use the app's CSS variables and their own `<style>`.

## Fonts

Fonts from `node_modules` load through the import. Fonts from a `<link>` in the app's HTML, such as Google Fonts, need an `@import url("…")` as the first line of `canvas.css`. It does nothing anywhere else, including in a file that `canvas.css` imports. A theme can keep its fonts in classes only: with `@theme inline` in Tailwind 4, `var(--font-heading)` doesn't exist, so use the `font-heading` class.
