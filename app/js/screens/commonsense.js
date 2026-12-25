// "Common Sense Media says": what its reviewers make of a title, from the
// title's plex.tv record. Opened from the age chip beside a title page's
// ratings. The age it recommends, its stars and one line; then a row for
// each part of the review, read whole on OK (▲▼ scroll); and the ages its
// parents and kids would give it.
import { h, setTransform, toggleClass } from '../util/dom.js';
import { commonSense } from '../plex/discover.js';
import * as icons from '../ui/icons.js';

const stars = n => { n = Math.max(0, Math.min(5, Math.round(n || 0))); return '★'.repeat(n) + '☆'.repeat(5 - n); };
const DOTS = n => { n = Math.max(0, Math.min(5, Math.round(n || 0))); return '●'.repeat(n) + '○'.repeat(5 - n); };
// How much of it, in Common Sense Media's words for its dots.
const AMOUNT = ['none', 'very little', 'a little', 'some', 'a lot', 'a lot'];
const amount = n => AMOUNT[Math.max(0, Math.min(5, Math.round(n || 0)))];

export function CommonSenseScreen(item) {
  const el = h('div', 'screen csm-page');
  const head = h('div', 'csm-head', el);
  h('h1', 'csm-title', head).textContent = 'Common Sense Media says';
  h('div', 'csm-sub', head).textContent = item.type === 'episode' ? item.grandparentTitle || item.title || '' : item.title || '';
  // The first page: the verdict, a row for each part, what parents and kids say.
  const front = h('div', 'csm-front', el);
  const verdict = h('div', 'csm-verdict', front);
  const line = h('div', 'csm-line', front);
  const list = h('div', 'csm-rows', front);
  const says = h('div', 'csm-says', front);
  // A part: the parts as tabs (◀▶), and under them its topics (OK reads one
  // whole) or its text (▲▼ scroll).
  const part = h('div', 'csm-part hidden', el);
  const tabsEl = h('div', 'csm-tabs', part);
  const bodyEl = h('div', 'csm-body', part);
  const more = h('div', 'detail-more hidden', el);
  const moreBox = h('div', 'detail-more-box', more);
  const moreTitle = h('h2', 'detail-more-title', moreBox);
  const moreText = h('div', 'detail-more-text csm-text', moreBox);
  h('div', 'detail-more-hint', moreBox).textContent = '▲▼ Scroll · OK or Back to close';

  let alive = true;
  let rows = [];      // the parts: { label, topics? | text? | points?, el (front row), tab }
  let index = 0;      // the part focused on the front page, and shown
  let open = false;   // a part is showing
  let topicEls = [];  // its topic rows
  let topic = -1;     // the topic focused; -1: the tabs

  function renderFront() {
    rows.forEach((r, i) => toggleClass(r.el, 'focus', i === index));
    const r = rows[index];
    const over = r ? r.el.offsetTop + r.el.offsetHeight - list.clientHeight : 0;
    if (list.firstChild) setTransform(list.firstChild, 'translateY(' + -Math.max(0, over) + 'px)');
  }

  function renderPart() {
    rows.forEach((r, i) => {
      toggleClass(r.tab, 'current', i === index);
      toggleClass(r.tab, 'focus', i === index && topic < 0);
    });
    topicEls.forEach((t, i) => toggleClass(t, 'focus', i === topic));
    const t = topicEls[topic];
    const track = bodyEl.firstChild;
    if (track && topicEls.length) {
      const y = t ? Math.max(0, Math.min(t.offsetTop + t.offsetHeight / 2 - bodyEl.clientHeight / 2, track.offsetHeight - bodyEl.clientHeight)) : 0;
      setTransform(track, 'translateY(' + -Math.round(y) + 'px)');
    }
  }

  function showPart() {
    const r = rows[index];
    bodyEl.innerHTML = '';
    bodyEl.scrollTop = 0;
    topicEls = [];
    const track = h('div', r.topics ? 'csm-track' : 'csm-prose', bodyEl);
    if (r.topics) {
      r.topics.forEach(t => {
        const row = h('div', 'csm-topic', track);
        const text = h('div', 'csm-topic-main', row);
        h('div', 'csm-topic-head', text).textContent = t.label;
        h('div', 'csm-topic-text', text).textContent = t.text;
        const score = h('span', 'csm-score', row);
        h('span', 'csm-dots', score).textContent = DOTS(t.rating);
        h('span', 'csm-amount', score).textContent = amount(t.rating);
        h('i', '', row).innerHTML = icons.chevronRight;
        topicEls.push(row);
      });
    } else if (r.points) {
      r.points.forEach(p => { h('div', 'csm-point', track).textContent = p; });
    } else {
      // Is it any good?: the stars first, its reviewers', parents' and kids'.
      if (r.scores && r.scores.length) {
        const table = h('div', 'csm-scores', track);
        r.scores.forEach(([label, n]) => {
          const one = h('div', 'csm-score-row', table);
          h('span', '', one).textContent = label;
          h('span', 'csm-stars', one).textContent = stars(n);
        });
      }
      h('div', '', track).textContent = r.text;
    }
    topic = topicEls.length ? 0 : -1;
    renderPart();
  }

  function setOpen(on) {
    open = on;
    toggleClass(front, 'hidden', on);
    toggleClass(part, 'hidden', !on);
    if (on) showPart(); else renderFront();
  }

  function readTopic(t) {
    moreTitle.textContent = t.label;
    moreText.innerHTML = '';
    h('div', 'csm-dots csm-dots-big', moreText).textContent = DOTS(t.rating) + '   ' + amount(t.rating);
    h('div', '', moreText).textContent = t.text;
    moreText.scrollTop = 0;
    more.classList.remove('hidden');
  }

  function build(c) {
    verdict.innerHTML = '';
    if (c.age) {
      const age = h('span', 'csm-age', verdict);
      age.innerHTML = icons.commonSense;
      h('span', '', age).textContent = 'age ' + c.age + '+';
    }
    if (c.stars) h('span', 'csm-stars', verdict).textContent = stars(c.stars);
    line.textContent = c.line;
    rows = [
      c.concerns.length && { label: c.age ? 'Why age ' + c.age + '+?' : 'What\'s in it?', topics: c.concerns },
      c.parents && { label: 'Parents need to know', text: c.parents },
      c.good && { label: 'Is it any good?', text: c.good, scores: [
        c.stars && ['Our review', c.stars],
        c.parentsSay && ['Parents say (' + c.parentsSay.count + ')', c.parentsSay.stars],
        c.kidsSay && ['Kids say (' + c.kidsSay.count + ')', c.kidsSay.stars],
      ].filter(Boolean) },
      c.talk.length && { label: 'Talk to your kids about', points: c.talk },
      c.positives.length && { label: 'Any positive content?', topics: c.positives },
    ].filter(Boolean);
    list.innerHTML = '';
    tabsEl.innerHTML = '';
    const track = h('div', 'csm-track', list);
    rows.forEach(r => {
      r.el = h('div', 'csm-row', track);
      h('span', '', r.el).textContent = r.label;
      h('i', '', r.el).innerHTML = icons.chevronRight;
      r.tab = h('div', 'lib-tab', tabsEl);
      r.tab.textContent = r.label;
    });
    if (!rows.length) h('div', 'csm-none', track).textContent = 'Nothing more from Common Sense Media on this one.';
    says.innerHTML = '';
    [['Parents say', c.parentsSay, 'parents'], ['Kids say', c.kidsSay, 'kids']].forEach(([label, s, who]) => {
      if (!s) return;
      const one = h('div', 'csm-say', says);
      h('div', 'csm-say-head', one).textContent = label;
      const v = h('div', 'csm-say-age', one);
      h('span', '', v).textContent = 'age ' + s.age + '+';
      h('span', 'csm-stars', v).textContent = stars(s.stars);
      h('div', 'csm-say-n', one).textContent = 'Based on ' + s.count + ' ' + who + ' review' + (s.count === 1 ? '' : 's');
    });
    index = 0;
    renderFront();
  }

  line.textContent = 'Asking Plex…';
  commonSense(item).then(c => {
    if (!alive) return;
    if (c) build(c); else line.textContent = 'Couldn\'t get Common Sense Media\'s review.';
  });

  return {
    el,
    name: 'commonsense',
    onKey(action) {
      if (!more.classList.contains('hidden')) {
        if (action === 'up' || action === 'down') moreText.scrollTop += action === 'down' ? 156 : -156;
        if (action === 'back' || action === 'enter') more.classList.add('hidden');
        return true;
      }
      if (open) {
        if (action === 'back') { setOpen(false); return true; }
        if (action === 'left' || action === 'right') {
          const next = Math.max(0, Math.min(rows.length - 1, index + (action === 'right' ? 1 : -1)));
          if (next !== index) { index = next; showPart(); }
          return true;
        }
        if (topicEls.length) {
          if (action === 'up') { topic = Math.max(-1, topic - 1); renderPart(); }
          else if (action === 'down') { topic = Math.min(topicEls.length - 1, topic + 1); renderPart(); }
          else if (action === 'enter' && topic >= 0) readTopic(rows[index].topics[topic]);
        } else if (action === 'up' || action === 'down') {
          bodyEl.scrollTop += action === 'down' ? 156 : -156;
        }
        return true;
      }
      if (action === 'up') { if (index === 0) return false; index--; renderFront(); return true; }
      if (action === 'down') { index = Math.min(rows.length - 1, index + 1); renderFront(); return true; }
      if (action === 'enter') { if (rows[index]) setOpen(true); return true; }
      return action === 'left' || action === 'right';
    },
    destroy() { alive = false; },
  };
}
