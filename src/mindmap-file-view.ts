import {
    Menu,
    Notice,
    setIcon,
    TextFileView,
    WorkspaceLeaf,
} from 'obsidian';
import { BRANCH_PALETTE, MM_VIEW_TYPE } from './constants';
import MindMapPlugin from './main';
import {
    createDefaultDocument,
    exportToMarkdown,
    findNodeInDoc,
    isAnyRootId,
    isFloatingRootId,
    LayoutMode,
    MindMapDocument,
    parseDocument,
    serializeDocument,
} from './model/mindmap-model';
import { MindMapCanvas } from './engine/mindmap-canvas';
import { buildStandaloneSvg, copyLayoutPngToClipboard } from './export';

export class MindMapFileView extends TextFileView {
    private plugin: MindMapPlugin;
    private doc: MindMapDocument;
    private canvas: MindMapCanvas | null = null;
    private undoBtn: HTMLButtonElement | null = null;
    private redoBtn: HTMLButtonElement | null = null;
    private layoutSelect: HTMLSelectElement | null = null;

    constructor(leaf: WorkspaceLeaf, plugin: MindMapPlugin) {
        super(leaf);
        this.plugin = plugin;
        this.doc = createDefaultDocument('Central Topic', plugin.settings.defaultLayout);
    }

    getViewType(): string {
        return MM_VIEW_TYPE;
    }

    getDisplayText(): string {
        return this.file ? this.file.basename : 'Mind Map';
    }

    getIcon(): string {
        return 'git-fork';
    }

    getViewData(): string {
        return serializeDocument(this.doc);
    }

    setViewData(data: string, clear: boolean): void {
        const fallbackTitle = this.file?.basename || 'Central Topic';
        this.doc = parseDocument(data, fallbackTitle, this.plugin.settings.defaultLayout);
        this.canvas?.setDocument(this.doc, clear, clear);
        this.syncToolbarState();
    }

    clear(): void {
        this.doc = createDefaultDocument('Central Topic', this.plugin.settings.defaultLayout);
        this.canvas?.setDocument(this.doc, true, true);
        this.syncToolbarState();
    }

    updateSettings(): void {
        this.canvas?.updateLayoutOptions(
            {
                horizontalGap: this.plugin.settings.horizontalGap,
                verticalGap: this.plugin.settings.verticalGap,
            },
            this.plugin.settings.maxNodeWidth
        );
    }

    async onOpen(): Promise<void> {
        const { contentEl } = this;
        contentEl.empty();
        contentEl.addClass('omm-view-root');

        const host = contentEl.createDiv({ cls: 'omm-canvas-host' });

        this.canvas = new MindMapCanvas({
            container: host,
            layoutOptions: {
                horizontalGap: this.plugin.settings.horizontalGap,
                verticalGap: this.plugin.settings.verticalGap,
            },
            maxNodeWidth: this.plugin.settings.maxNodeWidth,
            onDocumentChange: (nextDoc) => {
                this.doc = nextDoc;
                this.requestSave();
                this.syncToolbarState();
            },
            onOpenLink: (linkTarget, newLeaf) => {
                const sourcePath = this.file?.path ?? '';
                void this.app.workspace.openLinkText(linkTarget, sourcePath, newLeaf);
            },
            onNodeContextMenu: (nodeId, event) => {
                this.showNodeMenu(nodeId, event);
            },
            onCanvasContextMenu: (worldX, worldY, event) => {
                this.showCanvasMenu(worldX, worldY, event);
            },
            onStateChange: () => {
                this.syncToolbarState();
            },
        });

        this.buildToolbar(contentEl);
        this.buildMobileBar(contentEl);
        this.buildHintBar(contentEl);

        this.canvas.setDocument(this.doc, true, true);
        this.syncToolbarState();
    }

    async onClose(): Promise<void> {
        this.canvas?.destroy();
        this.canvas = null;
    }

    onPaneMenu(menu: Menu, source: string): void {
        super.onPaneMenu(menu, source);
        menu.addSeparator();
        menu.addItem((item) =>
            item
                .setIcon('maximize-2')
                .setTitle('Fit to view')
                .onClick(() => this.canvas?.fitToView())
        );
        menu.addItem((item) =>
            item
                .setIcon('image-file')
                .setTitle('Copy PNG to clipboard')
                .onClick(() => void copyLayoutPngToClipboard(this.canvas?.getLayout() ?? null, this.contentEl))
        );
        menu.addItem((item) =>
            item
                .setIcon('file-code')
                .setTitle('Export as SVG')
                .onClick(() => void this.exportAsSvgFile())
        );
        menu.addItem((item) =>
            item
                .setIcon('file-text')
                .setTitle('Export as Markdown')
                .onClick(() => void this.exportAsMarkdownFile())
        );
    }

    async exportAsMarkdownFile(): Promise<void> {
        if (!this.file) return;
        const folder = this.file.parent?.path ?? '';
        const base = this.file.basename;
        const targetPath = this.getUniquePath(folder, base, 'md');
        const md = exportToMarkdown(this.doc);
        const created = await this.app.vault.create(targetPath, md);
        new Notice(`Exported Markdown to ${created.path}`);
        await this.app.workspace.getLeaf(true).openFile(created);
    }

    async exportAsSvgFile(): Promise<void> {
        const layout = this.canvas?.getLayout();
        if (!this.file || !layout) return;
        const folder = this.file.parent?.path ?? '';
        const base = this.file.basename;
        const targetPath = this.getUniquePath(folder, base, 'svg');
        const svg = buildStandaloneSvg(layout, this.contentEl);
        const created = await this.app.vault.create(targetPath, svg);
        new Notice(`Exported SVG to ${created.path}`);
    }

    private getUniquePath(folder: string, base: string, ext: string): string {
        const prefix = folder ? `${folder}/` : '';
        let candidate = `${prefix}${base}.${ext}`;
        let i = 1;
        while (this.app.vault.getAbstractFileByPath(candidate)) {
            candidate = `${prefix}${base} ${i}.${ext}`;
            i++;
        }
        return candidate;
    }

    private buildToolbar(parent: HTMLElement): void {
        const bar = parent.createDiv({ cls: 'omm-toolbar' });

        // Undo / Redo
        this.undoBtn = bar.createEl('button', { cls: 'omm-tb-btn', attr: { 'aria-label': 'Undo (Ctrl+Z)' } });
        setIcon(this.undoBtn, 'undo-2');
        this.undoBtn.addEventListener('click', () => this.canvas?.undo());

        this.redoBtn = bar.createEl('button', { cls: 'omm-tb-btn', attr: { 'aria-label': 'Redo (Ctrl+Y)' } });
        setIcon(this.redoBtn, 'redo-2');
        this.redoBtn.addEventListener('click', () => this.canvas?.redo());

        bar.createDiv({ cls: 'omm-tb-sep' });

        // Add child / Add sibling
        const childBtn = bar.createEl('button', { cls: 'omm-tb-btn', attr: { 'aria-label': 'Add child (Tab)' } });
        setIcon(childBtn, 'corner-down-right');
        childBtn.addEventListener('click', () => this.canvas?.addChild());

        const sibBtn = bar.createEl('button', { cls: 'omm-tb-btn', attr: { 'aria-label': 'Add sibling (Enter)' } });
        setIcon(sibBtn, 'plus');
        sibBtn.addEventListener('click', () => this.canvas?.addSibling());

        const floatBtn = bar.createEl('button', { cls: 'omm-tb-btn', attr: { 'aria-label': 'Add floating topic (Double-click canvas)' } });
        setIcon(floatBtn, 'sticky-note');
        floatBtn.addEventListener('click', () => this.canvas?.addFloating());

        bar.createDiv({ cls: 'omm-tb-sep' });

        // Layout switcher
        this.layoutSelect = bar.createEl('select', { cls: 'omm-tb-select', attr: { 'aria-label': 'Layout' } });
        this.layoutSelect.createEl('option', { value: 'mindmap', text: 'Mind Map' });
        this.layoutSelect.createEl('option', { value: 'right', text: 'Logic Chart' });
        this.layoutSelect.createEl('option', { value: 'org', text: 'Org Chart' });
        this.layoutSelect.value = this.doc.layout;
        this.layoutSelect.addEventListener('change', () => {
            const val = this.layoutSelect?.value as LayoutMode;
            this.canvas?.setLayout(val);
            this.canvas?.focus();
        });

        bar.createDiv({ cls: 'omm-tb-sep' });

        // Zoom controls
        const zoomOutBtn = bar.createEl('button', { cls: 'omm-tb-btn', attr: { 'aria-label': 'Zoom out (Ctrl+-)' } });
        setIcon(zoomOutBtn, 'zoom-out');
        zoomOutBtn.addEventListener('click', () => this.canvas?.zoomOut());

        const fitBtn = bar.createEl('button', { cls: 'omm-tb-btn', attr: { 'aria-label': 'Fit to view (Ctrl+0)' } });
        setIcon(fitBtn, 'maximize-2');
        fitBtn.addEventListener('click', () => this.canvas?.fitToView());

        const zoomInBtn = bar.createEl('button', { cls: 'omm-tb-btn', attr: { 'aria-label': 'Zoom in (Ctrl++)' } });
        setIcon(zoomInBtn, 'zoom-in');
        zoomInBtn.addEventListener('click', () => this.canvas?.zoomIn());

        bar.createDiv({ cls: 'omm-tb-sep' });

        // Export menu button
        const exportBtn = bar.createEl('button', { cls: 'omm-tb-btn', attr: { 'aria-label': 'Export' } });
        setIcon(exportBtn, 'download');
        exportBtn.addEventListener('click', (e) => {
            const menu = new Menu();
            menu.addItem((item) =>
                item
                    .setIcon('image-file')
                    .setTitle('Copy PNG to clipboard')
                    .onClick(() => void copyLayoutPngToClipboard(this.canvas?.getLayout() ?? null, this.contentEl))
            );
            menu.addItem((item) =>
                item
                    .setIcon('file-code')
                    .setTitle('Export as SVG')
                    .onClick(() => void this.exportAsSvgFile())
            );
            menu.addItem((item) =>
                item
                    .setIcon('file-text')
                    .setTitle('Export as Markdown')
                    .onClick(() => void this.exportAsMarkdownFile())
            );
            menu.showAtMouseEvent(e);
        });
    }

    private buildMobileBar(parent: HTMLElement): void {
        const bar = parent.createDiv({ cls: 'omm-mobile-bar' });

        const addBtn = (icon: string, label: string, handler: (e: MouseEvent) => void) => {
            const btn = bar.createEl('button', {
                cls: 'omm-mobile-btn',
                attr: { 'aria-label': label },
            });
            setIcon(btn, icon);
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                handler(e);
            });
        };

        addBtn('corner-down-right', 'Add child', () => this.canvas?.addChild());
        addBtn('plus', 'Add sibling', () => this.canvas?.addSibling());
        addBtn('sticky-note', 'Add floating topic', () => this.canvas?.addFloating());
        addBtn('unlink', 'Detach topic', () => this.canvas?.detachNode());
        addBtn('fold-vertical', 'Toggle collapse', () => this.canvas?.toggleCollapse());
        addBtn('trash-2', 'Delete topic', () => this.canvas?.deleteSelected());
        addBtn('more-horizontal', 'More options', (e) => {
            const selectedId = this.canvas?.getSelectedId();
            if (selectedId) {
                this.canvas?.resetGestures();
                this.showNodeMenu(selectedId, e);
            }
        });
    }

    private buildHintBar(parent: HTMLElement): void {
        const hint = parent.createDiv({ cls: 'omm-hint-bar' });
        hint.textContent = 'Tab 子级 · Enter 同级 · 双击空白新建自由节点 · 拖出空白拆分 / 拖回主树拼接 · Ctrl+Z 撤销';
    }

    private syncToolbarState(): void {
        if (this.undoBtn) {
            this.undoBtn.disabled = !(this.canvas?.canUndo() ?? false);
        }
        if (this.redoBtn) {
            this.redoBtn.disabled = !(this.canvas?.canRedo() ?? false);
        }
        if (this.layoutSelect) {
            this.layoutSelect.value = this.doc.layout;
        }
    }

    private showCanvasMenu(worldX: number, worldY: number, event: MouseEvent): void {
        this.canvas?.resetGestures();
        const menu = new Menu();
        menu.addItem((item) =>
            item
                .setIcon('sticky-note')
                .setTitle('Add floating topic here')
                .onClick(() => this.canvas?.addFloating(worldX, worldY))
        );
        menu.addItem((item) =>
            item
                .setIcon('maximize-2')
                .setTitle('Fit to view')
                .onClick(() => this.canvas?.fitToView())
        );
        menu.showAtMouseEvent(event);
    }

    private showNodeMenu(nodeId: string, event: MouseEvent): void {
        this.canvas?.resetGestures();
        const node = findNodeInDoc(this.doc, nodeId);
        if (!node) return;
        const isMainRoot = nodeId === this.doc.root.id;
        const isFloatingRoot = isFloatingRootId(this.doc, nodeId);
        const isRoot = isAnyRootId(this.doc, nodeId);

        const menu = new Menu();
        menu.addItem((item) =>
            item
                .setIcon('pencil')
                .setTitle('Edit topic (F2)')
                .onClick(() => this.canvas?.startEditing(nodeId, false))
        );
        menu.addItem((item) =>
            item
                .setIcon('corner-down-right')
                .setTitle('Add child (Tab)')
                .onClick(() => this.canvas?.addChild(nodeId))
        );
        if (!isRoot) {
            menu.addItem((item) =>
                item
                    .setIcon('plus')
                    .setTitle('Add sibling (Enter)')
                    .onClick(() => this.canvas?.addSibling(nodeId, false))
            );
            menu.addItem((item) =>
                item
                    .setIcon('unlink')
                    .setTitle('Detach as floating topic')
                    .onClick(() => this.canvas?.detachNode(nodeId))
            );
        }
        if (node.children.length > 0) {
            menu.addItem((item) =>
                item
                    .setIcon(node.collapsed ? 'unfold-vertical' : 'fold-vertical')
                    .setTitle(node.collapsed ? 'Expand branch (Space)' : 'Collapse branch (Space)')
                    .onClick(() => this.canvas?.toggleCollapse(nodeId))
            );
        }

        menu.addSeparator();
        const colorNames = ['Blue', 'Teal', 'Amber', 'Coral', 'Purple', 'Sky', 'Orange', 'Cyan'];
        BRANCH_PALETTE.forEach((hex, idx) => {
            menu.addItem((item) =>
                item
                    .setIcon(node.color === hex ? 'check' : 'palette')
                    .setTitle(`Color: ${colorNames[idx] ?? hex}`)
                    .onClick(() => this.canvas?.setColor(nodeId, hex))
            );
        });
        if (node.color) {
            menu.addItem((item) =>
                item
                    .setIcon('rotate-ccw')
                    .setTitle('Reset color')
                    .onClick(() => this.canvas?.setColor(nodeId, undefined))
            );
        }
        if (node.width || node.height) {
            menu.addItem((item) =>
                item
                    .setIcon('minimize-2')
                    .setTitle('Reset box size')
                    .onClick(() => this.canvas?.resetNodeSize(nodeId))
            );
        }

        if (!isMainRoot) {
            menu.addSeparator();
            menu.addItem((item) =>
                item
                    .setIcon('trash-2')
                    .setTitle(isFloatingRoot ? 'Delete floating topic (Delete)' : 'Delete topic (Delete)')
                    .onClick(() => this.canvas?.deleteSelected(nodeId))
            );
        }

        menu.showAtMouseEvent(event);
    }
}
