# @shop/brand

The workspace's brand: its favicon, its font and its tokens, which every layout links by package name,
and the pieces of the style guide the workspace makes its own, in `src/guide/`.

- `src/favicon.svg`: the favicon. Change the file to change it.
- `src/fonts.css` and `src/fonts/`: the font. To drop it, delete both and their two links in each layout: the preload and the stylesheet.
- `src/tokens.css`: the colours, fonts and shapes of the brand, over the guide's of the same name.
- `src/guide/`: `fudic guide eject <piece>` copies a piece of `@fudic/guide` here; it replaces
  the package's file in every app and library of the workspace.
