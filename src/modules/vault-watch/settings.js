'use strict';

const { Setting } = require('obsidian');

const DEFAULTS = { enabled: true, showStatus: true, debounceMs: 200, activeCheckSeconds: 5, safetyScanSeconds: 180 };
const LABELS = { stopped: '已暂停', starting: '启动中', scanning: '核对中', watching: '监听中',
  online: '监听中', idle: '监听中', partial: '部分索引未确认', offline: '等待连接', error: '需要检查', unsupported: '仅支持 Windows' };

function renderSettings(feature, containerEl, rerender = () => { containerEl.empty(); feature.renderSettings(containerEl); }) {
  containerEl.createEl('p', { text: '让外部编辑自动反映到当前仓库。笔记仍保存在原位置。' });
  new Setting(containerEl).setName('原生文件监听').setDesc('设置立即生效。每个已打开的仓库运行一个隐藏的 Windows 监听进程。')
    .addToggle(toggle => toggle.setValue(feature.settings.enabled).onChange(async value => {
      feature.settings.enabled = value; await feature.persist(); await feature.restart(); rerender();
    }));
  new Setting(containerEl).setName('状态栏').addToggle(toggle => toggle.setValue(feature.settings.showStatus).onChange(async value => {
    feature.settings.showStatus = value; await feature.persist(); feature.renderStatus();
  }));
  new Setting(containerEl).setName('合并变化的等待时间').setDesc('批量修改时合并重复事件，单位为毫秒。')
    .addSlider(slider => slider.setLimits(100, 1000, 50).setValue(feature.settings.debounceMs).setDynamicTooltip().onChange(async value => {
      feature.settings.debounceMs = value;
      if (feature.reconciler) feature.reconciler.debounceMs = value;
      await feature.persist();
    }));
  new Setting(containerEl).setName('当前状态').setDesc(`${LABELS[feature.status] || feature.status}${feature.lastErrorCode ? ` · ${feature.lastErrorCode}` : ''}`)
    .addButton(button => button.setButtonText('重启监听').onClick(async () => { await feature.restart(); rerender(); }));
  new Setting(containerEl).setName('活动笔记补查').setDesc('秒；只检查当前打开的编辑笔记，0 为关闭。正在编辑时保留本地输入。')
    .addSlider(slider => slider.setLimits(0, 30, 1).setValue(feature.settings.activeCheckSeconds).setDynamicTooltip().onChange(async value => {
      feature.settings.activeCheckSeconds = value;
      feature.reschedule('_activeTimer');
      await feature.persist();
    }));
  new Setting(containerEl).setName('全库兜底检查').setDesc('秒；完成一轮后再等待，0 为关闭。未变化的文件不重复更新索引。')
    .addSlider(slider => slider.setLimits(0, 600, 30).setValue(feature.settings.safetyScanSeconds).setDynamicTooltip().onChange(async value => {
      feature.settings.safetyScanSeconds = value;
      feature.reschedule('_safetyTimer');
      await feature.persist();
    }));
  containerEl.createEl('p', { text: '正常按事件更新；漏通知时补查活动笔记并低频核对目录。启动、恢复和手动检查执行完整核对。' });
}

module.exports = { DEFAULTS, LABELS, renderSettings };
