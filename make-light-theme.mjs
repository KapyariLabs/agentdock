// Builds desktop/app-light.css from desktop/app.css: every colour in the dark design gets its light twin,
// so a new rule in app.css is covered just by running this again:  node make-light-theme.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(here, 'desktop', 'app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const P = 'html[data-theme="light"]';
const COLOR_PROPS = /^(--[\w-]+|color|background(-color|-image)?|border(-(top|right|bottom|left))?(-color)?|box-shadow|outline(-color)?|fill|stroke|text-decoration(-color)?|caret-color|text-shadow|accent-color|column-rule)$/;
// Avatars, brand logos and the splash keep their own colours.
const SKIP_SEL = /(^|[\s,])(\.av\b|\.plogo|\.splash|\.sp-|\.sw\b|\.pj-mark|\.mtile|#pv-frame|\.fv-img|\.native)/;

// ---------- colour maths ----------
function parseHex(h) {
  h = h.slice(1);
  if (h.length === 3 || h.length === 4) h = h.split('').map((c) => c + c).join('');
  const n = (i) => parseInt(h.slice(i, i + 2), 16);
  return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
}
function toHsl({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return { h: 0, s: 0, l };
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h / 6, s, l };
}
function fromHsl({ h, s, l }) {
  if (!s) { const v = Math.round(l * 255); return { r: v, g: v, b: v }; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return { r: Math.round(f(h + 1 / 3) * 255), g: Math.round(f(h) * 255), b: Math.round(f(h - 1 / 3) * 255) };
}
const hex2 = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
function toHex({ r, g, b }, a) { return '#' + hex2(r) + hex2(g) + hex2(b) + (a < 1 ? hex2(a * 255) : ''); }

function lightOf(hex, prop) {
  const c = parseHex(hex);
  const hsl = toHsl(c);
  const shadow = prop === 'box-shadow' || prop === 'text-shadow';
  // Black used for shadows and dimming: keep black, much softer.
  if (c.r < 8 && c.g < 8 && c.b < 8 && c.a < 1) return toHex({ r: 0, g: 0, b: 0 }, Math.max(0.04, c.a * (shadow ? 0.32 : 0.4)));
  const chroma = (Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b)) / 255;
  if (chroma < 0.07 || hsl.s < 0.12) {
    // Greys: flip light and dark. Faint white overlays become faint black overlays.
    if (c.a < 1 && hsl.l > 0.85) return toHex({ r: 10, g: 10, b: 20 }, Math.min(1, c.a * 0.9));
    let l = 1 - hsl.l;
    if (hsl.l < 0.06) l = 0.985 - hsl.l * 0.6;           // page backgrounds: soft white, keep their order
    else if (hsl.l < 0.16) l = 1.0 - hsl.l * 0.55;        // raised surfaces: white to light grey
    else if (hsl.l > 0.85) l = 0.1 + (1 - hsl.l) * 0.6;   // main text: near black
    else if (hsl.l > 0.45) l = 0.62 - (hsl.l - 0.45) * 0.9; // secondary text stays readable
    return toHex(fromHsl({ h: hsl.h, s: hsl.s * 0.8, l }), c.a);
  }
  // Colours: light tints used as text get deeper; deep fills get pale.
  let l = hsl.l;
  if (c.a < 0.5) return toHex(fromHsl({ h: hsl.h, s: hsl.s, l: Math.min(l, 0.5) }), Math.min(1, c.a * 1.6));
  if (hsl.l > 0.5) l = 0.27 + (1 - hsl.l) * 0.35;
  else if (hsl.l < 0.3) l = 0.93 - hsl.l * 0.4;
  return toHex(fromHsl({ h: hsl.h, s: Math.min(1, hsl.s * 1.05), l }), c.a);
}
const NAMED = { '#fff': '#ffffff', white: '#ffffff', black: '#000000', '#000': '#000000' };
function mapValue(v, prop) {
  let out = v.replace(/#[0-9a-fA-F]{3,8}\b/g, (h) => ([3, 4, 6, 8].includes(h.length - 1) ? lightOf(h, prop) : h));
  out = out.replace(/(^|[\s,(])(white|black)(?=$|[\s,)])/g, (m, a, w) => a + lightOf(NAMED[w], prop));
  return out;
}

// ---------- walk the stylesheet ----------
function rules(css) {
  const out = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open < 0) break;
    const head = css.slice(i, open).trim();
    let depth = 1, j = open + 1;
    while (j < css.length && depth) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; j++; }
    const body = css.slice(open + 1, j - 1);
    out.push({ head, body });
    i = j;
  }
  return out;
}
function prefix(sel) {
  return sel.split(',').map((s) => {
    s = s.trim();
    if (!s) return s;
    if (s === ':root' || s === 'html') return P;
    if (s.startsWith('html')) return P + s.slice(4);
    return P + ' ' + s;
  }).join(', ');
}
function convert(css, media = '') {
  let out = '';
  for (const { head, body } of rules(css)) {
    if (head.startsWith('@keyframes') || head.startsWith('@font-face')) continue;
    if (head.startsWith('@media')) {
      if (/print|reduced-motion/.test(head)) continue;
      const inner = convert(body, head);
      if (inner) out += `${head} {\n${inner}}\n`;
      continue;
    }
    if (head.startsWith('@')) continue;
    if (/less-motion/.test(head)) continue;
    const sels = head.split(',').map((s) => s.trim()).filter((s) => !SKIP_SEL.test(' ' + s));
    if (!sels.length) continue;
    const decls = [];
    for (const d of body.split(';')) {
      const k = d.indexOf(':');
      if (k < 0) continue;
      const prop = d.slice(0, k).trim(), val = d.slice(k + 1).trim();
      if (!COLOR_PROPS.test(prop)) continue;
      const nv = mapValue(val, prop);
      if (nv !== val) decls.push(`${prop}: ${nv}`);
    }
    if (decls.length) out += `${prefix(sels.join(', '))} { ${decls.join('; ')}; }\n`;
  }
  return out;
}

let css = `/* Made by make-light-theme.mjs from app.css. Don't edit by hand: change app.css and run the script again. */\n`;
css += `${P} { color-scheme: light; }\n`;
css += convert(src);
// Hand-tuned finishing touches the formula can't know about.
css += `
${P} .win button.close:hover { color: #fff; }
${P} .top { background: #f3f3f5; }
${P} .side { background: #f6f6f8; }
${P} .main, ${P} body, ${P} html { background: #fbfbfc; }
${P} .msg.user .ub { background: #ececf0; }
${P} .composer { background: #ffffffee; box-shadow: 0 0 0 1px #0000001a, 0 6px 24px #0000000d; }
${P} .menu, ${P} .ck-card, ${P} .findbar, ${P} .upbar { background: #fffffff7; }
${P} .dialog, ${P} .ksheet { background: #ffffff; }
${P} .modal { background: #1a1a2033; }
${P} .term, ${P} .run-out, ${P} .logs { background: #f7f7f9; color: #26262c; }
${P} .term .tc { color: #0b0b10; }
${P} .term .t-err, ${P} .lg.error .lg-m { color: #b91c1c; }
${P} .fv-body { background: #fbfbfc; }
${P} .code { color: #26262c; }
${P} .code .ln { color: #b0b2bc; }
${P} .btn { background: #18181b; color: #fafafa; }
${P} .btn:hover { background: #000; }
${P} .btn.ghost { background: none; color: #18181b; }
${P} .btn.ghost:hover { background: #0000000a; }
${P} .seg-row button.on, ${P} .menu .seg button.on, ${P} .days button.on { background: #18181b; color: #fafafa; }
${P} .sw-toggle { background: #d4d4d8; }
${P} .sw-toggle.on { background: #2563eb; }
${P} .gtabs { background: #f1f1f4; }
${P} .gtab.on { background: #fbfbfc; }
${P} .ck-l mark { background: #fde68a; color: #111; }
${P} ::highlight(find) { background-color: #fde68a; }
${P} ::highlight(find-on) { background-color: #f59e0b; color: #000; }
${P} .bgfield { opacity: .55; }
${P} .tile.speaking { background: color-mix(in srgb, var(--c) 8%, #fff); }
${P} .call-top { background: #f6f6f8e6; }
${P} ::-webkit-scrollbar-thumb { background-color: #0000001f; }
${P} ::-webkit-scrollbar-thumb:hover { background-color: #00000033; }
`;
fs.writeFileSync(path.join(here, 'desktop', 'app-light.css'), css);
console.log('app-light.css written:', css.split('\n').length, 'lines');
