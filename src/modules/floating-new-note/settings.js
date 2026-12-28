'use strict';

const { Setting } = require('obsidian');
const { IconPicker } = require('./icon-picker');
const { group } = require('../../settings-group');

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

  new Setting(containerEl).setName("启用悬浮按钮").setDesc("鼠标移到笔记左下角时显示新建按钮。").addToggle(
    (toggle) => toggle.setValue(settings.enabled).onChange(async (value) => {
      settings.enabled = value;
      feature.syncEnabled();
      await feature.persist();
    })
  );
  const destination = group(containerEl, 'destination', '新建位置');
  new Setting(destination).setName("保存位置").addDropdown(
    (d) => d.addOption("active", "当前笔记同级目录").addOption("static", "固定文件夹")
      .setValue(settings.targetFolderMode ?? "active")
      .onChange(async (value) => {
        settings.targetFolderMode = value;
        await feature.persist();
        folderSetting.setDesc(folderDescription());
      })
  );
  const folderDescription = () => settings.targetFolderMode === "static"
      ? "相对仓库根目录的路径。留空时保存到根目录。"
      : "找不到所在目录时使用此路径。留空时保存到根目录。";
  const folderSetting = new Setting(destination).setName("目标文件夹").setDesc(folderDescription()).addText(
    (t) => t.setPlaceholder("New").setValue(settings.targetFolder ?? "New").onChange(async (value) => {
      settings.targetFolder = value.trim();
      await feature.persist();
    })
  );
  const appearance = group(containerEl, 'appearance', '图标、尺寸与位置');
  const iconSetting = new Setting(appearance).setName("图标").setDesc("输入名称搜索，点击结果选用。");
  const pickerHost = iconSetting.controlEl.createDiv({ cls: "rr-icon-picker-host" });
  new IconPicker(pickerHost, settings.icon, async (value) => {
    settings.icon = value;
    feature.refreshStyles();
    await feature.persist();
  });
  function slider(parent, key, name, description, min, max, step) {
    new Setting(parent).setName(name).setDesc(description).addSlider(control => {
      control.setLimits(min, max, step).setValue(settings[key]).setDynamicTooltip().onChange(async value => {
        settings[key] = value;
        feature.refreshStyles();
        await feature.persist();
      });
    });
  }
  slider(appearance, 'fabSize', '按钮大小', '圆形按钮的直径，单位为像素。', 36, 80, 2);
  slider(appearance, 'zoneSize', '热区大小', '靠近左下角时触发显示的范围，单位为像素。', 80, 240, 4);
  slider(appearance, 'fabOffsetX', '水平偏移', '距离左边缘的像素数。', 0, 80, 2);
  slider(appearance, 'fabOffsetY', '垂直偏移', '距离底边缘的像素数。', 0, 80, 2);

  const effects = group(containerEl, 'effects', '高级 · 透明度与动效');
  slider(effects, 'opacity', '默认不透明度', '0 为隐藏，1 为完全显示。', 0, 1, 0.05);
  slider(effects, 'hoverBlend', '靠近时的显示程度', '在默认值和悬停值之间调整。', 0, 1, 0.05);
  slider(effects, 'btnOpacity', '悬停不透明度', '指针位于按钮上时生效。', 0, 1, 0.05);
  slider(effects, 'debugHoverScale', '悬停放大倍数', '设为 1 可关闭放大效果。', 1, 1.5, 0.01);
  slider(effects, 'debugActiveScale', '按下缩小倍数', '设为 1 可关闭缩小效果。', 0.5, 1, 0.01);
}

module.exports = { DEFAULTS, renderSettings };
