// Long work in small pieces. A builder is a generator that yields wherever it may pause (or yields a promise it needs
// the value of). drain() runs it in one go, inSlices() gives the page back to the browser every few milliseconds, so
// clicks, typing and the event stream are answered while the 3D floor is being built.
export function drain(steps) {
  let r;
  do r = steps.next(); while (!r.done);
  return r.value;
}
const waiting = [];
let channel = null;
// A task of its own, in line with every other one. Not a timer (a hidden tab's timers run once a second) and not
// scheduler.yield() (its continuations go ahead of the fetches the panels wait for).
export function breathe() {
  if (!channel) { channel = new MessageChannel(); channel.port1.onmessage = () => { const f = waiting.shift(); if (f) f(); }; channel.port1.unref?.(); } // (unref: under Node a listening port would keep the tests open)
  return new Promise((res) => { waiting.push(res); channel.port2.postMessage(0); });
}
export async function inSlices(steps, ms = 16) {
  let t = performance.now(), r = steps.next();
  while (!r.done) {
    let v;
    if (r.value && typeof r.value.then === 'function') { v = await r.value; t = performance.now(); } else if (performance.now() - t > ms) { await breathe(); t = performance.now(); }
    r = steps.next(v);
  }
  return r.value;
}
