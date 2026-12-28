'use strict';

function group(parent, id, title) {
  const panel = parent.createEl('details', { cls: 'rr-settings-group', attr: { 'data-rr-group': id } });
  panel.createEl('summary', { text: title });
  return panel;
}

module.exports = { group };
