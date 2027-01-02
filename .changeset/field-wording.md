---
"@fudic/forms": patch
---

A component of a form used without `control=` says what is wrong with its field in the language of the page, with no code. Write the words on the element of its message, one attribute per flaw, by the name `validity` gives it: `<p id="wrong" error=@ctrl data-value-missing=@t("Fill in this field.")></p>`. For a flaw with none, the browser says it in its own language. The element also has `form`, as a native field.

What your page says is wrong, such as what its server answered, goes in the same element: `<p error=@ctrl>@error</p>`. It goes away as soon as the field is edited, and it counts again when the form is sent.

When a form is sent and the page marks a field as wrong with `aria-invalid`, because the server said so, the focus goes to the first one, unless the user has gone somewhere else meanwhile.
