import { open, go, human } from './xc-lib.mjs';
const { b, p } = await open(1440);
await go(p, '#/functions');
console.log(await p.evaluate(() => { const bt = document.querySelector('.fw-list li[data-ev="fn_9"] [data-step]'); const cs = getComputedStyle(bt); return { w: bt.offsetWidth, sw: bt.scrollWidth, minH: cs.minHeight, pad: cs.padding, cell: bt.parentElement.offsetWidth }; }));
await b.close();
