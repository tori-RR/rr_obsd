'use strict';

const { Notice, Setting } = require('obsidian');
const { FONT_PRESETS, detectSystemFonts } = require('./fonts');
const { group } = require('../../settings-group');

const DEFAULTS = {
  enabled: true,
  startFrom: 1,
  format: "decimal",
  separator: ". ",
  fontFamilyPreset: "inherit",
  customFontFamily: "",
  fontSize: "1em",
  fontWeight: "600"
};

function renderSettings(feature, containerEl) {
  const { settings } = feature;
  const save = () => feature.persist();

  new Setting(containerEl)
    .setName("启用行号")
    .setDesc("在阅读视图和实时预览中显示，自动适配列宽。")
    .addToggle((t) =>
      t.setValue(settings.enabled).onChange(async (v) => {
        settings.enabled = v;
        await save();
        feature.reapply();
        feature.updateRibbonState();
      })
    );

  const numbering = group(containerEl, 'numbering', '编号格式与起始值');
  new Setting(numbering)
    .setName("起始序号")
    .setDesc("默认从 1 开始。")
    .addText((t) =>
      t.setValue(String(settings.startFrom)).onChange(async (v) => {
        const n = parseInt(v, 10);
        if (!isNaN(n)) {
          settings.startFrom = n;
          await save();
          feature.reapply();
        }
      })
    );

  new Setting(numbering)
    .setName("序号格式")
    .addDropdown((d) => {
      d.addOption("decimal", "1, 2, 3 ...")
        .addOption("lower-alpha", "a, b, c ...")
        .addOption("upper-alpha", "A, B, C ...")
        .addOption("lower-roman", "i, ii, iii ...")
        .addOption("upper-roman", "I, II, III ...")
        .setValue(settings.format)
        .onChange(async (v) => {
          settings.format = v;
          await save();
          feature.reapply();
        });
    });

  new Setting(numbering)
    .setName("序号后缀")
    .setDesc("可输入标点或空格，留空则只显示序号。")
    .addText((t) =>
      t.setValue(settings.separator).onChange(async (v) => {
        settings.separator = v;
        await save();
        feature.reapply();
      })
    );

  const fonts = group(containerEl, 'fonts', '行号字体与字号');

  new Setting(fonts)
    .setName("字体预设")
    .addDropdown((d) => {
      Object.entries(FONT_PRESETS).forEach(([k, v]) => d.addOption(k, v.label));
      d.setValue(settings.fontFamilyPreset)
        .onChange(async (v) => {
          settings.fontFamilyPreset = v;
          await save();
          feature.reapply();
        });
    });

  buildCustomFontRow(feature, fonts);

  new Setting(fonts)
    .setName("字号")
    .setDesc("支持相对字号和像素，如 1.1em 或 14px。")
    .addText((t) =>
      t.setValue(settings.fontSize).onChange(async (v) => {
        settings.fontSize = v.trim() || "1em";
        await save();
        feature.reapply();
      })
    );

  new Setting(fonts)
    .setName("字重")
    .setDesc("数值越大越粗，默认 600。")
    .addSlider((sl) => {
      sl.setLimits(100, 900, 100)
        .setValue(parseInt(settings.fontWeight, 10) || 600)
        .setDynamicTooltip()
        .onChange(async (v) => {
          settings.fontWeight = String(v);
          await save();
          feature.reapply();
        });
    });
}

function buildCustomFontRow(feature, containerEl) {
  const datalistId = "rr-trn-fonts-datalist";
  // 提前建 datalist 元素（挂在 containerEl 下，全局可引用）
  let datalist = containerEl.querySelector(`#${datalistId}`);
  if (!datalist) {
    datalist = containerEl.createEl("datalist", { attr: { id: datalistId } });
  }

  const setting = new Setting(containerEl)
    .setName("自定义字体")
    .setDesc("点击刷新加载系统字体。留空时使用预设。");

  setting.addText((t) => {
    t.setPlaceholder("输入字体名，如 Cascadia Code")
      .setValue(feature.settings.customFontFamily)
      .onChange(async (v) => {
        feature.settings.customFontFamily = v;
        await feature.persist();
        feature.reapply();
      });
    t.inputEl.setAttribute("list", datalistId);
    // 自动补全属性
    t.inputEl.setAttribute("autocomplete", "off");
    t.inputEl.setAttribute("spellcheck", "false");
  });

  // Refresh 图标按钮（Lucide "refresh-cw"）
  setting.addExtraButton((btn) => {
    btn.setIcon("refresh-cw")
      .setTooltip("加载/刷新系统字体列表")
      .onClick(async () => {
        const iconEl = btn.extraSettingsEl;
        iconEl.classList.add("is-loading");
        try {
          const result = await detectSystemFonts(datalist.ownerDocument);
          if (feature.unloaded || !datalist.isConnected) return;
          feature._fontsCache = result;
          populateDatalist(datalist, result.families);
          new Notice(`已加载 ${result.families.length} 个字体（${result.source === "queryLocalFonts" ? "系统 API" : "探测法"}）`, 2000);
        } catch (e) {
          if (!feature.unloaded && datalist.isConnected) new Notice("字体加载失败：" + e.message, 3000);
        } finally {
          iconEl.classList.remove("is-loading");
        }
      });
    // 加个 CSS class 以支持 loading 旋转动画
    if (btn.extraSettingsEl) {
      btn.extraSettingsEl.classList.add("rr-trn-font-refresh");
    }
  });

  // 如果之前已经加载过（同一设置页生命周期内），复用
  if (feature._fontsCache) {
    populateDatalist(datalist, feature._fontsCache.families);
  }
}

function populateDatalist(datalist, families) {
  datalist.empty();
  families.forEach((f) => {
    const opt = datalist.createEl("option");
    opt.value = f;
  });
}

module.exports = { DEFAULTS, renderSettings };
