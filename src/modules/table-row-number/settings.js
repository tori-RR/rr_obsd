'use strict';

const { Notice, Setting } = require('obsidian');
const { FONT_PRESETS, detectSystemFonts } = require('./fonts');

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

  containerEl.createEl("h3", { text: "基础" });

  new Setting(containerEl)
    .setName("启用行号")
    .setDesc("开启后，所有表格自动显示行号（宽度自动适配位数与字体缩放）")
    .addToggle((t) =>
      t.setValue(settings.enabled).onChange(async (v) => {
        settings.enabled = v;
        await save();
        feature.reapply();
        feature.updateRibbonState();
      })
    );

  new Setting(containerEl)
    .setName("起始序号")
    .setDesc("行号从几开始（默认 1）")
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

  new Setting(containerEl)
    .setName("序号格式")
    .setDesc("数字、字母或罗马数字")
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

  new Setting(containerEl)
    .setName("序号后缀")
    .setDesc("序号后面的分隔符（如 . 或 ) 或空格）")
    .addText((t) =>
      t.setValue(settings.separator).onChange(async (v) => {
        settings.separator = v;
        await save();
        feature.reapply();
      })
    );

  containerEl.createEl("h3", { text: "字体样式" });

  new Setting(containerEl)
    .setName("字体族预设")
    .setDesc("选择序号使用的字体分类；若下方自定义字体非空则以自定义为准")
    .addDropdown((d) => {
      Object.entries(FONT_PRESETS).forEach(([k, v]) => d.addOption(k, v.label));
      d.setValue(settings.fontFamilyPreset)
        .onChange(async (v) => {
          settings.fontFamilyPreset = v;
          await save();
          feature.reapply();
        });
    });

  // === 合并：自定义字体（带 datalist 自动补全 + refresh 图标） ===
  buildCustomFontRow(feature, containerEl);

  new Setting(containerEl)
    .setName("字号")
    .setDesc("相对单元格文字，例：1em / 1.1em / 14px")
    .addText((t) =>
      t.setValue(settings.fontSize).onChange(async (v) => {
        settings.fontSize = v.trim() || "1em";
        await save();
        feature.reapply();
      })
    );

  new Setting(containerEl)
    .setName("字重")
    .setDesc("100 最细 → 900 最粗（默认 600 半粗）")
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
    .setDesc("输入字体名即时搜索（点击右侧 ↻ 加载系统字体列表）；留空则使用上方预设");

  setting.addText((t) => {
    t.setPlaceholder("输入字体名，如 Cascadia Code")
      .setValue(feature.settings.customFontFamily)
      .onChange(async (v) => {
        feature.settings.customFontFamily = v;
        await feature.persist();
        feature.reapply();
      });
    t.inputEl.style.minWidth = "260px";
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
          const result = await detectSystemFonts();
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
