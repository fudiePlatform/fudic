import { layout } from './_layout.mjs';
import { statics, startTag, escapeText, escapeAttr, jsonScript, STYLE_POLYFILL } from '@fudic/ssr';
import { render as renderAppBadge, tag as renderAppBadgeTag, css as renderAppBadgeCss } from './app-badge.mjs';
import { render as renderAppCard, tag as renderAppCardTag, css as renderAppCardCss } from './app-card.mjs';
import { render as renderAppButton, tag as renderAppButtonTag, css as renderAppButtonCss } from './app-button.mjs';

const COMPONENTS = [{ tag: renderAppBadgeTag, css: renderAppBadgeCss }, { tag: renderAppCardTag, css: renderAppCardCss }, { tag: renderAppButtonTag, css: renderAppButtonCss }];
const $S = statics("<h1>", "</h1>", " ", "</app-card> <!---->", " <p class=\"analytics\">", "</p> ");
const FUD_TREE = {"app-card":["app-button"]};
const FUD_AROUND = ["app-card"];

export async function page($w, data, io, $ioc, $props) {
  const $nonce = io.nonce ? ' nonce="' + io.nonce + '"' : '';
  await layout($w, data, io, {
    head() {
      let head = '';
      head += '<title>' + (escapeText(String((data.title) ?? ''))) + '</title>';
      // The style-adoption polyfill (SDD-18 §5) goes in <head>, live BEFORE the body streams,
      // so its observer adopts each host sheet as it arrives; the style modules follow it.
      head += '<script' + $nonce + '>' + STYLE_POLYFILL + '</script>';
      head += COMPONENTS.map(function (c) { return '<style type="module"' + $nonce + ' specifier="' + c.tag + '">' + c.css + '</style>'; }).join('');
      return head;
    },
    runtime($inline) {
      return io.head($inline, true, false);
    },
    open($w, $body) {
      $w.start($body);
    },
    body($w) {
      $w.s($S[0]);
      $w.text(String((data.title) ?? ''));
      $w.s($S[1]);
      for (const post of data.posts) {
        $w.s($S[2]);
        const $h0 = startTag("app-card");
        $h0.set('data-fud-id', String($w.claim()));
        $h0.set('data-fud-adopt', "app-card");
        renderAppCard($w, $h0, { "title": (post.title), "variant": "default" }, $ioc);
        $w.text(String((post.summary) ?? ''));
        $w.s($S[3]);
      }
    },
    section(name, $w) {
      if (name === "scripts") {
        $w.s($S[4]);
        $w.text(String((data.title) ?? ''));
        $w.s($S[5]);
      }
    },
    close($w) {
      const $state = $w.hydrationState();
      if ($state.offsets.length > 1) {
        $w.raw(jsonScript('fud-state', [$state.offsets, $state.data]));
        $w.raw(jsonScript('fud-tree', FUD_TREE));
        $w.raw(jsonScript('fud-around', FUD_AROUND));
      }
    },
  }, $ioc, $props);
}