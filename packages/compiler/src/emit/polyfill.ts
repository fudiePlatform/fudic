/**
 * What the style-adoption polyfill needs from the page's CSP (SDD-84 §3.4). The polyfill itself
 * is `@fudic/ssr`'s, which writes it into every `<head>` (SDD-95 §4.8): the compiler only names
 * it, and declares here what writing it inline asks of the response.
 *
 * It is an inline `<script>`, so the nonce of the response. The day a browser floor adopts sheets
 * without it and the emit stops writing it, this list goes with it and `{nonce}` stops being
 * needed for it. Structurally a `CspNeed` of `@fudic/config`.
 */
export const POLYFILL_NEEDS: readonly { readonly loads: 'inline-script'; readonly piece: string }[] = [
  { loads: 'inline-script', piece: 'the style polyfill' },
];
