'use strict';

const FONT_PRESETS = {
  "inherit":  { label: "跟随主题（默认）", stack: "inherit" },
  "mono":     { label: "系统等宽（推荐序号）", stack: `ui-monospace, SFMono-Regular, "SF Mono", "JetBrains Mono", "Fira Code", Consolas, "Liberation Mono", Menlo, monospace` },
  "serif":    { label: "优雅衬线", stack: `Georgia, "Times New Roman", "Songti SC", "STSong", "Noto Serif CJK SC", serif` },
  "sans":     { label: "现代无衬线", stack: `system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif` },
  "rounded":  { label: "圆润可爱", stack: `"SF Pro Rounded", "Nunito", "Quicksand", "Comic Sans MS", system-ui, sans-serif` },
  "display":  { label: "标题装饰", stack: `"Playfair Display", "DIN Alternate", "Bebas Neue", Georgia, serif` }
};

// 探测常见字体候选
const FONT_CANDIDATES = [
  "Microsoft YaHei", "微软雅黑", "PingFang SC", "苹方", "Hiragino Sans GB",
  "Songti SC", "宋体", "SimSun", "SimHei", "黑体", "KaiTi", "楷体",
  "FangSong", "仿宋", "STHeiti", "STSong", "STKaiti", "STFangsong",
  "Noto Sans CJK SC", "Noto Serif CJK SC", "Source Han Sans CN",
  "Source Han Serif CN", "思源黑体", "思源宋体", "LXGW WenKai", "霞鹜文楷",
  "Arial", "Helvetica", "Times New Roman", "Georgia", "Verdana", "Tahoma",
  "Trebuchet MS", "Courier New", "Impact", "Comic Sans MS", "Segoe UI",
  "Calibri", "Cambria", "Consolas", "Lucida Console", "Palatino",
  "Book Antiqua", "Garamond", "Century Gothic",
  "SF Pro", "SF Pro Display", "SF Pro Text", "SF Pro Rounded", "SF Mono",
  "Menlo", "Monaco", "Optima", "Futura",
  "JetBrains Mono", "Fira Code", "Cascadia Code", "Cascadia Mono",
  "Source Code Pro", "Ubuntu Mono", "Roboto Mono", "IBM Plex Mono",
  "Hack", "Inconsolata", "DejaVu Sans Mono",
  "Roboto", "Open Sans", "Lato", "Montserrat", "Poppins", "Inter",
  "Noto Sans", "Ubuntu", "DejaVu Sans", "Liberation Sans",
  "Nunito", "Quicksand", "Playfair Display", "Bebas Neue"
];

async function detectSystemFonts(doc) {
  const win = doc.defaultView;
  if (typeof win?.queryLocalFonts === "function") {
    try {
      const fonts = await win.queryLocalFonts();
      const families = [...new Set(fonts.map((f) => f.family))];
      families.sort((a, b) => a.localeCompare(b, "zh-CN"));
      return { source: "queryLocalFonts", families };
    } catch (e) { console.warn("queryLocalFonts failed:", e); }
  }
  const available = FONT_CANDIDATES.filter((f) => isFontInstalled(doc, f));
  available.sort((a, b) => a.localeCompare(b, "zh-CN"));
  return { source: "probe", families: available };
}

function isFontInstalled(doc, family) {
  const testString = "mmmmmmmmmmlliMMMMMMMMWWWWW中文测试0123";
  const fallback = "monospace";
  const canvas = doc.createElement("canvas");
  const ctx = canvas.getContext("2d");
  ctx.font = `72px ${fallback}`;
  const fw = ctx.measureText(testString).width;
  ctx.font = `72px "${family}", ${fallback}`;
  return ctx.measureText(testString).width !== fw;
}

function resolveFontFamily(settings) {
  const custom = (settings.customFontFamily || "").trim();
  if (custom) {
    // 如果用户只输入字体名（不带引号/fallback），自动包装
    if (!custom.includes(",") && !custom.includes('"') && !custom.includes("'")) {
      return `"${custom}", sans-serif`;
    }
    return custom;
  }
  const preset = FONT_PRESETS[settings.fontFamilyPreset] || FONT_PRESETS.inherit;
  return preset.stack;
}

module.exports = { FONT_PRESETS, detectSystemFonts, resolveFontFamily };
