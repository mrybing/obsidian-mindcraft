# MindCraft (`obsidian-mindcraft`)

A native, lightweight interactive Mind Map editor (`.mindmap`) plugin for Obsidian, built with a custom SVG + HTML engine and zero heavy runtime dependencies.

## Features

- **Native `.mindmap` Files**: Create and edit `.mindmap` files directly inside Obsidian (via ribbon icon, command palette, or folder right-click menu) with automatic saving.
- **Multiple Layouts**: Switch seamlessly between **Mind Map** (balanced left/right), **Logic Chart** (right), and **Organization Chart** (top-down).
- **Direct Inline Editing & Shortcuts**:
  - Double-click or `F2`: edit node text inline (multi-line with `Shift+Enter`, full IME support).
  - `Tab`: add child node; `Enter` / `Shift+Enter`: add sibling after/before.
  - `Delete` / `Backspace`: delete selected node; `Space`: collapse/expand branch.
  - `Alt + ↑ / ↓`: reorder siblings; Arrow keys: navigate nodes; `Ctrl/Cmd + Z / Y`: undo/redo.
- **Drag & Drop Reordering + Floating Nodes**:
  - Drag any branch onto another node to reorder (`before` / `after`) or reparent (`child`).
  - Double-click empty canvas (or right-click / toolbar button) to create **floating nodes**.
  - Drag any branch out to empty canvas to **detach** it (with its subtree) into a floating node, or drag a floating node back onto any tree node to **re-attach** it.
- **Auto-Wrap & Resizable Nodes**:
  - Long text automatically wraps at the configurable **Max node width** (default `260px`).
  - Drag the bottom-right corner handle of any node to resize its box (double-click handle to reset).
- **Obsidian Integration & Export**:
  - Supports clickable `[[wikilinks]]` inside nodes.
  - Convert existing `.md` notes into `.mindmap` files (`Convert to Mind Map (.mindmap)`).
  - Export mind maps to **PNG** (clipboard), standalone **SVG**, or **Markdown**.

## Installation (No Build Required)

1. Go to the **Releases** page of this repository and download the latest 3 files:
   - `main.js`
   - `manifest.json`
   - `styles.css`
2. Place them into your Obsidian vault plugin directory:
   ```text
   <your-vault>/.obsidian/plugins/obsidian-mindcraft/
     ├── main.js
     ├── manifest.json
     └── styles.css
   ```
3. In Obsidian, open **Settings → Community plugins**, reload plugins, and enable **MindCraft**.

## Development

```bash
npm install
npm test
npm run build
```
