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

### Option 1: Install via BRAT (Recommended for Desktop & Mobile)

Before MindCraft is listed in the official Obsidian Community Plugins directory, the easiest way to install it on both **Desktop and Mobile** (with automatic updates) is via [BRAT](https://github.com/TfTHacker/obsidian42-brat):

1. Open Obsidian **Settings → Community plugins → Browse**, search for **BRAT**, install and enable it.
2. Open **Settings → BRAT → Add Beta plugin**.
3. Paste this repository URL:
   ```text
   https://github.com/mrybing/obsidian-mindcraft
   ```
4. Click **Add Plugin**, then enable **MindCraft** in **Settings → Community plugins**.

### Option 2: Manual Installation from GitHub Releases (No Build Required)

1. Open the [Releases](https://github.com/mrybing/obsidian-mindcraft/releases) page and download the 3 required files from the latest release (or download and unzip `mindcraft.zip`):
   - `main.js`
   - `manifest.json`
   - `styles.css`
2. Place them into your Obsidian vault's plugin directory:
   ```text
   <your-vault>/.obsidian/plugins/mindcraft/
     ├── main.js
     ├── manifest.json
     └── styles.css
   ```
3. Restart or reload Obsidian, then enable **MindCraft** in **Settings → Community plugins**.

## Development

```bash
npm install
npm test
npm run build
```
