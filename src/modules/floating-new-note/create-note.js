'use strict';

const { Notice } = require('obsidian');

async function createNote(app, settings, current) {
  // 目标目录：active 模式取当前活动笔记的同级目录，取不到时回退到固定文件夹
  // null 表示没有活动目录；空字符串表示有效的仓库根目录。
  let folder = null;
  if ((settings.targetFolderMode ?? "active") === "active") {
    const active = app.workspace.getActiveFile?.();
    if (active?.parent) folder = active.parent.path === "/" ? "" : active.parent.path;
  }
  if (folder === null) folder = (settings.targetFolder || "").replace(/^\/+|\/+$/g, "");
  try {
    if (folder && !app.vault.getAbstractFileByPath(folder)) {
      await app.vault.createFolder(folder);
      if (!current()) return;
    }
    let name = "Untitled";
    let i = 0;
    const pathOf = (n) => folder ? `${folder}/${n}.md` : `${n}.md`;
    while (app.vault.getAbstractFileByPath(pathOf(name))) {
      i++;
      name = `Untitled ${i}`;
    }
    const file = await app.vault.create(pathOf(name), "");
    if (current()) await app.workspace.getLeaf().openFile(file);
  } catch {
    if (current()) new Notice("无法新建或打开笔记，请检查目标目录和写入权限。");
  }
}

module.exports = { createNote };
