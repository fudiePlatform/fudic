# @fudic/ui

Fudic's component library: accessible components drawn with the tokens of your style guide.

```sh
pnpm add @fudic/ui
```

Link the ones a page uses. The build takes those and nothing else:

```html
<link rel="component" href="@fudic/ui/actions/fud-button.fud">

<fud-button .variant="secondary">Cancel</fud-button>
```

| Category | Components |
|---|---|
| `actions` | `fud-button`, `fud-submit`, `fud-reset`, `fud-link-button` |
| `feedback` | `fud-spinner` |
| `forms` | `fud-text-field`, `fud-textarea`, `fud-checkbox`, `fud-error`, `fud-switch`, `fud-summary` |
| `media` | `fud-icon` |
| `overlays` | `fud-dialog` |

Rest the pointer on a tag in the editor to read its props, slots, events and parts, or see each
component alive with them: at [fudic.dev/components](https://fudic.dev/components/), and in your
project at `/_guide`, which `fudic dev` serves with your own components too.

The ones in `forms` need `@fudic/forms`: `fudic add forms`. Give them a field of a form of fudic with
`control=`, or a `name` and use them in any `<form>`.

**Your style.** Every colour, space and radius is a token of [`@fudic/guide`](https://github.com/fudiePlatform/fudic/tree/main/packages/guide#readme):
change the token and the components follow, in light and dark. What a token does not reach has a
`part`: `fud-button::part(button) { … }`. The same thing has the same name in every component, so one
rule serves several: every field has `label`, `help` and `error`, and the ones you write in have `box`
and `input`. Your rule always wins over the component's.

**The JavaScript they need, and no more.** What HTML and CSS can do is done with them: a button, a link,
an icon and a spinner download nothing. A field does, because one inside a shadow root is not sent with
the form outside.

Why each rule is as it is: [How they are, and why](https://fudic.dev/components/design).

**Accessibility.** The components are native elements underneath (`<button>`, `<input>`,
`<dialog>`), so the keyboard, the focus and what a screen reader says are the browser's own.
Texts a component writes by itself, such as the name of a dialog's close button, are props: pass
them in the language of your page.
