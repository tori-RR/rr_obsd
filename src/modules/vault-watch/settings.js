'use strict';

const { Setting, Notice } = require('obsidian');
const { diagnostics } = require('./diagnostics');
const { group } = require('../../settings-group');

const DEFAULTS = { enabled: true, showStatus: true, debounceMs: 200, activeCheckSeconds: 5, safetyScanSeconds: 180 };
const LABELS = { stopped: '已暂停', starting: '启动中', scanning: '核对中', watching: '监听中',
  online: '监听中', idle: '监听中', partial: '部分索引未确认', offline: '等待连接', error: '需要检查', unsupported: '仅支持 Windows' };

function renderDiagnostics(feature, container, rerender) {
  const panel = group(container, 'diagnostics', '运行状态');
  panel.classList.add('rr-watch-diagnostics');
  const summary = panel.querySelector('summary');
  const rows = new Map();
  const current = () => !feature.unloaded && feature.updatePanel === update && panel.isConnected;
  const update = () => {
    if (!current()) return;
    summary.textContent = `运行状态 · ${LABELS[feature.status] || '未知'}`;
    if (!panel.open) return;
    for (const [key, value] of Object.entries(diagnostics(feature, LABELS))) {
      if (rows.get(key)?.value === value) continue;
      const setting = rows.get(key)?.setting || new Setting(panel).setName(key);
      setting.setDesc(value);
      rows.set(key, { setting, value });
    }
  };
  feature.updatePanel = update;
  panel.ontoggle = update;
  panel.createEl('p', { text: '统计仅在本次监听期间保留。复制内容仅含版本、状态、时间、计数和错误码。' });
  new Setting(panel)
    .addButton(button => button.setButtonText('立即核对').onClick(() => {
      if (current()) return feature.reconcileNow();
    }))
    .addButton(button => button.setButtonText(feature.settings.enabled ? '暂停监听' : '启用监听').onClick(async () => {
      if (!current()) return;
      await feature.toggle();
      if (current()) rerender();
    }))
    .addButton(button => button.setButtonText('复制诊断信息').onClick(async () => {
      if (!current()) return;
      try {
        await panel.ownerDocument.defaultView.navigator.clipboard.writeText(JSON.stringify(diagnostics(feature, LABELS), null, 2));
        if (current()) new Notice('已复制 Vault Watch 诊断信息。');
      } catch {
        if (current()) new Notice('无法写入剪贴板，请检查权限。');
      }
    }));
  update();
}

function renderSettings(feature, containerEl, rerender = () => { containerEl.empty(); feature.renderSettings(containerEl); }) {
  new Setting(containerEl).setName('原生文件监听').setDesc('通过 Windows 文件通知刷新外部修改，保留本地输入。')
    .addToggle(toggle => toggle.setValue(feature.settings.enabled).onChange(async value => {
      feature.settings.enabled = value; await feature.persist(); await feature.restart(); rerender();
    }));
  renderDiagnostics(feature, containerEl, rerender);
  const advanced = group(containerEl, 'watch', '高级 · 监听与补查');
  new Setting(advanced).setName('状态栏').addToggle(toggle => toggle.setValue(feature.settings.showStatus).onChange(async value => {
    feature.settings.showStatus = value; await feature.persist(); feature.renderStatus();
  }));
  new Setting(advanced).setName('合并变化的等待时间').setDesc('批量修改时合并重复事件，单位为毫秒。')
    .addSlider(slider => slider.setLimits(100, 1000, 50).setValue(feature.settings.debounceMs).setDynamicTooltip().onChange(async value => {
      feature.settings.debounceMs = value;
      if (feature.reconciler) feature.reconciler.debounceMs = value;
      await feature.persist();
    }));
  new Setting(advanced).setName('活动笔记补查').setDesc('仅检查当前笔记，单位为秒。设为 0 关闭。')
    .addSlider(slider => slider.setLimits(0, 30, 1).setValue(feature.settings.activeCheckSeconds).setDynamicTooltip().onChange(async value => {
      feature.settings.activeCheckSeconds = value;
      feature.reschedule('_activeTimer');
      await feature.persist();
    }));
  new Setting(advanced).setName('全库兜底检查').setDesc('每轮结束后等待的秒数。设为 0 关闭。')
    .addSlider(slider => slider.setLimits(0, 600, 30).setValue(feature.settings.safetyScanSeconds).setDynamicTooltip().onChange(async value => {
      feature.settings.safetyScanSeconds = value;
      feature.reschedule('_safetyTimer');
      await feature.persist();
    }));
  new Setting(advanced).setName('监听进程')
    .addButton(button => button.setButtonText('重启监听').onClick(async () => { await feature.restart(); rerender(); }));
}

module.exports = { DEFAULTS, LABELS, renderSettings };
