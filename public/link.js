// The page's line to the server: the one event stream, opened again whenever it breaks, and whether the factory can be
// reached. Only the factory's own first message (hello) proves that it is there: after a crash the launcher answers on the
// same port (bin/lotlworks.js), and so could any other program. Pure: test/link.test.js hands it a stand-in for everything.

export const GRACE_MS = 5000; // an ordinary restart is over by then, and nothing is said about it
export const HANDOVER_MS = 20000; // the last word was that an update takes over now: a slow computer gets this long
const RETRY_MS = 1000, SLOW_MS = 3000; // between two tries: at first, and once it is gone
const HELLO_MS = 15000; // connected, but not a word: that counts as a try that failed

// open(): a new EventSource. onMessage(msg): everything the server says. onBreak(): the stream just broke. onGone(since): it
// could not be reached for longer than grace(). It is back with the next hello.
export function keepLink({ open, onMessage, onBreak, onGone, grace = () => GRACE_MS, now = Date.now, later = setTimeout, cancel = clearTimeout }) {
  let es = null, since = 0, gone = false, timer = 0;
  function connect() {
    cancel(timer);
    const mine = es = open();
    timer = later(() => broke(mine), HELLO_MS);
    mine.onmessage = (m) => {
      if (mine !== es) return;
      const msg = JSON.parse(m.data);
      if (msg.type === 'hello') {
        cancel(timer);
        since = 0; gone = false;
      }
      onMessage(msg);
    };
    mine.onerror = () => broke(mine);
  }
  // It is only said after a try that failed, never by a timer: a laptop that wakes up, or a tab in the background, would run
  // that one before the first try.
  function broke(mine) {
    if (mine !== es) return;
    es = null;
    mine.close(); // the browser would try again by itself, but not after an answer that is no stream
    cancel(timer);
    const first = !since;
    since ||= now();
    if (first) onBreak();
    if (!gone && now() - since >= grace()) { gone = true; onGone(since); }
    timer = later(connect, gone ? SLOW_MS : RETRY_MS);
  }
  connect();
  // the page is looked at again: do not wait for a timer that the browser has slowed down
  return { retry() { if (!es) connect(); } };
}
