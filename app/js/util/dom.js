export function h(tag, className, parent) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (parent) parent.appendChild(el);
  return el;
}

// Skip DOM writes when nothing changed; text and style writes are what
// invalidate paint on recycled nodes.
// Text for markup (innerHTML, an attribute in double quotes).
export const escapeHtml = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// A line of facts ("2019  ·  PG-13  ·  2h 4m") with its age rating in a
// small dark box, as Plex draws it. rating: the fact that is one.
export function setMeta(el, line, rating) {
  line = line == null ? '' : String(line);
  const parts = rating ? line.split('  ·  ') : [];
  const at = parts.indexOf(String(rating));
  if (at < 0) { setText(el, line); return; }
  const key = '\u0001' + line + '\u0001' + rating;
  if (el._text === key) return;
  el._text = key;
  el.textContent = '';
  const before = parts.slice(0, at).join('  ·  ');
  const after = parts.slice(at + 1).join('  ·  ');
  if (before) el.appendChild(document.createTextNode(before + '  ·  '));
  h('span', 'age-rating', el).textContent = rating;
  if (after) el.appendChild(document.createTextNode('  ·  ' + after));
}

export function setText(el, value) {
  value = value == null ? '' : String(value);
  if (el._text !== value) {
    el._text = value;
    el.textContent = value;
  }
}

export function setTransform(el, value) {
  if (el._tf !== value) {
    el._tf = value;
    el.style.transform = value;
  }
}

// Shrink a one-line (nowrap) title until it fits its box, between max and
// min px. One measurement: text width scales with font size.
export function fitText(el, max, min) {
  el.style.fontSize = max + 'px';
  const room = el.clientWidth;
  const need = el.scrollWidth;
  if (!room || need <= room) return;
  el.style.fontSize = Math.max(min, Math.floor(max * room / need)) + 'px';
}

// Is a one-line text cut off (drawn with its "…")? Measured exactly: a
// title 0.4 px too wide rounds to a scrollWidth that seems to fit.
export function overflows(el) {
  const range = document.createRange();
  range.selectNodeContents(el);
  return range.getBoundingClientRect().width > el.getBoundingClientRect().width + 0.25;
}

// Where a long title splits into its main part and the rest: the first
// ": " or spaced dash (" - ", " – ", " — "), with words on both sides.
// [main, rest], or null when there's nowhere to split.
export function titleParts(t) {
  const s = String(t || '');
  const m = /(: | [-–—] )/.exec(s);
  if (!m || m.index < 3 || s.length - m.index - m[0].length < 5) return null;
  return [s.slice(0, m.index), s.slice(m.index + m[0].length)];
}

// The main part of a long title (for one-line places it doesn't fit); the
// whole title when it has no split.
export function mainTitle(t) {
  const p = titleParts(t);
  return p ? p[0] : String(t || '');
}

// A title page's title: shrunk to fit as fitText. One that still doesn't
// fit splits (titleParts), the rest on a smaller line under it
// (.title-rest); one with nowhere to split wraps onto a second line
// (.title-wrap), then ends in "…".
export function fitTitle(el, max, min) {
  const full = el._text != null ? el._text : el.textContent;
  if (el._split) { el.textContent = full; el._split = false; }
  el.classList.remove('title-wrap', 'title-clamp');
  fitText(el, max, min);
  if (!overflows(el)) return;
  const parts = titleParts(full);
  if (!parts) {
    // Two lines: as big as about twice the width allows (some slack for
    // where the line breaks), never under min.
    el.style.fontSize = max + 'px';
    const range = document.createRange();
    range.selectNodeContents(el);
    const need = range.getBoundingClientRect().width;
    const room = el.getBoundingClientRect().width;
    let size = Math.max(min, Math.min(max, Math.floor(max * 1.8 * room / need)));
    // Lines break at words: smaller until all of it fits in two (else "…" at
    // min). Measured unclamped, as the clamp hides what's past line two.
    el.style.whiteSpace = 'normal';
    const lines = () => el.getBoundingClientRect().height / (parseFloat(getComputedStyle(el).lineHeight) || size * 1.1);
    el.style.fontSize = size + 'px';
    while (size > min && lines() > 2.2) {
      size = Math.max(min, size - 3);
      el.style.fontSize = size + 'px';
    }
    el.style.whiteSpace = '';
    el.classList.add('title-wrap');
    // Too long for two lines even at min: cut after the second, with "…".
    if (lines() > 2.2) el.classList.add('title-clamp');
    return;
  }
  el.textContent = parts[0];
  el._split = true;
  fitText(el, max, min);
  const rest = document.createElement('div');
  rest.className = 'title-rest';
  rest.textContent = parts[1];
  el.appendChild(rest);
}

export function show(el, visible) {
  const v = visible ? '' : 'none';
  if (el._disp !== v) {
    el._disp = v;
    el.style.display = v;
  }
}

export function toggleClass(el, name, on) {
  if (el.classList.contains(name) !== !!on) el.classList.toggle(name, !!on);
}
