'use strict';

// Apply controls immediately, serialize NAS writes and flush the trailing edit on close.
function createSettingsWriter(save, onError, delay = 250) {
  let timer, closed = false, tail = Promise.resolve();
  let revision = 0, attempts = 0;
  const retryDelays = [1000, 3000, 10000];
  function flush() {
    if (!timer) return tail;
    clearTimeout(timer);
    timer = null;
    const writing = revision;
    tail = tail.then(save).catch(error => {
      // A newer edit owns its own timer. Never enqueue the stale write behind it.
      if (writing !== revision) return;
      if (closed || attempts === retryDelays.length) return onError(error);
      timer = setTimeout(flush, retryDelays[attempts++]);
      if (attempts === 1) onError(error, true);
    });
    return tail;
  }
  return {
    schedule() {
      if (closed) return;
      revision++;
      attempts = 0;
      clearTimeout(timer);
      timer = setTimeout(flush, delay);
    },
    flush,
    close() { closed = true; return flush(); },
  };
}

module.exports = { createSettingsWriter };
