'use strict';

async function createNote(app, settings) {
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
    }
    let name = "Untitled";
    let i = 0;
    const pathOf = (n) => folder ? `${folder}/${n}.md` : `${n}.md`;
    while (app.vault.getAbstractFileByPath(pathOf(name))) {
      i++;
      name = `Untitled ${i}`;
    }
    const file = await app.vault.create(pathOf(name), "");
    await app.workspace.getLeaf().openFile(file);
  } catch (err) {
    console.error("[FloatingNewNote] create failed:", err);
  }
}

module.exports = { createNote };
