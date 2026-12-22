import {
    addChildNode,
    addFloatingNode,
    addSiblingNode,
    BranchSide,
    canMoveNode,
    countDescendants,
    deleteNode,
    detachNodeToFloating,
    DropPosition,
    findNodeInDoc,
    HistoryStack,
    isAnyRootId,
    isFloatingRootId,
    LayoutMode,
    MindMapDocument,
    MindMapNode,
    moveNode,
    reorderSibling,
    setLayoutMode,
    setNodeColor,
    setNodeSize,
    toggleNodeCollapse,
    updateNodeText,
} from '../model/mindmap-model';
import {
    buildEdgePath,
    computeLayout,
    DEFAULT_LAYOUT_OPTIONS,
    LayoutNode,
    LayoutOptions,
    LayoutResult,
    NodeSize,
} from './layout';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DRAG_THRESHOLD_PX = 5;
const TOUCH_DRAG_THRESHOLD_PX = 8;
const MIN_SCALE = 0.2;
const MAX_SCALE = 3.0;
const WIKILINK_RE = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;

export interface MindMapCanvasOptions {
    container: HTMLElement;
    layoutOptions?: Partial<LayoutOptions>;
    maxNodeWidth?: number;
    onDocumentChange: (doc: MindMapDocument) => void;
    onOpenLink?: (linkTarget: string, newLeaf: boolean) => void;
    onNodeContextMenu?: (nodeId: string, event: MouseEvent) => void;
    onCanvasContextMenu?: (worldX: number, worldY: number, event: MouseEvent) => void;
    onStateChange?: () => void;
}

interface DropCandidate {
    targetId: string;
    targetEl: HTMLElement;
    position: DropPosition;
    preferredSide?: BranchSide;
    invalidReason: string | null;
}

export class MindMapCanvas {
    private container: HTMLElement;
    private options: MindMapCanvasOptions;
    private layoutOptions: LayoutOptions;
    private maxNodeWidth: number;

    private viewportEl: HTMLDivElement;
    private worldEl: HTMLDivElement;
    private edgesSvg: SVGSVGElement;
    private nodesLayer: HTMLDivElement;
    private indicatorOverlay: SVGSVGElement;
    private measureEl: HTMLDivElement;

    private doc: MindMapDocument | null = null;
    private layout: LayoutResult | null = null;
    private history = new HistoryStack(100);

    private tx = 0;
    private ty = 0;
    private scale = 1;

    private selectedId: string | null = null;
    private editingId: string | null = null;
    private editorCleanup: (() => void) | null = null;
    private isComposing = false;
    private committing = false;

    // Pan state
    private panning = false;
    private panStartX = 0;
    private panStartY = 0;
    private panOriginTx = 0;
    private panOriginTy = 0;

    // Drag-to-reorder state
    private dragActive = false;
    private dragging = false;
    private suppressClick = false;
    private dragPointerId: number | null = null;
    private dragStartX = 0;
    private dragStartY = 0;
    private dragOffsetWorldX = 0;
    private dragOffsetWorldY = 0;
    private dragSrcId: string | null = null;
    private dragSrcEl: HTMLElement | null = null;
    private ghostEl: HTMLDivElement | null = null;
    private currentDrop: DropCandidate | null = null;

    // Corner resize state
    private resizing = false;
    private resizeNodeId: string | null = null;
    private resizePointerId: number | null = null;
    private resizeStartX = 0;
    private resizeStartY = 0;
    private resizeOriginWidth = 0;
    private resizeOriginHeight = 0;
    private resizeSnapshotDoc: MindMapDocument | null = null;
    private resizeCurrentWidth = 0;
    private resizeCurrentHeight = 0;

    // Touch pinch-to-zoom & pointer tracking state
    private touchPointers = new Map<number, { x: number; y: number }>();
    private pinching = false;
    private pinchLastDist = 0;
    private pinchLastMidX = 0;
    private pinchLastMidY = 0;
    private lastPointerType: string = 'mouse';
    private windowPointerListening = false;

    // Bound listeners
    private onWheelBound: (e: WheelEvent) => void;
    private onPointerDownBound: (e: PointerEvent) => void;
    private onPointerMoveBound: (e: PointerEvent) => void;
    private onPointerUpBound: (e: PointerEvent) => void;
    private onClickBound: (e: MouseEvent) => void;
    private onDblClickBound: (e: MouseEvent) => void;
    private onContextMenuBound: (e: MouseEvent) => void;
    private onKeyDownBound: (e: KeyboardEvent) => void;
    private onDragStartBound: (e: DragEvent) => void;
    private onWindowBlurBound: () => void;

    constructor(options: MindMapCanvasOptions) {
        this.options = options;
        this.container = options.container;
        this.layoutOptions = { ...DEFAULT_LAYOUT_OPTIONS, ...options.layoutOptions };
        this.maxNodeWidth = options.maxNodeWidth ?? 260;

        this.viewportEl = document.createElement('div');
        this.viewportEl.className = 'omm-viewport';
        this.viewportEl.setAttribute('tabindex', '0');

        this.worldEl = document.createElement('div');
        this.worldEl.className = 'omm-world';

        this.edgesSvg = document.createElementNS(SVG_NS, 'svg');
        this.edgesSvg.classList.add('omm-edges-svg');

        this.nodesLayer = document.createElement('div');
        this.nodesLayer.className = 'omm-nodes-layer';

        this.worldEl.appendChild(this.edgesSvg);
        this.worldEl.appendChild(this.nodesLayer);

        this.indicatorOverlay = document.createElementNS(SVG_NS, 'svg');
        this.indicatorOverlay.classList.add('omm-indicator-overlay');

        this.measureEl = document.createElement('div');
        this.measureEl.className = 'omm-measure-node';

        this.viewportEl.appendChild(this.worldEl);
        this.viewportEl.appendChild(this.indicatorOverlay);
        this.viewportEl.appendChild(this.measureEl);
        this.container.appendChild(this.viewportEl);

        this.onWheelBound = this.handleWheel.bind(this);
        this.onPointerDownBound = this.handlePointerDown.bind(this);
        this.onPointerMoveBound = this.handlePointerMove.bind(this);
        this.onPointerUpBound = this.handlePointerUp.bind(this);
        this.onClickBound = this.handleClick.bind(this);
        this.onDblClickBound = this.handleDblClick.bind(this);
        this.onContextMenuBound = this.handleContextMenu.bind(this);
        this.onKeyDownBound = this.handleKeyDown.bind(this);
        this.onDragStartBound = (e: DragEvent) => e.preventDefault();
        this.onWindowBlurBound = () => this.resetGestures();

        this.viewportEl.addEventListener('wheel', this.onWheelBound, { passive: false });
        this.viewportEl.addEventListener('pointerdown', this.onPointerDownBound);
        this.viewportEl.addEventListener('click', this.onClickBound);
        this.viewportEl.addEventListener('dblclick', this.onDblClickBound);
        this.viewportEl.addEventListener('contextmenu', this.onContextMenuBound);
        this.viewportEl.addEventListener('keydown', this.onKeyDownBound);
        this.viewportEl.addEventListener('dragstart', this.onDragStartBound);
        window.addEventListener('blur', this.onWindowBlurBound);
    }

    destroy(): void {
        this.closeEditor(false);
        this.resetGestures();
        this.viewportEl.removeEventListener('wheel', this.onWheelBound);
        this.viewportEl.removeEventListener('pointerdown', this.onPointerDownBound);
        this.viewportEl.removeEventListener('click', this.onClickBound);
        this.viewportEl.removeEventListener('dblclick', this.onDblClickBound);
        this.viewportEl.removeEventListener('contextmenu', this.onContextMenuBound);
        this.viewportEl.removeEventListener('keydown', this.onKeyDownBound);
        this.viewportEl.removeEventListener('dragstart', this.onDragStartBound);
        window.removeEventListener('blur', this.onWindowBlurBound);
        this.viewportEl.remove();
    }

    updateLayoutOptions(opts: Partial<LayoutOptions>, maxNodeWidth?: number): void {
        this.layoutOptions = { ...this.layoutOptions, ...opts };
        if (maxNodeWidth !== undefined && Number.isFinite(maxNodeWidth) && maxNodeWidth >= 80) {
            this.maxNodeWidth = maxNodeWidth;
        }
        this.render();
    }

    setDocument(doc: MindMapDocument, shouldFit = false, clearHistory = false): void {
        this.closeEditor(false);
        if (clearHistory) {
            this.history.clear();
        }
        this.doc = doc;
        if (!this.selectedId || !findNodeInDoc(doc, this.selectedId)) {
            this.selectedId = doc.root.id;
        }
        this.render();
        if (shouldFit) {
            window.requestAnimationFrame(() => this.fitToView());
        }
        this.options.onStateChange?.();
    }

    getDocument(): MindMapDocument | null {
        return this.doc;
    }

    getLayout(): LayoutResult | null {
        return this.layout;
    }

    getSelectedId(): string | null {
        return this.selectedId;
    }

    canUndo(): boolean {
        return this.history.canUndo();
    }

    canRedo(): boolean {
        return this.history.canRedo();
    }

    focus(): void {
        this.viewportEl.focus({ preventScroll: true });
    }

    // ---- Public commands (used by toolbar & context menu) ----

    setLayout(mode: LayoutMode): void {
        if (!this.doc || this.doc.layout === mode) return;
        this.applyMutation(setLayoutMode(this.doc, mode));
        window.requestAnimationFrame(() => this.fitToView());
    }

    undo(): void {
        if (!this.doc) return;
        const prev = this.history.undo(this.doc);
        if (!prev) return;
        this.closeEditor(false);
        this.doc = prev;
        if (!this.selectedId || !findNodeInDoc(prev, this.selectedId)) {
            this.selectedId = prev.root.id;
        }
        this.render();
        this.options.onDocumentChange(this.doc);
        this.options.onStateChange?.();
    }

    redo(): void {
        if (!this.doc) return;
        const next = this.history.redo(this.doc);
        if (!next) return;
        this.closeEditor(false);
        this.doc = next;
        if (!this.selectedId || !findNodeInDoc(next, this.selectedId)) {
            this.selectedId = next.root.id;
        }
        this.render();
        this.options.onDocumentChange(this.doc);
        this.options.onStateChange?.();
    }

    addChild(parentId?: string): void {
        if (!this.doc) return;
        const targetId = parentId ?? this.selectedId ?? this.doc.root.id;
        const res = addChildNode(this.doc, targetId, 'New topic');
        if (!res.newNodeId) return;
        this.applyMutation(res.doc, res.newNodeId);
        this.ensureNodeVisible(res.newNodeId);
        this.startEditing(res.newNodeId, true);
    }

    addSibling(siblingId?: string, before = false): void {
        if (!this.doc) return;
        const targetId = siblingId ?? this.selectedId ?? this.doc.root.id;
        const res = addSiblingNode(this.doc, targetId, 'New topic', before);
        if (!res.newNodeId) return;
        this.applyMutation(res.doc, res.newNodeId);
        this.ensureNodeVisible(res.newNodeId);
        this.startEditing(res.newNodeId, true);
    }

    deleteSelected(nodeId?: string): void {
        if (!this.doc) return;
        const targetId = nodeId ?? this.selectedId;
        if (!targetId || targetId === this.doc.root.id) return;
        const res = deleteNode(this.doc, targetId);
        this.applyMutation(res.doc, res.nextSelectedId);
    }

    toggleCollapse(nodeId?: string): void {
        if (!this.doc) return;
        const targetId = nodeId ?? this.selectedId;
        if (!targetId) return;
        const next = toggleNodeCollapse(this.doc, targetId);
        if (next !== this.doc) {
            this.applyMutation(next, targetId);
        }
    }

    setColor(nodeId: string, color: string | undefined): void {
        if (!this.doc) return;
        const next = setNodeColor(this.doc, nodeId, color);
        if (next !== this.doc) {
            this.applyMutation(next, nodeId);
        }
    }

    resetNodeSize(nodeId: string): void {
        if (!this.doc) return;
        const next = setNodeSize(this.doc, nodeId, undefined, undefined);
        if (next !== this.doc) {
            this.applyMutation(next, nodeId);
        }
    }

    addFloating(worldX?: number, worldY?: number): void {
        if (!this.doc) return;
        let x = worldX;
        let y = worldY;
        if (x === undefined || y === undefined) {
            const rect = this.viewportEl.getBoundingClientRect();
            const center = this.screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
            const offset = ((this.doc.floating?.length ?? 0) % 5) * 28;
            x = center.x - 60 + offset;
            y = center.y + 120 + offset;
        }
        const res = addFloatingNode(this.doc, x, y, 'Floating Topic');
        this.applyMutation(res.doc, res.newNodeId);
        this.ensureNodeVisible(res.newNodeId);
        this.startEditing(res.newNodeId, true);
    }

    detachNode(nodeId?: string): void {
        if (!this.doc) return;
        const targetId = nodeId ?? this.selectedId;
        if (!targetId || targetId === this.doc.root.id || isFloatingRootId(this.doc, targetId)) return;
        const ln = this.layout?.nodeMap.get(targetId);
        const x = ln ? ln.x + 28 : 120;
        const y = ln ? ln.y + 28 : 120;
        const res = detachNodeToFloating(this.doc, targetId, x, y);
        if (res.ok) {
            this.applyMutation(res.doc, targetId);
            this.focus();
        }
    }

    screenToWorld(clientX: number, clientY: number): { x: number; y: number } {
        const rect = this.viewportEl.getBoundingClientRect();
        return {
            x: (clientX - rect.left - this.tx) / this.scale,
            y: (clientY - rect.top - this.ty) / this.scale,
        };
    }

    startEditing(nodeId?: string, selectAll = false): void {
        if (!this.doc) return;
        const id = nodeId ?? this.selectedId;
        if (!id) return;
        const node = findNodeInDoc(this.doc, id);
        if (!node) return;

        const nodeEl = this.nodesLayer.querySelector(`[data-node-id="${id}"]`) as HTMLElement | null;
        if (!nodeEl) return;

        this.resetGestures();
        this.closeEditor(false);
        this.selectedId = id;
        this.updateSelectionClasses();
        this.editingId = id;
        this.isComposing = false;
        this.committing = false;
        nodeEl.classList.add('is-editing');

        const textEl = nodeEl.querySelector('.omm-node-text') as HTMLElement | null;
        const textarea = document.createElement('textarea');
        textarea.className = 'omm-inline-input';
        textarea.value = node.text;
        textarea.rows = 1;
        const innerW = Math.max(80, (textEl?.offsetWidth ?? 90) + 8);
        const maxEditorW = node.width ? Math.max(60, node.width - 20) : Math.max(120, this.maxNodeWidth - 20);
        textarea.style.width = `${Math.min(innerW, maxEditorW)}px`;

        if (textEl) {
            textEl.style.display = 'none';
        }
        nodeEl.appendChild(textarea);

        const syncTextareaSize = () => {
            textarea.style.height = 'auto';
            textarea.style.height = `${Math.max(20, textarea.scrollHeight)}px`;
        };
        syncTextareaSize();

        const onCompStart = () => {
            this.isComposing = true;
        };
        const onCompEnd = () => {
            this.isComposing = false;
        };
        const onInput = () => {
            if (!node.width) {
                const lines = textarea.value.split('\n');
                const longest = Math.max(...lines.map((l) => l.length));
                const nextW = Math.max(innerW, Math.min(maxEditorW, longest * 10 + 24));
                textarea.style.width = `${nextW}px`;
            }
            syncTextareaSize();
        };
        const onKeyDown = (e: KeyboardEvent) => {
            e.stopPropagation();
            if (this.isComposing || e.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                this.commitEditor(true);
            } else if (e.key === 'Tab') {
                e.preventDefault();
                const currentId = this.editingId;
                this.commitEditor(false);
                if (currentId) {
                    this.addChild(currentId);
                }
            } else if (e.key === 'Escape') {
                e.preventDefault();
                this.closeEditor(true);
            }
        };
        const onBlur = () => {
            if (!this.committing && this.editingId) {
                this.commitEditor(false);
            }
        };
        const onPointerDownStop = (e: PointerEvent) => {
            e.stopPropagation();
        };

        textarea.addEventListener('compositionstart', onCompStart);
        textarea.addEventListener('compositionend', onCompEnd);
        textarea.addEventListener('input', onInput);
        textarea.addEventListener('keydown', onKeyDown);
        textarea.addEventListener('blur', onBlur);
        textarea.addEventListener('pointerdown', onPointerDownStop);

        this.editorCleanup = () => {
            textarea.removeEventListener('compositionstart', onCompStart);
            textarea.removeEventListener('compositionend', onCompEnd);
            textarea.removeEventListener('input', onInput);
            textarea.removeEventListener('keydown', onKeyDown);
            textarea.removeEventListener('blur', onBlur);
            textarea.removeEventListener('pointerdown', onPointerDownStop);
            textarea.remove();
            if (textEl) textEl.style.display = '';
            nodeEl.classList.remove('is-editing');
        };

        textarea.focus();
        if (selectAll) {
            textarea.select();
        } else {
            textarea.setSelectionRange(textarea.value.length, textarea.value.length);
        }
    }

    zoomIn(): void {
        const rect = this.viewportEl.getBoundingClientRect();
        this.zoomAt(rect.width / 2, rect.height / 2, 1.2);
    }

    zoomOut(): void {
        const rect = this.viewportEl.getBoundingClientRect();
        this.zoomAt(rect.width / 2, rect.height / 2, 1 / 1.2);
    }

    fitToView(): void {
        if (!this.layout) return;
        const rect = this.viewportEl.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;

        const { bounds } = this.layout;
        const pad = 64;
        const contentW = Math.max(bounds.width, 1);
        const contentH = Math.max(bounds.height, 1);

        const fitScale = Math.min(
            (rect.width - pad * 2) / contentW,
            (rect.height - pad * 2) / contentH,
            1.25
        );
        this.scale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, fitScale));
        const cx = (bounds.minX + bounds.maxX) / 2;
        const cy = (bounds.minY + bounds.maxY) / 2;
        this.tx = rect.width / 2 - cx * this.scale;
        this.ty = rect.height / 2 - cy * this.scale;
        this.applyTransform();
    }

    // ---- Internal mutation & rendering ----

    private applyMutation(nextDoc: MindMapDocument, nextSelectedId?: string | null): void {
        if (!this.doc) return;
        this.history.push(this.doc);
        this.doc = nextDoc;
        if (nextSelectedId !== undefined) {
            this.selectedId = nextSelectedId;
        }
        this.render();
        this.options.onDocumentChange(this.doc);
        this.options.onStateChange?.();
    }

    private commitEditor(refocusViewport: boolean): void {
        if (!this.editingId || this.committing || !this.doc) return;
        this.committing = true;

        const id = this.editingId;
        const input = this.nodesLayer.querySelector('.omm-inline-input') as HTMLTextAreaElement | null;
        const nextVal = input?.value.trim() ?? '';
        const prevNode = findNodeInDoc(this.doc, id);
        const prevVal = prevNode?.text ?? '';

        this.closeEditor(refocusViewport);

        if (nextVal && nextVal !== prevVal) {
            this.applyMutation(updateNodeText(this.doc, id, nextVal), id);
        }
    }

    private closeEditor(refocusViewport: boolean): void {
        if (this.editorCleanup) {
            this.editorCleanup();
            this.editorCleanup = null;
        }
        this.editingId = null;
        this.isComposing = false;
        this.committing = false;
        if (refocusViewport) {
            this.focus();
        }
    }

    private measureNode(node: MindMapNode, depth: number): NodeSize {
        const cls =
            depth === 0
                ? 'omm-measure-node omm-depth-0'
                : depth === 1
                    ? 'omm-measure-node omm-depth-1'
                    : 'omm-measure-node omm-depth-n';
        this.measureEl.className = cls;
        if (node.width) {
            this.measureEl.style.width = `${node.width}px`;
            this.measureEl.style.maxWidth = `${node.width}px`;
        } else {
            this.measureEl.style.width = 'auto';
            this.measureEl.style.maxWidth = `${this.maxNodeWidth}px`;
        }
        this.measureEl.textContent = this.displayPlainText(node.text) || ' ';
        const measuredW = Math.max(48, Math.ceil(this.measureEl.offsetWidth));
        const measuredH = Math.max(28, Math.ceil(this.measureEl.offsetHeight));
        const width = node.width ? Math.max(60, node.width) : Math.min(measuredW, this.maxNodeWidth);
        const height = node.height ? Math.max(measuredH, node.height) : measuredH;
        return { width, height };
    }

    private displayPlainText(text: string): string {
        return text.replace(WIKILINK_RE, (_m, target: string, alias?: string) => alias || target);
    }

    private render(): void {
        if (!this.doc) return;

        const layout = computeLayout(
            this.doc,
            (node, depth) => this.measureNode(node, depth),
            this.layoutOptions
        );
        this.layout = layout;

        // 1. Render SVG edges
        while (this.edgesSvg.firstChild) {
            this.edgesSvg.removeChild(this.edgesSvg.firstChild);
        }
        for (const edge of layout.edges) {
            const path = document.createElementNS(SVG_NS, 'path');
            path.setAttribute('class', 'omm-edge');
            path.setAttribute('d', buildEdgePath(edge, layout.layout));
            path.setAttribute('stroke', edge.color);
            path.setAttribute('stroke-width', edge.from.depth === 0 ? '2.6' : '2');
            this.edgesSvg.appendChild(path);
        }

        // 2. Render HTML node cards
        this.nodesLayer.empty();
        for (const ln of layout.nodes) {
            const el = this.createNodeElement(ln);
            this.nodesLayer.appendChild(el);
        }

        this.applyTransform();
    }

    private createNodeElement(ln: LayoutNode): HTMLDivElement {
        const el = document.createElement('div');
        const depthCls = ln.depth === 0 ? 'omm-depth-0' : ln.depth === 1 ? 'omm-depth-1' : 'omm-depth-n';
        el.className = `omm-node ${depthCls}`;
        if (ln.node.id === this.selectedId) {
            el.classList.add('is-selected');
        }
        if (ln.node.collapsed) {
            el.classList.add('is-collapsed');
        }
        if (ln.isFloatingRoot) {
            el.classList.add('is-floating-root');
        }
        el.dataset.nodeId = ln.node.id;
        el.dataset.depth = String(ln.depth);
        el.dataset.side = ln.side;
        el.style.left = `${ln.x}px`;
        el.style.top = `${ln.y}px`;
        el.style.width = `${ln.width}px`;
        el.style.minHeight = `${ln.height}px`;
        el.style.setProperty('--omm-branch-color', ln.color);

        const textSpan = document.createElement('div');
        textSpan.className = 'omm-node-text';
        this.renderNodeTextWithLinks(textSpan, ln.node.text);
        el.appendChild(textSpan);

        // Bottom-right corner resize handle
        const resizeHandle = document.createElement('div');
        resizeHandle.className = 'omm-resize-handle';
        resizeHandle.title = 'Drag to resize (double-click to reset)';
        resizeHandle.addEventListener('pointerdown', (e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            this.startResize(ln, e);
        });
        resizeHandle.addEventListener('click', (e) => e.stopPropagation());
        resizeHandle.addEventListener('dblclick', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.resetNodeSize(ln.node.id);
        });
        el.appendChild(resizeHandle);

        if (ln.node.children.length > 0 && ln.depth > 0) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `omm-collapse-btn omm-collapse-${ln.side}`;
            if (ln.node.collapsed) {
                btn.textContent = String(countDescendants(ln.node));
                btn.title = 'Expand branch (Space)';
            } else {
                btn.textContent = '−';
                btn.title = 'Collapse branch (Space)';
            }
            btn.addEventListener('pointerdown', (e) => e.stopPropagation());
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleCollapse(ln.node.id);
            });
            el.appendChild(btn);
        }

        return el;
    }

    private renderNodeTextWithLinks(container: HTMLElement, text: string): void {
        let lastIndex = 0;
        let match: RegExpExecArray | null;
        WIKILINK_RE.lastIndex = 0;

        while ((match = WIKILINK_RE.exec(text)) !== null) {
            if (match.index > lastIndex) {
                container.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
            }
            const target = match[1].trim();
            const label = (match[2] ?? match[1]).trim();
            const a = document.createElement('a');
            a.className = 'omm-wikilink';
            a.textContent = label;
            a.dataset.linkTarget = target;
            a.title = `Open "${target}"`;
            a.addEventListener('pointerdown', (e) => e.stopPropagation());
            a.addEventListener('click', (e) => {
                e.preventDefault();
                e.stopPropagation();
                this.options.onOpenLink?.(target, e.ctrlKey || e.metaKey);
            });
            container.appendChild(a);
            lastIndex = match.index + match[0].length;
        }

        if (lastIndex < text.length) {
            container.appendChild(document.createTextNode(text.slice(lastIndex)));
        } else if (lastIndex === 0) {
            container.textContent = text;
        }
    }

    private updateSelectionClasses(): void {
        const els = this.nodesLayer.querySelectorAll('.omm-node');
        els.forEach((el) => {
            const id = (el as HTMLElement).dataset.nodeId;
            el.classList.toggle('is-selected', id === this.selectedId);
        });
    }

    private applyTransform(): void {
        this.worldEl.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.scale})`;
    }

    private zoomAt(viewX: number, viewY: number, factor: number): void {
        const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, this.scale * factor));
        const ratio = nextScale / this.scale;
        this.tx = viewX - (viewX - this.tx) * ratio;
        this.ty = viewY - (viewY - this.ty) * ratio;
        this.scale = nextScale;
        this.applyTransform();
    }

    private ensureNodeVisible(nodeId: string): void {
        if (!this.layout) return;
        const ln = this.layout.nodeMap.get(nodeId);
        if (!ln) return;
        const rect = this.viewportEl.getBoundingClientRect();
        const pad = 48;

        const left = ln.x * this.scale + this.tx;
        const right = (ln.x + ln.width) * this.scale + this.tx;
        const top = ln.y * this.scale + this.ty;
        const bottom = (ln.y + ln.height) * this.scale + this.ty;

        let dx = 0;
        let dy = 0;
        if (left < pad) dx = pad - left;
        else if (right > rect.width - pad) dx = rect.width - pad - right;
        if (top < pad) dy = pad - top;
        else if (bottom > rect.height - pad) dy = rect.height - pad - bottom;

        if (dx !== 0 || dy !== 0) {
            this.tx += dx;
            this.ty += dy;
            this.applyTransform();
        }
    }

    // ---- Pointer, Pan, Drag-to-Reorder ----

    private handleWheel(e: WheelEvent): void {
        e.preventDefault();
        const rect = this.viewportEl.getBoundingClientRect();
        if (e.shiftKey) {
            // Horizontal/vertical pan with Shift + wheel
            this.tx -= e.deltaX || e.deltaY;
            this.applyTransform();
            return;
        }
        const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
        this.zoomAt(e.clientX - rect.left, e.clientY - rect.top, factor);
    }

    private attachWindowPointerListeners(): void {
        if (this.windowPointerListening) return;
        this.windowPointerListening = true;
        window.addEventListener('pointermove', this.onPointerMoveBound, true);
        window.addEventListener('pointerup', this.onPointerUpBound, true);
        window.addEventListener('pointercancel', this.onPointerUpBound, true);
    }

    private detachWindowPointerListenersIfIdle(): void {
        if (!this.windowPointerListening) return;
        if (
            this.touchPointers.size > 0 ||
            this.pinching ||
            this.panning ||
            this.dragActive ||
            this.resizing
        ) {
            return;
        }
        this.windowPointerListening = false;
        window.removeEventListener('pointermove', this.onPointerMoveBound, true);
        window.removeEventListener('pointerup', this.onPointerUpBound, true);
        window.removeEventListener('pointercancel', this.onPointerUpBound, true);
    }

    resetGestures(): void {
        this.touchPointers.clear();
        this.pinching = false;
        this.cancelDrag();
        this.cancelResize();
        this.stopPan();
        this.detachWindowPointerListenersIfIdle();
    }

    private handlePointerDown(e: PointerEvent): void {
        this.lastPointerType = e.pointerType || 'mouse';
        if (this.editingId) return;
        const target = e.target as Element | null;
        if (!target) return;

        // Track touch pointers for two-finger pinch-to-zoom on mobile.
        if (e.pointerType === 'touch') {
            if (e.isPrimary && !this.pinching && !this.dragging && !this.panning && !this.resizing) {
                // Guard against stale pointer IDs if a prior touch ended outside the window or behind a modal.
                this.touchPointers.clear();
            }
            this.touchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            this.attachWindowPointerListeners();

            if (this.touchPointers.size >= 2) {
                this.cancelDrag();
                this.cancelResize();
                this.stopPan();
                const pts = Array.from(this.touchPointers.values());
                this.pinching = true;
                this.pinchLastDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
                this.pinchLastMidX = (pts[0].x + pts[1].x) / 2;
                this.pinchLastMidY = (pts[0].y + pts[1].y) / 2;
                return;
            }
        }

        // Middle mouse button always pans
        if (e.button === 1) {
            e.preventDefault();
            this.startPan(e);
            return;
        }
        if (e.button !== 0) return;

        const nodeEl = target.closest('.omm-node') as HTMLElement | null;
        if (nodeEl && nodeEl.dataset.nodeId) {
            const nodeId = nodeEl.dataset.nodeId;

            if (this.doc && nodeId !== this.doc.root.id) {
                this.dragActive = true;
                this.dragging = false;
                this.suppressClick = false;
                this.dragPointerId = e.pointerId;
                this.dragStartX = e.clientX;
                this.dragStartY = e.clientY;
                const worldPt = this.screenToWorld(e.clientX, e.clientY);
                const ln = this.layout?.nodeMap.get(nodeId);
                this.dragOffsetWorldX = ln ? worldPt.x - ln.x : 40;
                this.dragOffsetWorldY = ln ? worldPt.y - ln.y : 16;
                this.dragSrcId = nodeId;
                this.dragSrcEl = nodeEl;
                this.attachWindowPointerListeners();
            }
            return;
        }

        // Drag on empty canvas -> pan
        this.startPan(e);
    }

    private startPan(e: PointerEvent): void {
        this.panning = true;
        this.panStartX = e.clientX;
        this.panStartY = e.clientY;
        this.panOriginTx = this.tx;
        this.panOriginTy = this.ty;
        this.viewportEl.classList.add('is-panning');
        this.attachWindowPointerListeners();
    }

    private stopPan(): void {
        if (!this.panning) return;
        this.panning = false;
        this.viewportEl.classList.remove('is-panning');
        this.detachWindowPointerListenersIfIdle();
    }

    private startResize(ln: LayoutNode, e: PointerEvent): void {
        if (!this.doc) return;
        this.closeEditor(false);
        this.selectedId = ln.node.id;
        this.updateSelectionClasses();

        this.resizing = true;
        this.resizeNodeId = ln.node.id;
        this.resizePointerId = e.pointerId;
        this.resizeStartX = e.clientX;
        this.resizeStartY = e.clientY;
        this.resizeOriginWidth = ln.width;
        this.resizeOriginHeight = ln.height;
        this.resizeCurrentWidth = ln.width;
        this.resizeCurrentHeight = ln.height;
        this.resizeSnapshotDoc = this.doc;

        this.viewportEl.classList.add('is-resizing');
        this.attachWindowPointerListeners();
    }

    private cancelResize(): void {
        if (!this.resizing) return;
        this.resizing = false;
        this.resizeNodeId = null;
        this.resizePointerId = null;
        this.resizeSnapshotDoc = null;
        this.viewportEl.classList.remove('is-resizing');
        this.detachWindowPointerListenersIfIdle();
    }

    private handlePointerMove(e: PointerEvent): void {
        if (e.pointerType === 'touch' && this.touchPointers.has(e.pointerId)) {
            this.touchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (this.pinching && this.touchPointers.size >= 2) {
                e.preventDefault();
                const pts = Array.from(this.touchPointers.values());
                const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
                const midX = (pts[0].x + pts[1].x) / 2;
                const midY = (pts[0].y + pts[1].y) / 2;
                const rect = this.viewportEl.getBoundingClientRect();

                this.tx += midX - this.pinchLastMidX;
                this.ty += midY - this.pinchLastMidY;
                const factor = dist / this.pinchLastDist;
                if (Number.isFinite(factor) && factor > 0.5 && factor < 2) {
                    this.zoomAt(midX - rect.left, midY - rect.top, factor);
                } else {
                    this.applyTransform();
                }

                this.pinchLastDist = dist;
                this.pinchLastMidX = midX;
                this.pinchLastMidY = midY;
                return;
            }
        }

        if (this.resizing && this.resizeNodeId && this.doc) {
            if (this.resizePointerId !== null && e.pointerId !== this.resizePointerId) return;
            e.preventDefault();
            e.stopPropagation();
            const dx = (e.clientX - this.resizeStartX) / this.scale;
            const dy = (e.clientY - this.resizeStartY) / this.scale;
            const nextW = Math.round(Math.max(60, Math.min(900, this.resizeOriginWidth + dx)));
            const nextH = Math.round(Math.max(28, Math.min(600, this.resizeOriginHeight + dy)));
            if (nextW !== this.resizeCurrentWidth || nextH !== this.resizeCurrentHeight) {
                this.resizeCurrentWidth = nextW;
                this.resizeCurrentHeight = nextH;
                this.doc = setNodeSize(this.doc, this.resizeNodeId, nextW, nextH);
                this.render();
            }
            return;
        }

        if (this.panning) {
            e.preventDefault();
            this.tx = this.panOriginTx + (e.clientX - this.panStartX);
            this.ty = this.panOriginTy + (e.clientY - this.panStartY);
            this.applyTransform();
            return;
        }

        if (!this.dragActive || (this.dragPointerId !== null && e.pointerId !== this.dragPointerId)) return;

        if (!this.dragging) {
            const threshold = e.pointerType === 'touch' ? TOUCH_DRAG_THRESHOLD_PX : DRAG_THRESHOLD_PX;
            const dist = Math.hypot(e.clientX - this.dragStartX, e.clientY - this.dragStartY);
            if (dist < threshold) return;

            this.dragging = true;
            this.viewportEl.classList.add('is-dragging');
            this.dragSrcEl?.classList.add('is-drag-source');
            this.createGhost();
            window.getSelection()?.removeAllRanges();
        }

        e.preventDefault();
        e.stopPropagation();

        if (this.ghostEl) {
            this.ghostEl.style.left = `${e.clientX}px`;
            this.ghostEl.style.top = `${e.clientY}px`;
        }

        const candidate = this.findDropCandidate(e.clientX, e.clientY);
        this.currentDrop = candidate;
        this.updateDropIndicator(candidate);
        this.updateGhost(candidate);
    }

    private handlePointerUp(e: PointerEvent): void {
        if (e.pointerType === 'touch') {
            this.touchPointers.delete(e.pointerId);
            if (this.pinching) {
                if (this.touchPointers.size < 2) {
                    this.pinching = false;
                    this.suppressClick = true;
                    window.setTimeout(() => {
                        this.suppressClick = false;
                    }, 50);
                }
                this.detachWindowPointerListenersIfIdle();
                return;
            }
        }

        if (this.resizing) {
            if (this.resizePointerId !== null && e.pointerId !== this.resizePointerId) return;
            const snapshot = this.resizeSnapshotDoc;
            const finalDoc = this.doc;
            const changed =
                this.resizeCurrentWidth !== this.resizeOriginWidth ||
                this.resizeCurrentHeight !== this.resizeOriginHeight;
            this.cancelResize();
            if (changed && snapshot && finalDoc) {
                this.history.push(snapshot);
                this.options.onDocumentChange(finalDoc);
                this.options.onStateChange?.();
            }
            this.suppressClick = true;
            window.setTimeout(() => {
                this.suppressClick = false;
            }, 0);
            this.focus();
            this.detachWindowPointerListenersIfIdle();
            return;
        }

        if (this.panning) {
            const moved = Math.hypot(e.clientX - this.panStartX, e.clientY - this.panStartY) > 5;
            this.stopPan();
            if (moved) {
                this.suppressClick = true;
                window.setTimeout(() => {
                    this.suppressClick = false;
                }, 0);
            }
            this.detachWindowPointerListenersIfIdle();
            return;
        }

        if (!this.dragActive || (this.dragPointerId !== null && e.pointerId !== this.dragPointerId)) {
            this.detachWindowPointerListenersIfIdle();
            return;
        }

        const wasDragging = this.dragging;
        const drop = this.currentDrop;
        const srcId = this.dragSrcId;
        const offsetX = this.dragOffsetWorldX;
        const offsetY = this.dragOffsetWorldY;

        this.cancelDrag();

        if (wasDragging) {
            this.suppressClick = true;
            window.setTimeout(() => {
                this.suppressClick = false;
            }, 0);
            e.preventDefault();
            e.stopPropagation();

            if (srcId && this.doc && e.type !== 'pointercancel') {
                if (drop) {
                    if (drop.invalidReason === null) {
                        const res = moveNode(this.doc, srcId, drop.targetId, drop.position, drop.preferredSide);
                        if (res.ok) {
                            this.applyMutation(res.doc, srcId);
                            this.focus();
                        }
                    }
                } else {
                    // Dropped on empty canvas -> detach into (or reposition as) a floating node!
                    const worldPt = this.screenToWorld(e.clientX, e.clientY);
                    const res = detachNodeToFloating(
                        this.doc,
                        srcId,
                        worldPt.x - offsetX,
                        worldPt.y - offsetY
                    );
                    if (res.ok) {
                        this.applyMutation(res.doc, srcId);
                        this.focus();
                    }
                }
            }
        }
        this.detachWindowPointerListenersIfIdle();
    }

    private cancelDrag(): void {
        this.viewportEl.classList.remove('is-dragging');
        this.dragSrcEl?.classList.remove('is-drag-source');
        this.ghostEl?.remove();
        this.clearDropIndicator();

        this.dragActive = false;
        this.dragging = false;
        this.dragPointerId = null;
        this.dragSrcId = null;
        this.dragSrcEl = null;
        this.ghostEl = null;
        this.currentDrop = null;
        this.detachWindowPointerListenersIfIdle();
    }

    private createGhost(): void {
        if (!this.doc || !this.dragSrcId) return;
        const node = findNodeInDoc(this.doc, this.dragSrcId);
        const ghost = document.createElement('div');
        ghost.className = 'omm-drag-ghost';
        ghost.textContent = node ? this.displayPlainText(node.text) : 'Node';
        document.body.appendChild(ghost);
        this.ghostEl = ghost;
    }

    private updateGhost(candidate: DropCandidate | null): void {
        if (!this.ghostEl || !this.doc || !this.dragSrcId) return;
        const node = findNodeInDoc(this.doc, this.dragSrcId);
        const base = node ? this.displayPlainText(node.text) : 'Node';
        if (!candidate) {
            this.ghostEl.classList.remove('is-invalid');
            this.ghostEl.classList.add('is-detach');
            const alreadyFloating = isFloatingRootId(this.doc, this.dragSrcId);
            this.ghostEl.textContent = alreadyFloating ? `✥ ${base}` : `✦ 拆分为自由节点: ${base}`;
            return;
        }
        this.ghostEl.classList.remove('is-detach');
        if (candidate.invalidReason) {
            this.ghostEl.classList.add('is-invalid');
            this.ghostEl.textContent = `${base} — ${candidate.invalidReason}`;
            return;
        }
        this.ghostEl.classList.remove('is-invalid');
        const arrow = candidate.position === 'before' ? '↑ ' : candidate.position === 'after' ? '↓ ' : '↳ ';
        this.ghostEl.textContent = `${arrow}${base}`;
    }

    private clearDropIndicator(): void {
        while (this.indicatorOverlay.firstChild) {
            this.indicatorOverlay.removeChild(this.indicatorOverlay.firstChild);
        }
    }

    private updateDropIndicator(candidate: DropCandidate | null): void {
        this.clearDropIndicator();
        if (!candidate || !this.doc) return;

        const viewRect = this.viewportEl.getBoundingClientRect();
        const rect = candidate.targetEl.getBoundingClientRect();
        const x1 = rect.left - viewRect.left;
        const y1 = rect.top - viewRect.top;
        const w = rect.width;
        const h = rect.height;

        if (candidate.invalidReason) {
            const box = document.createElementNS(SVG_NS, 'rect');
            box.setAttribute('class', 'omm-indicator-invalid');
            box.setAttribute('x', String(x1 - 4));
            box.setAttribute('y', String(y1 - 4));
            box.setAttribute('width', String(w + 8));
            box.setAttribute('height', String(h + 8));
            this.indicatorOverlay.appendChild(box);
            return;
        }

        if (candidate.position === 'child') {
            const box = document.createElementNS(SVG_NS, 'rect');
            box.setAttribute('class', 'omm-indicator-box');
            box.setAttribute('x', String(x1 - 4));
            box.setAttribute('y', String(y1 - 4));
            box.setAttribute('width', String(w + 8));
            box.setAttribute('height', String(h + 8));
            this.indicatorOverlay.appendChild(box);
            return;
        }

        if (this.doc.layout === 'org') {
            const x = candidate.position === 'before' ? x1 - 6 : x1 + w + 6;
            const line = document.createElementNS(SVG_NS, 'line');
            line.setAttribute('class', 'omm-indicator-line');
            line.setAttribute('x1', String(x));
            line.setAttribute('y1', String(y1 - 4));
            line.setAttribute('x2', String(x));
            line.setAttribute('y2', String(y1 + h + 4));
            this.indicatorOverlay.appendChild(line);
            return;
        }

        const y = candidate.position === 'before' ? y1 - 5 : y1 + h + 5;
        const line = document.createElementNS(SVG_NS, 'line');
        line.setAttribute('class', 'omm-indicator-line');
        line.setAttribute('x1', String(x1 - 2));
        line.setAttribute('y1', String(y));
        line.setAttribute('x2', String(x1 + w + 6));
        line.setAttribute('y2', String(y));

        const dot = document.createElementNS(SVG_NS, 'circle');
        dot.setAttribute('class', 'omm-indicator-dot');
        dot.setAttribute('cx', String(x1 - 4));
        dot.setAttribute('cy', String(y));
        dot.setAttribute('r', '4');

        this.indicatorOverlay.appendChild(line);
        this.indicatorOverlay.appendChild(dot);
    }

    private findDropCandidate(clientX: number, clientY: number): DropCandidate | null {
        if (!this.doc || !this.dragSrcId) return null;

        const els = Array.from(this.nodesLayer.querySelectorAll('.omm-node')) as HTMLElement[];
        let bestEl: HTMLElement | null = null;
        let bestRect: DOMRect | null = null;
        let bestScore = Infinity;

        for (const el of els) {
            const id = el.dataset.nodeId;
            if (!id || id === this.dragSrcId) continue;
            const rect = el.getBoundingClientRect();
            const dx =
                clientX < rect.left - 30
                    ? rect.left - 30 - clientX
                    : clientX > rect.right + 30
                        ? clientX - (rect.right + 30)
                        : 0;
            const dy =
                clientY < rect.top - 16
                    ? rect.top - 16 - clientY
                    : clientY > rect.bottom + 16
                        ? clientY - (rect.bottom + 16)
                        : 0;

            if (dx > 120 || dy > 64) continue;
            const score = dy * 2 + dx;
            if (score < bestScore) {
                bestScore = score;
                bestEl = el;
                bestRect = rect;
            }
        }

        if (!bestEl || !bestRect || !bestEl.dataset.nodeId) return null;
        const targetId = bestEl.dataset.nodeId;
        const isTargetRoot = isAnyRootId(this.doc, targetId);

        let position: DropPosition;
        let preferredSide: BranchSide | undefined;

        if (isTargetRoot) {
            position = 'child';
            if (targetId === this.doc.root.id && this.doc.layout === 'mindmap') {
                const centerX = bestRect.left + bestRect.width / 2;
                preferredSide = clientX < centerX ? 'left' : 'right';
            }
        } else if (this.doc.layout === 'org') {
            const relX = (clientX - bestRect.left) / Math.max(bestRect.width, 1);
            if (relX < 0.28) position = 'before';
            else if (relX > 0.72) position = 'after';
            else position = 'child';
        } else {
            const relY = (clientY - bestRect.top) / Math.max(bestRect.height, 1);
            if (relY < 0.28) position = 'before';
            else if (relY > 0.72) position = 'after';
            else position = 'child';
        }

        const invalidReason = canMoveNode(this.doc, this.dragSrcId, targetId, position);
        return { targetId, targetEl: bestEl, position, preferredSide, invalidReason };
    }

    // ---- Click, Double-click, Context menu, Keyboard ----

    private handleClick(e: MouseEvent): void {
        if (this.suppressClick) {
            this.suppressClick = false;
            return;
        }
        const target = e.target as Element | null;
        if (!target) return;
        if (
            target.closest('.omm-inline-input') ||
            target.closest('.omm-collapse-btn') ||
            target.closest('.omm-resize-handle') ||
            target.closest('.omm-wikilink')
        ) {
            return;
        }

        const nodeEl = target.closest('.omm-node') as HTMLElement | null;
        if (nodeEl && nodeEl.dataset.nodeId) {
            const nodeId = nodeEl.dataset.nodeId;
            if (this.editingId && this.editingId !== nodeId) {
                this.commitEditor(false);
            }
            this.selectedId = nodeId;
            this.updateSelectionClasses();

            // On touch devices (iOS / Android), tapping a node enters inline editing directly.
            if (this.lastPointerType === 'touch') {
                this.ensureNodeVisible(nodeId);
                this.startEditing(nodeId, false);
                return;
            }

            this.focus();
            return;
        }

        if (this.editingId) {
            this.commitEditor(this.lastPointerType !== 'touch');
            return;
        }
        if (this.lastPointerType !== 'touch') {
            this.focus();
        }
    }

    private handleDblClick(e: MouseEvent): void {
        const target = e.target as Element | null;
        if (!target) return;
        if (target.closest('.omm-inline-input') || target.closest('.omm-collapse-btn') || target.closest('.omm-resize-handle')) {
            return;
        }

        const nodeEl = target.closest('.omm-node') as HTMLElement | null;
        if (nodeEl && nodeEl.dataset.nodeId) {
            e.preventDefault();
            e.stopPropagation();
            this.startEditing(nodeEl.dataset.nodeId, false);
            return;
        }

        // Double-click on empty canvas -> create a floating node at cursor!
        e.preventDefault();
        const worldPt = this.screenToWorld(e.clientX, e.clientY);
        this.addFloating(worldPt.x - 60, worldPt.y - 18);
    }

    private handleContextMenu(e: MouseEvent): void {
        // Suppress native/long-press context menu on touch so it never pops up an action sheet or blocks node dragging.
        if (this.lastPointerType === 'touch') {
            e.preventDefault();
            return;
        }

        this.resetGestures();
        const target = e.target as Element | null;
        const nodeEl = target?.closest('.omm-node') as HTMLElement | null;
        if (nodeEl && nodeEl.dataset.nodeId) {
            e.preventDefault();
            this.selectedId = nodeEl.dataset.nodeId;
            this.updateSelectionClasses();
            this.options.onNodeContextMenu?.(nodeEl.dataset.nodeId, e);
            return;
        }

        e.preventDefault();
        const worldPt = this.screenToWorld(e.clientX, e.clientY);
        this.options.onCanvasContextMenu?.(worldPt.x - 60, worldPt.y - 18, e);
    }

    private handleKeyDown(e: KeyboardEvent): void {
        if (this.editingId || !this.doc) return;
        if (e.isComposing || e.keyCode === 229) return;

        const mod = e.ctrlKey || e.metaKey;

        // Undo / Redo
        if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
            e.preventDefault();
            e.stopPropagation();
            this.undo();
            return;
        }
        if ((mod && e.key.toLowerCase() === 'y') || (mod && e.shiftKey && e.key.toLowerCase() === 'z')) {
            e.preventDefault();
            e.stopPropagation();
            this.redo();
            return;
        }
        // Zoom shortcuts
        if (mod && e.key === '0') {
            e.preventDefault();
            this.fitToView();
            return;
        }
        if (mod && (e.key === '=' || e.key === '+')) {
            e.preventDefault();
            this.zoomIn();
            return;
        }
        if (mod && e.key === '-') {
            e.preventDefault();
            this.zoomOut();
            return;
        }

        if (mod) return;

        const selected = this.selectedId ?? this.doc.root.id;

        if (e.key === 'Tab') {
            e.preventDefault();
            e.stopPropagation();
            this.addChild(selected);
            return;
        }

        if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            this.addSibling(selected, e.shiftKey);
            return;
        }

        if (e.key === 'F2') {
            e.preventDefault();
            e.stopPropagation();
            this.startEditing(selected, false);
            return;
        }

        if (e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            this.toggleCollapse(selected);
            return;
        }

        if (e.key === 'Delete' || e.key === 'Backspace') {
            if (selected !== this.doc.root.id) {
                e.preventDefault();
                e.stopPropagation();
                this.deleteSelected(selected);
            }
            return;
        }

        if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault();
            e.stopPropagation();
            const next = reorderSibling(this.doc, selected, e.key === 'ArrowUp' ? 'up' : 'down');
            if (next !== this.doc) {
                this.applyMutation(next, selected);
            }
            return;
        }

        if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            e.stopPropagation();
            this.navigateByArrow(e.key);
        }
    }

    private navigateByArrow(key: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'): void {
        if (!this.layout || !this.selectedId) return;
        const cur = this.layout.nodeMap.get(this.selectedId);
        if (!cur) return;

        const curCx = cur.x + cur.width / 2;
        const curCy = cur.y + cur.height / 2;

        let best: LayoutNode | null = null;
        let bestScore = Infinity;

        for (const n of this.layout.nodes) {
            if (n.node.id === cur.node.id) continue;
            const cx = n.x + n.width / 2;
            const cy = n.y + n.height / 2;
            const dx = cx - curCx;
            const dy = cy - curCy;

            let valid = false;
            let score = Infinity;
            if (key === 'ArrowUp' && dy < -4) {
                valid = true;
                score = Math.abs(dy) + Math.abs(dx) * 1.6;
            } else if (key === 'ArrowDown' && dy > 4) {
                valid = true;
                score = Math.abs(dy) + Math.abs(dx) * 1.6;
            } else if (key === 'ArrowLeft' && dx < -4) {
                valid = true;
                score = Math.abs(dx) + Math.abs(dy) * 1.6;
            } else if (key === 'ArrowRight' && dx > 4) {
                valid = true;
                score = Math.abs(dx) + Math.abs(dy) * 1.6;
            }

            if (valid && score < bestScore) {
                bestScore = score;
                best = n;
            }
        }

        if (best) {
            this.selectedId = best.node.id;
            this.updateSelectionClasses();
            this.ensureNodeVisible(best.node.id);
        }
    }
}
