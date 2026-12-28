'use strict';

const reasons = { startup: '启动', manual: '手动', reconnect: '重新连接', retry: '目录变化重扫',
  overflow: '事件溢出', safety: '定时兜底' };
const codes = new Set([
  'INDEX_UPDATE_UNCONFIRMED', 'RECONCILE_FAILED', 'INVALID_PATH', 'SCAN_CHANGED',
  'HELPER_READ_FAILED', 'HELPER_TOO_LARGE', 'SPAWN_FAILED', 'HELPER_ERROR', 'HELPER_STDERR',
  'INVALID_HELPER_JSON', 'EDITOR_REFRESH_FAILED', 'EDITOR_LOAD_UNCONFIRMED',
  'EACCES', 'EPERM', 'ENOENT', 'EIO', 'EBUSY', 'ENOTDIR', 'ETIMEDOUT', 'ECONNRESET',
  'ENETUNREACH', 'ENOTCONN', 'ENETDOWN', 'EHOSTUNREACH', 'EMFILE', 'ENFILE',
]);

function safeCode(code) {
  return codes.has(code) ? code : 'UNKNOWN';
}

// Only expose aggregate values. Never serialize host objects, raw messages or paths.
function diagnostics(feature, labels) {
  const engine = feature.reconciler;
  const scan = engine?.lastScan;
  const retries = engine?.retryStats();
  const issue = feature.lastIssue;
  const version = feature.host.manifest.version;
  const time = at => at == null ? '暂无' : new Date(at).toLocaleString();
  const reason = scan && Object.hasOwn(reasons, scan.reason) ? reasons[scan.reason] : '其他';
  return {
    '插件版本': /^\d+\.\d+\.\d+$/.test(version) ? version : '未知',
    '监听状态': labels[feature.status] || '未知',
    '最近文件事件': time(feature.lastEventAt),
    '最近全库核对': scan ? `${time(scan.finishedAt)} · ${reason} · ${scan.durationMs} ms` : '暂无',
    '目录读取方式': !scan ? '暂无' : scan.inventory === 'batch' ? 'Windows 批量枚举' :
      scan.inventory === 'fallback' ? '批量读取不可用，已回退' : '标准逐项核对',
    '上次核对结果': scan ? `已确认 ${scan.confirmed}，未确认 ${scan.failed}，跳过 ${scan.skipped}` : '暂无',
    '最近全库核对成功': time(engine?.lastSuccessfulScanAt),
    '累计索引确认': `${feature.changeCount} 次`,
    '当前未确认': `${retries?.unresolved ?? 0} 项，等待重试 ${retries?.pending ?? 0} 项`,
    '累计路径重试': `${retries?.attempts ?? 0} 次`,
    '本地编辑保护': `${feature.conflictCount} 次`,
    '最近异常记录': issue ? `${time(issue.at)} · ${safeCode(issue.code)}` : '暂无',
  };
}

module.exports = { safeCode, diagnostics };
