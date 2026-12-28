'use strict';

function matchesIndex(entry, info) {
  if (info.kind === 'missing') return !entry;
  if (!entry) return false;
  if (info.kind === 'directory') return Array.isArray(entry.children);
  return !!entry.stat && entry.stat.size === info.size &&
    // Obsidian rounds sub-millisecond Windows timestamps to whole milliseconds.
    Number.isFinite(info.mtimeMs) && (entry.stat.mtime === info.mtimeMs ||
      entry.stat.mtime === Math.round(info.mtimeMs));
}

function createApplyPath(adapter, normalizePath, isAlive = () => true, onApplied = () => {}, lookup) {
  if (!adapter || !['getBasePath', 'queue', 'reconcileFile'].every(key => typeof adapter[key] === 'function') ||
      typeof normalizePath !== 'function') {
    throw new Error('This Obsidian version does not expose the required file adapter methods.');
  }
  return async (relative, context = { isCurrent: () => true }) => {
    if (!isAlive() || !context.isCurrent()) return;
    let confirmed = false;
    await adapter.queue(async () => {
      // Obsidian's own queue can be busy when a disconnect or unload arrives.
      if (!isAlive() || !context.isCurrent()) return;
      const path = normalizePath(relative);
      await adapter.reconcileFile(relative, path, true);
      if (!isAlive() || !context.isCurrent()) return;
      confirmed = !context.info || !lookup || matchesIndex(lookup(path), context.info);
      if (confirmed) onApplied(relative);
    });
    return confirmed;
  };
}

function indexedEntryMatches(entry, relative, info) {
  return entry?.path === relative && (info.kind === 'directory' || !Array.isArray(entry.children)) &&
    matchesIndex(entry, info);
}

module.exports = { createApplyPath, indexedEntryMatches };
