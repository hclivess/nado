# The look: one sheet for every page

The website, the wallet, every app, the forum and the SDK wear one design from one file, `static/theme.css`. The picture
is an engraved banknote: ink-dark ground, one accent used solid, gold for money, a double-ruled frame round each panel,
guilloche line-work, and Commissioner as the typeface (SIL OFL, served by the node).

## Building a page

```html
<link rel="stylesheet" href="/static/theme.css">   <!-- before your own <style> -->
<body>
<div class="wrap">
  <header><span class="logo"><svg viewBox="0 0 48 48">…</svg></span><h1>NADO <span class="g">Yours</span></h1></header>
  <p class="sub">What the page does, in one line.</p>
  <div class="card"><h2>Title</h2> … <button class="accent">The one thing to do</button></div>
  <footer>…</footer>
</div>
```

Your `<style>` holds only what no other page has: a board, a chart, a world. The SDK (`static/nadodapp.js`) adds the
wallet button, the language picker and the links to the header, and links the sheet itself when a page has not.

| you need | use |
|---|---|
| a panel | `.card` with an `h2` |
| the main action, a plain one, a quiet one, a destructive one | `button.accent`, `button`, `button.ghost`, `button.danger` |
| a label and its value | `.kv` with `.k` |
| a state | `.pill`, `.chip`, `.b.ok`, `.b.pend` |
| an on/off setting | `<input type="checkbox" class="switch">` |
| a ranking | `table.score` |
| explanation under a control | `.hint` |

Colours are always variables, so all the themes a reader can pick in the wallet work on your page: `--bg`, `--elev`,
`--elev2`, `--border`, `--txt`, `--dim`, `--faint`, `--accent`, `--accent2`, and `--gold`, `--danger`, `--win`, `--lose`
for meaning. Type is `--sans` and `--mono`; corners are `--radius` and `--radius-s`.

## Rules the tests hold

- `tests/test_every_page_wears_the_one_shared_look.py`: no page restyles a shared part, names its own typeface, or leaves
  the sheet out. A real exception is declared there with its reason.
- `tests/test_themes.mjs`: every theme's text and buttons keep a measured contrast.
- `tests/test_game_header_wraps.py`: a phone's header is one row and fits.

A new shared part goes into `theme.css` the first time a second page needs it. Look at a page at 360 px and at desktop
width, in two themes and in Arabic, before it ships.

The website's pages (`website/*.html`, `<body class="site">`) and the forum use the same sheet from the node.
