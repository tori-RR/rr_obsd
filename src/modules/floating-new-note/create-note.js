'use strict';

const { Notice } = require('obsidian');

async function createNote(app, settings, current, origin) {
  const workspace = app.workspace;
  const active = workspace.getActiveFile?.();
  const activeLeaf = () => workspace.activeLeaf ?? workspace.getMostRecentLeaf?.();
  const leaf = activeLeaf();
  const source = origin?.view?.file;
  // 目标目录：active 模式取当前活动笔记的同级目录，取不到时回退到固定文件夹
  // null 表示没有活动目录；空字符串表示有效的仓库根目录。
  let folder = null;
  if ((settings.targetFolderMode ?? "active") === "active") {
    const parent = (source || active)?.parent;
    if (parent) folder = parent.path === "/" ? "" : parent.path;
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
    if (!current()) return;
    if (workspace.getActiveFile?.() === active && activeLeaf() === leaf && origin?.view?.file === source) {
      const target = source && !origin.getViewState?.()?.pinned ? origin : workspace.getLeaf();
      await target.openFile(file);
    } else {
      const doc = origin?.containerEl?.ownerDocument || document;
      const message = doc.createDocumentFragment();
      message.append('笔记已创建。');
      const open = doc.createElement('button');
      open.textContent = '打开笔记';
      open.onclick = async () => {
        if (!current()) return;
        try { await workspace.getLeaf('tab').openFile(file); }
        catch { if (current()) new Notice('无法打开笔记，请检查文件是否仍然存在。'); }
      };
      message.append(open);
      new Notice(message);
    }
  } catch {
    if (current()) new Notice("无法新建或打开笔记，请检查目标目录和写入权限。");
  }
}

module.exports = { createNote };
