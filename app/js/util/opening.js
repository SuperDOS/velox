// The startup animation, while it's up: what can wait for it does (Home's fresh
// rows, and what follows from them), so the TV has its time for the drawing.
let end, up = true;
const over = new Promise(resolve => { end = () => { up = false; resolve(); }; });
setTimeout(() => end(), 11000); // whatever happens, nothing waits longer

// app.js: it's gone.
export const openingOver = () => end();
export const openingUp = () => up;
// Resolves once it's gone: at once from then on.
export const afterOpening = () => over;
