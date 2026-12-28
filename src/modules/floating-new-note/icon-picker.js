'use strict';

const { setIcon, getIconIds } = require('obsidian');

class IconPicker {
  constructor(container, value, onChange) {
    this.allIcons = [];
    this.isOpen = false;
    this.container = container;
    this.value = value;
    this.onChange = onChange;
    try {
      this.allIcons = getIconIds().sort();
    } catch {
      this.allIcons = [
        "pen-box",
        "file-plus",
        "pencil",
        "feather",
        "create",
        "edit",
        "edit-3",
        "file-text",
        "file-edit",
        "note",
        "notebook",
        "book",
        "book-open",
        "book-plus",
        "square-pen",
        "sticky-note",
        "plus",
        "plus-circle",
        "plus-square",
        "circle-plus",
        "file",
        "folder-plus",
        "square",
        "circle",
        "star",
        "heart",
        "bookmark",
        "tag",
        "flag"
      ].sort();
    }
    this.render();
  }

  render() {
    const wrapper = this.container.createDiv({ cls: "rr-icon-picker-wrapper" });
    this.previewEl = wrapper.createDiv({ cls: "rr-icon-picker-preview" });
    this.updatePreview();
    this.inputEl = wrapper.createEl("input", {
      cls: "rr-icon-picker-input",
      type: "text",
      placeholder: "搜索图标…",
      value: this.value
    });
    this.dropdownEl = wrapper.createDiv({ cls: "rr-icon-picker-dropdown" });
    this.dropdownEl.style.display = "none";
    this.inputEl.addEventListener("focus", () => this.open());
    this.inputEl.addEventListener("input", () => this.filter());
    this.inputEl.addEventListener("blur", () => this.close());
    // Keep focus until the selected row receives its click. No global listener.
    this.dropdownEl.addEventListener("mousedown", e => e.preventDefault());
  }

  updatePreview() {
    this.previewEl.empty();
    try {
      setIcon(this.previewEl, this.value);
    } catch {
      this.previewEl.setText("?");
    }
  }

  open() {
    this.isOpen = true;
    this.dropdownEl.style.display = "block";
    this.filter();
  }

  close() {
    this.isOpen = false;
    this.dropdownEl.style.display = "none";
  }

  filter() {
    const query = this.inputEl.value.toLowerCase().trim();
    const matched = query ? this.allIcons.filter((id) => id.includes(query)).slice(0, 80) : this.allIcons.slice(0, 80);
    this.dropdownEl.empty();
    if (matched.length === 0) {
      this.dropdownEl.createDiv({ cls: "rr-icon-picker-empty" }).setText("无匹配图标");
      return;
    }
    for (const iconId of matched) {
      const row = this.dropdownEl.createDiv({ cls: "rr-icon-picker-row" });
      const iconEl = row.createDiv({ cls: "rr-icon-picker-row-icon" });
      try {
        setIcon(iconEl, iconId);
      } catch {
      }
      row.createDiv({ cls: "rr-icon-picker-row-name" }).setText(iconId);
      if (iconId === this.value) {
        row.addClass("is-selected");
      }
      row.addEventListener("click", () => {
        if (!this.container.isConnected) return;
        this.value = iconId;
        this.inputEl.value = iconId;
        this.updatePreview();
        this.onChange(iconId);
        this.close();
      });
    }
  }
}

module.exports = { IconPicker };
