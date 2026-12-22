# MindCraft

A native, lightweight interactive mind map editor (`.mindmap`) for Obsidian, built with a custom SVG + HTML engine, zero runtime dependencies, and full desktop + mobile support.

## Features

- **Native `.mindmap` Files**: Create and edit `.mindmap` files directly inside your vault (via ribbon icon, command palette, or folder context menu) with automatic saving.
- **Multiple Layouts**: Switch seamlessly between **Mind Map** (balanced left/right), **Logic Chart** (right), and **Organization Chart** (top-down).
- **Direct Inline Editing & Keyboard Shortcuts**:
  - Double-click or `F2`: edit node text inline (multi-line with `Shift+Enter`, full IME composition support).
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
- **Mobile Touch Support**:
  - Two-finger pinch-to-zoom and pan, single-finger canvas pan, long-press node menu, and a bottom quick-action bar for touch devices.
- **Vault Integration & Export**:
  - Clickable `[[wikilinks]]` inside nodes.
  - Convert existing `.md` notes into `.mindmap` files (`Convert current Markdown note to mind map`).
  - Export mind maps to **PNG** (clipboard), standalone **SVG**, or **Markdown**.

## Installation

### Manual Installation (No Build Required)
1. Download `main.js`, `manifest.json`, and `styles.css` from the [Releases](https://github.com/mrybing/obsidian-mindcraft/releases) page.
2. Copy all three files into your vault plugin folder:
   ```text
   <your-vault>/.obsidian/plugins/mindcraft/
     ├── main.js
     ├── manifest.json
     └── styles.css
   ```
3. Reload Obsidian and enable **MindCraft** in **Settings → Community plugins**.

### Mobile / Beta Installation via BRAT
1. Install **BRAT** from Obsidian Community plugins.
2. Open BRAT settings → **Add Beta plugin** → enter `https://github.com/mrybing/obsidian-mindcraft`.
3. Enable **MindCraft** in **Settings → Community plugins**.

## Development

```bash
npm install
npm test
npm run build
```
