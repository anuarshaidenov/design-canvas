# Start from an empty project

1. **Learn what it is.** You need the product in a sentence, who uses it, on which device, and the one thing people do most. Take what the user already said, and ask for the rest in one go.
2. **Set the ground.** Use Tailwind 4 unless the user prefers something else: install `tailwindcss` and `@tailwindcss/vite` next to `vite`, and add the plugin in `canvas/vite.config.mjs`. Put the colors and fonts in `canvas/theme.css`, and import it in `canvas.css`:

   ```css
   @import "tailwindcss" source("./screens");
   @import "./theme.css";
   ```

   Install fonts from Fontsource next to `vite` and import them in `theme.css`, or load them from Google Fonts on the first line of `canvas.css`. When the app exists, `theme.css` moves into it, and `canvas.css` imports it from there.
3. **Show directions.** Draw the most important screen in three directions that differ in layout, type and mood, not only in color. Use real words and believable data. Put them in `screens/0-directions/`, each with its own colors in a `<style>` and its own fonts in a `<link>`, and ask the user to pick one or mix them.
4. **Draw the flow.** Turn the pick into `theme.css`, then draw the main flow from start to finish, one row per part of the product, using only the colors and fonts from the theme. Then add the states people really hit, such as empty, loading, error and full, as a group at the end of their row. Keep the other directions until the user says they can go.

Look at every screen in a screenshot before you show it. Done when the main flow is on the canvas from the first screen to the last, and the user has seen it.
