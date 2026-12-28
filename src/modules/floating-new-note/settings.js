'use strict';

const { Setting } = require('obsidian');
const { IconPicker } = require('./icon-picker');

const DEFAULTS = {
  enabled: true,
  icon: "pen-box",
  targetFolderMode: "active",
  targetFolder: "New",
  zoneSize: 120,
  fabSize: 56,
  fabOffsetX: 24,
  fabOffsetY: 24,
  opacity: 0,
  hoverBlend: 0.4,
  btnOpacity: 1,
  debugHoverScale: 1.12,
  debugActiveScale: 0.9
};

function renderSettings(feature, containerEl) {
  const { settings } = feature;

  new Setting(containerEl).setName("启用悬浮按钮").setDesc("关闭后移除所有已注入的按钮").addToggle(
    (toggle) => toggle.setValue(settings.enabled).onChange(async (value) => {
      settings.enabled = value;
      feature.syncEnabled();
      await feature.persist();
    })
  );
  new Setting(containerEl).setName("目标文件夹模式").setDesc("同级目录：新建到当前活动笔记所在文件夹；固定文件夹：始终使用下方路径").addDropdown(
    (d) => d.addOption("active", "当前笔记同级目录").addOption("static", "固定文件夹")
      .setValue(settings.targetFolderMode ?? "active")
      .onChange(async (value) => {
        settings.targetFolderMode = value;
        await feature.persist();
        folderSetting.setDesc(folderDescription());
      })
  );
  const folderDescription = () => settings.targetFolderMode === "static"
      ? "新建笔记保存路径（相对 vault 根）。默认 New；留空则写到根目录"
      : "回退目录：没有活动笔记时使用（默认 New；留空则写到根目录）";
  const folderSetting = new Setting(containerEl).setName("目标文件夹").setDesc(folderDescription()).addText(
    (t) => t.setPlaceholder("New").setValue(settings.targetFolder ?? "New").onChange(async (value) => {
      settings.targetFolder = value.trim();
      await feature.persist();
    })
  );
  const iconSetting = new Setting(containerEl).setName("图标").setDesc("点击输入框搜索，或直接输入 Lucide 图标名称");
  const pickerHost = iconSetting.controlEl.createDiv({ cls: "rr-icon-picker-host" });
  new IconPicker(pickerHost, settings.icon, async (value) => {
    settings.icon = value;
    feature.refreshStyles();
    await feature.persist();
  });
  new Setting(containerEl).setName("热区大小").setDesc("鼠标靠近多大的范围会触发显示（80~240px）").addSlider(
    (slider) => slider.setLimits(80, 240, 4).setValue(settings.zoneSize).setDynamicTooltip().onChange(async (value) => {
      settings.zoneSize = value;
      feature.refreshStyles();
      await feature.persist();
    })
  );
  new Setting(containerEl).setName("按钮大小").setDesc("圆形按钮的直径（36~80px）").addSlider(
    (slider) => slider.setLimits(36, 80, 2).setValue(settings.fabSize).setDynamicTooltip().onChange(async (value) => {
      settings.fabSize = value;
      feature.refreshStyles();
      await feature.persist();
    })
  );
  new Setting(containerEl).setName("水平偏移").setDesc("按钮离左边界的距离（0~80px）").addSlider(
    (slider) => slider.setLimits(0, 80, 2).setValue(settings.fabOffsetX).setDynamicTooltip().onChange(async (value) => {
      settings.fabOffsetX = value;
      feature.refreshStyles();
      await feature.persist();
    })
  );
  new Setting(containerEl).setName("垂直偏移").setDesc("按钮离底边界的距离（0~80px）").addSlider(
    (slider) => slider.setLimits(0, 80, 2).setValue(settings.fabOffsetY).setDynamicTooltip().onChange(async (value) => {
      settings.fabOffsetY = value;
      feature.refreshStyles();
      await feature.persist();
    })
  );
  new Setting(containerEl).setName("默认透明度").setDesc("热区外按钮的透明度（0=完全隐藏，1=完全不透明）").addSlider(
    (slider) => slider.setLimits(0, 1, 0.05).setValue(settings.opacity).setDynamicTooltip().onChange(async (value) => {
      settings.opacity = value;
      feature.refreshStyles();
      await feature.persist();
    })
  );
  new Setting(containerEl).setName("热区悬停透明度").setDesc("0=和默认透明度一致，1=和按钮悬停透明度一致，中间值为两者插值").addSlider(
    (slider) => slider.setLimits(0, 1, 0.05).setValue(settings.hoverBlend).setDynamicTooltip().onChange(async (value) => {
      settings.hoverBlend = value;
      feature.refreshStyles();
      await feature.persist();
    })
  );
  new Setting(containerEl).setName("按钮悬停透明度").setDesc("鼠标悬停在按钮上时的透明度（低于默认透明度时自动取默认值）").addSlider(
    (slider) => slider.setLimits(0, 1, 0.05).setValue(settings.btnOpacity).setDynamicTooltip().onChange(async (value) => {
      settings.btnOpacity = value;
      feature.refreshStyles();
      await feature.persist();
    })
  );
  containerEl.createEl("hr");
  const debugHeader = containerEl.createDiv({ cls: "setting-item-description" });
  debugHeader.style.fontStyle = "italic";
  debugHeader.style.opacity = "0.6";
  debugHeader.setText("以下为开发者调试参数，确定效果后会删除");
  new Setting(containerEl).setName("[调试] 回弹放大倍数").setDesc("鼠标悬停时按钮放大倍数（1.0=不放大，1.2=放大20%）").addSlider(
    (slider) => slider.setLimits(1, 1.5, 0.01).setValue(settings.debugHoverScale).setDynamicTooltip().onChange(async (value) => {
      settings.debugHoverScale = value;
      feature.refreshStyles();
      await feature.persist();
    })
  );
  new Setting(containerEl).setName("[调试] 点击收缩倍数").setDesc("点击按钮时收缩倍数（1.0=不收缩，0.8=缩小20%）").addSlider(
    (slider) => slider.setLimits(0.5, 1, 0.01).setValue(settings.debugActiveScale).setDynamicTooltip().onChange(async (value) => {
      settings.debugActiveScale = value;
      feature.refreshStyles();
      await feature.persist();
    })
  );
}

module.exports = { DEFAULTS, renderSettings };
