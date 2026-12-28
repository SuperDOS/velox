// What Tizen 5.5's browser (Chromium 69) lacks and Velox uses. First in
// main.js, before anything that needs it. esbuild rewrites newer syntax
// (deploy.sh --bundle), not missing functions: those go here.

// Chromium 73.
if (!Object.fromEntries) {
  Object.fromEntries = entries => {
    const out = {};
    for (const [k, v] of entries) out[k] = v;
    return out;
  };
}

// Before Chromium 70, sorting more than ten things could swap equal ones
// (films of the same year, added at the same time), so rows changed order.
function sortKeepsOrder() {
  const list = [];
  for (let i = 0; i < 600; i++) list.push({ k: i % 3, i });
  list.sort((a, b) => a.k - b.k);
  return list.every((x, i) => !i || list[i - 1].k !== x.k || list[i - 1].i < x.i);
}
export const nativeSortStable = sortKeepsOrder();
if (!nativeSortStable) {
  const plainSort = Array.prototype.sort;
  Object.defineProperty(Array.prototype, 'sort', {
    configurable: true, writable: true,
    value: function sort(compare) {
      if (!compare || this.length < 2) return plainSort.call(this, compare);
      const tagged = Array.from(this, (v, i) => ({ v, i }));
      plainSort.call(tagged, (a, b) => {
        if (a.v === undefined || b.v === undefined) return (a.v === undefined) - (b.v === undefined) || a.i - b.i;
        return compare(a.v, b.v) || a.i - b.i;
      });
      for (let i = 0; i < tagged.length; i++) this[i] = tagged[i].v;
      return this;
    },
  });
}
