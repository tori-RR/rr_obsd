'use strict';

// Apply controls immediately, serialize NAS writes and flush the trailing edit on close.
function createSettingsWriter(save, onError, delay = 250) {
  let timer, closed = false, tail = Promise.resolve();
  function flush() {
    if (!timer) return tail;
    clearTimeout(timer);
    timer = null;
    tail = tail.then(save).catch(onError);
    return tail;
  }
  return {
    schedule() {
      if (closed) return;
      clearTimeout(timer);
      timer = setTimeout(flush, delay);
    },
    flush,
    close() { closed = true; return flush(); },
  };
}

module.exports = { createSettingsWriter };
