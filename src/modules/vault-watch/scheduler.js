'use strict';

function stopTimers(feature) {
  feature.timersReady = false;
  ++feature.timerEpoch;
  clearTimeout(feature._activeTimer);
  clearTimeout(feature._safetyTimer);
  feature._activeTimer = feature._safetyTimer = null;
}

function startTimers(feature, lifecycle) {
  const timerEpoch = feature.timerEpoch;
  const current = () => !feature.unloaded && feature.online && feature.settings.enabled && lifecycle === feature.lifecycle && timerEpoch === feature.timerEpoch;
  if (!current()) return;
  feature.timersReady = true;
  const arm = (key, seconds, operation) => {
    if (!seconds || feature[key] !== null) return;
    // Keep a timer slot occupied until the async operation finishes, so no
    // second scan/read is scheduled while a slow NAS call is in flight.
    const timer = setTimeout(async () => {
      if (!current() || feature[key] !== timer) return;
      feature.runningTimers ??= new Set();
      feature.runningTimers.add(timer);
      try { await operation(); } catch { if (current()) feature.fail(); }
      finally {
        feature.runningTimers.delete(timer);
        if (current() && feature[key] === timer) { feature[key] = null; feature.startTimers(lifecycle); }
      }
    }, seconds * 1000);
    feature[key] = timer;
    feature[key].unref?.();
  };
  arm('_activeTimer', feature.settings.activeCheckSeconds, () => feature.editorRefresh?.refreshActive({ periodic: true }));
  if (feature.waitingForInventory) return;
  arm('_safetyTimer', feature.settings.safetyScanSeconds, async () => {
    const done = await feature.reconciler?.rescan('safety');
    if (done && current()) await feature.editorRefresh?.refreshOpen();
  });
}

module.exports = { stopTimers, startTimers };
