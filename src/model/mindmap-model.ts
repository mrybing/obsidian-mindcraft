export type LayoutMode = 'mindmap' | 'right' | 'org';
export type BranchSide = 'left' | 'right';
export type DropPosition = 'before' | 'after' | 'child';

export interface MindMapNode {
    id: string;
    text: string;
    children: MindMapNode[];
    collapsed?: boolean;
    color?: string;
    side?: BranchSide;
    /** Optional user-resized box width in px. */
    width?: number;
    /** Optional user-resized minimum box height in px. */
    height?: number;
}

export interface FloatingRoot {
    /** World X coordinate (top-left of the floating root node). */
    x: number;
    /** World Y coordinate (top-left of the floating root node). */
    y: number;
    node: MindMapNode;
}

export interface MindMapDocument {
    version: 1;
    layout: LayoutMode;
    root: MindMapNode;
    floating?: FloatingRoot[];
}

let idCounter = 0;

export function generateNodeId(): string {
    idCounter += 1;
    const rand = Math.random().toString(36).slice(2, 8);
    const ts = Date.now().toString(36).slice(-4);
    return `n_${ts}_${idCounter.toString(36)}_${rand}`;
}

export function cloneDocument(doc: MindMapDocument): MindMapDocument {
    return JSON.parse(JSON.stringify(doc)) as MindMapDocument;
}

export function createDefaultDocument(
    title = 'Central Topic',
    layout: LayoutMode = 'mindmap'
): MindMapDocument {
    return {
        version: 1,
        layout,
        root: {
            id: generateNodeId(),
            text: title,
            children: [
                { id: generateNodeId(), text: 'Main Topic 1', children: [], side: 'right' },
                { id: generateNodeId(), text: 'Main Topic 2', children: [], side: 'right' },
                { id: generateNodeId(), text: 'Main Topic 3', children: [], side: 'left' },
            ],
        },
    };
}

function normalizeNode(raw: unknown, fallbackText: string): MindMapNode {
    const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id : generateNodeId();
    const text = typeof obj.text === 'string' ? obj.text : fallbackText;
    const childrenRaw = Array.isArray(obj.children) ? obj.children : [];
    const children = childrenRaw.map((c) => normalizeNode(c, 'Node'));

    const node: MindMapNode = { id, text, children };
    if (obj.collapsed === true) node.collapsed = true;
    if (typeof obj.color === 'string' && obj.color.trim()) node.color = obj.color.trim();
    if (obj.side === 'left' || obj.side === 'right') node.side = obj.side;
    if (typeof obj.width === 'number' && Number.isFinite(obj.width) && obj.width >= 40) {
        node.width = Math.round(obj.width);
    }
    if (typeof obj.height === 'number' && Number.isFinite(obj.height) && obj.height >= 24) {
        node.height = Math.round(obj.height);
    }
    return node;
}

export function parseDocument(
    raw: string,
    fallbackTitle = 'Central Topic',
    defaultLayout: LayoutMode = 'mindmap'
): MindMapDocument {
    const trimmed = raw.trim();
    if (!trimmed) {
        return createDefaultDocument(fallbackTitle, defaultLayout);
    }
    try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        if (!parsed || typeof parsed !== 'object' || !parsed.root) {
            return createDefaultDocument(fallbackTitle, defaultLayout);
        }
        const layout: LayoutMode =
            parsed.layout === 'mindmap' || parsed.layout === 'right' || parsed.layout === 'org'
                ? parsed.layout
                : defaultLayout;

        const doc: MindMapDocument = {
            version: 1,
            layout,
            root: normalizeNode(parsed.root, fallbackTitle),
        };

        if (Array.isArray(parsed.floating) && parsed.floating.length > 0) {
            const floating: FloatingRoot[] = [];
            for (const item of parsed.floating) {
                if (!item || typeof item !== 'object') continue;
                const f = item as Record<string, unknown>;
                const x = typeof f.x === 'number' && Number.isFinite(f.x) ? Math.round(f.x) : 0;
                const y = typeof f.y === 'number' && Number.isFinite(f.y) ? Math.round(f.y) : 0;
                if (f.node && typeof f.node === 'object') {
                    floating.push({ x, y, node: normalizeNode(f.node, 'Floating Topic') });
                }
            }
            if (floating.length > 0) {
                doc.floating = floating;
            }
        }

        return doc;
    } catch {
        return createDefaultDocument(fallbackTitle, defaultLayout);
    }
}

export function serializeDocument(doc: MindMapDocument): string {
    return JSON.stringify(doc, null, 2) + '\n';
}

export function findNode(root: MindMapNode, id: string): MindMapNode | null {
    if (root.id === id) return root;
    for (const child of root.children) {
        const found = findNode(child, id);
        if (found) return found;
    }
    return null;
}

export function findNodeInDoc(doc: MindMapDocument, id: string): MindMapNode | null {
    const inMain = findNode(doc.root, id);
    if (inMain) return inMain;
    for (const f of doc.floating ?? []) {
        const inFloat = findNode(f.node, id);
        if (inFloat) return inFloat;
    }
    return null;
}

export function findParent(
    root: MindMapNode,
    id: string
): { parent: MindMapNode; index: number } | null {
    for (let i = 0; i < root.children.length; i++) {
        if (root.children[i].id === id) {
            return { parent: root, index: i };
        }
        const found = findParent(root.children[i], id);
        if (found) return found;
    }
    return null;
}

export function findParentInDoc(
    doc: MindMapDocument,
    id: string
): { treeRoot: MindMapNode; parent: MindMapNode; index: number } | null {
    const inMain = findParent(doc.root, id);
    if (inMain) return { treeRoot: doc.root, ...inMain };
    for (const f of doc.floating ?? []) {
        const inFloat = findParent(f.node, id);
        if (inFloat) return { treeRoot: f.node, ...inFloat };
    }
    return null;
}

export function findFloatingRoot(doc: MindMapDocument, id: string): FloatingRoot | null {
    return (doc.floating ?? []).find((f) => f.node.id === id) ?? null;
}

export function isFloatingRootId(doc: MindMapDocument, id: string): boolean {
    return findFloatingRoot(doc, id) !== null;
}

export function isAnyRootId(doc: MindMapDocument, id: string): boolean {
    return id === doc.root.id || isFloatingRootId(doc, id);
}

export function isDescendant(root: MindMapNode, ancestorId: string, targetId: string): boolean {
    if (ancestorId === targetId) return true;
    const ancestor = findNode(root, ancestorId);
    if (!ancestor) return false;
    return findNode(ancestor, targetId) !== null;
}

export function isDescendantInDoc(doc: MindMapDocument, ancestorId: string, targetId: string): boolean {
    if (ancestorId === targetId) return true;
    const ancestor = findNodeInDoc(doc, ancestorId);
    if (!ancestor) return false;
    return findNode(ancestor, targetId) !== null;
}

export function countDescendants(node: MindMapNode): number {
    let total = 0;
    for (const c of node.children) {
        total += 1 + countDescendants(c);
    }
    return total;
}

export function setLayoutMode(doc: MindMapDocument, layout: LayoutMode): MindMapDocument {
    if (doc.layout === layout) return doc;
    const next = cloneDocument(doc);
    next.layout = layout;
    return next;
}

export function updateNodeText(doc: MindMapDocument, id: string, text: string): MindMapDocument {
    const cleaned = text.replace(/\r\n/g, '\n').trim();
    const next = cloneDocument(doc);
    const target = findNodeInDoc(next, id);
    if (!target) return doc;
    target.text = cleaned || target.text || 'New node';
    return next;
}

export function setNodeSize(
    doc: MindMapDocument,
    id: string,
    width: number | undefined,
    height: number | undefined
): MindMapDocument {
    const next = cloneDocument(doc);
    const target = findNodeInDoc(next, id);
    if (!target) return doc;
    if (width !== undefined && Number.isFinite(width) && width >= 40) {
        target.width = Math.round(width);
    } else {
        delete target.width;
    }
    if (height !== undefined && Number.isFinite(height) && height >= 24) {
        target.height = Math.round(height);
    } else {
        delete target.height;
    }
    return next;
}

export function setNodeColor(doc: MindMapDocument, id: string, color: string | undefined): MindMapDocument {
    const next = cloneDocument(doc);
    const target = findNodeInDoc(next, id);
    if (!target) return doc;
    if (color && color.trim()) {
        target.color = color.trim();
    } else {
        delete target.color;
    }
    return next;
}

export function toggleNodeCollapse(doc: MindMapDocument, id: string): MindMapDocument {
    const next = cloneDocument(doc);
    const target = findNodeInDoc(next, id);
    if (!target || target.children.length === 0) return doc;
    if (target.collapsed) {
        delete target.collapsed;
    } else {
        target.collapsed = true;
    }
    return next;
}

function chooseBalancedSide(root: MindMapNode): BranchSide {
    let leftCount = 0;
    let rightCount = 0;
    root.children.forEach((child, idx) => {
        const s = child.side ?? (idx % 2 === 0 ? 'right' : 'left');
        if (s === 'left') leftCount++;
        else rightCount++;
    });
    return rightCount <= leftCount ? 'right' : 'left';
}

export function addFloatingNode(
    doc: MindMapDocument,
    x: number,
    y: number,
    text = 'Floating Topic'
): { doc: MindMapDocument; newNodeId: string } {
    const next = cloneDocument(doc);
    const newNode: MindMapNode = {
        id: generateNodeId(),
        text,
        children: [],
    };
    if (!next.floating) next.floating = [];
    next.floating.push({ x: Math.round(x), y: Math.round(y), node: newNode });
    return { doc: next, newNodeId: newNode.id };
}

export function moveFloatingRoot(
    doc: MindMapDocument,
    id: string,
    x: number,
    y: number
): MindMapDocument {
    const next = cloneDocument(doc);
    const f = findFloatingRoot(next, id);
    if (!f) return doc;
    f.x = Math.round(x);
    f.y = Math.round(y);
    return next;
}

/**
 * Detaches any non-root node (from the main tree or a floating subtree) into
 * an independent floating root at world coordinates (x, y).
 * If `srcId` is already a floating root, it simply moves to (x, y).
 */
export function detachNodeToFloating(
    doc: MindMapDocument,
    srcId: string,
    x: number,
    y: number
): { ok: boolean; doc: MindMapDocument; reason?: string } {
    if (srcId === doc.root.id) {
        return { ok: false, doc, reason: 'The central root cannot be detached' };
    }
    if (isFloatingRootId(doc, srcId)) {
        return { ok: true, doc: moveFloatingRoot(doc, srcId, x, y) };
    }
    const next = cloneDocument(doc);
    const found = findParentInDoc(next, srcId);
    if (!found) {
        return { ok: false, doc, reason: 'Node not found' };
    }
    const [detached] = found.parent.children.splice(found.index, 1);
    delete detached.side;
    if (!next.floating) next.floating = [];
    next.floating.push({ x: Math.round(x), y: Math.round(y), node: detached });
    return { ok: true, doc: next };
}

export function addChildNode(
    doc: MindMapDocument,
    parentId: string,
    text = 'New node',
    preferredSide?: BranchSide
): { doc: MindMapDocument; newNodeId: string | null } {
    const next = cloneDocument(doc);
    const parent = findNodeInDoc(next, parentId);
    if (!parent) return { doc, newNodeId: null };

    delete parent.collapsed;
    const newNode: MindMapNode = {
        id: generateNodeId(),
        text,
        children: [],
    };
    if (parent.id === next.root.id) {
        newNode.side = preferredSide ?? chooseBalancedSide(next.root);
    }
    parent.children.push(newNode);
    return { doc: next, newNodeId: newNode.id };
}

export function addSiblingNode(
    doc: MindMapDocument,
    siblingId: string,
    text = 'New node',
    before = false
): { doc: MindMapDocument; newNodeId: string | null } {
    if (isAnyRootId(doc, siblingId)) {
        return addChildNode(doc, siblingId, text);
    }
    const next = cloneDocument(doc);
    const found = findParentInDoc(next, siblingId);
    if (!found) return { doc, newNodeId: null };

    const ref = found.parent.children[found.index];
    const newNode: MindMapNode = {
        id: generateNodeId(),
        text,
        children: [],
    };
    if (found.parent.id === next.root.id && ref.side) {
        newNode.side = ref.side;
    }
    const insertIdx = before ? found.index : found.index + 1;
    found.parent.children.splice(insertIdx, 0, newNode);
    return { doc: next, newNodeId: newNode.id };
}

export function deleteNode(
    doc: MindMapDocument,
    id: string
): { doc: MindMapDocument; nextSelectedId: string | null } {
    if (id === doc.root.id) {
        return { doc, nextSelectedId: doc.root.id };
    }
    const next = cloneDocument(doc);

    // Deleting a floating root removes the entire floating tree.
    if (next.floating) {
        const floatIdx = next.floating.findIndex((f) => f.node.id === id);
        if (floatIdx !== -1) {
            next.floating.splice(floatIdx, 1);
            if (next.floating.length === 0) delete next.floating;
            return { doc: next, nextSelectedId: next.root.id };
        }
    }

    const found = findParentInDoc(next, id);
    if (!found) return { doc, nextSelectedId: null };

    const { parent, index } = found;
    parent.children.splice(index, 1);

    let nextSelectedId = parent.id;
    if (parent.children.length > 0) {
        const sibIdx = Math.min(index, parent.children.length - 1);
        nextSelectedId = parent.children[sibIdx].id;
    }
    return { doc: next, nextSelectedId };
}

export function canMoveNode(
    doc: MindMapDocument,
    srcId: string,
    targetId: string,
    position: DropPosition
): string | null {
    if (srcId === doc.root.id) return 'The central root cannot be moved';
    if (srcId === targetId) return 'Cannot move a node onto itself';
    if (isAnyRootId(doc, targetId) && position !== 'child') {
        return 'Cannot place a node beside a root node';
    }
    if (isDescendantInDoc(doc, srcId, targetId)) {
        return 'Cannot move a node into its own subtree';
    }
    if (!findNodeInDoc(doc, srcId) || !findNodeInDoc(doc, targetId)) {
        return 'Node not found';
    }
    return null;
}

export function moveNode(
    doc: MindMapDocument,
    srcId: string,
    targetId: string,
    position: DropPosition,
    preferredSide?: BranchSide
): { ok: boolean; doc: MindMapDocument; reason?: string } {
    const reason = canMoveNode(doc, srcId, targetId, position);
    if (reason) return { ok: false, doc, reason };

    const next = cloneDocument(doc);
    let moved: MindMapNode | null = null;

    // 1. Extract source from either floating roots or a parent's children.
    if (next.floating) {
        const floatIdx = next.floating.findIndex((f) => f.node.id === srcId);
        if (floatIdx !== -1) {
            moved = next.floating[floatIdx].node;
            next.floating.splice(floatIdx, 1);
            if (next.floating.length === 0) delete next.floating;
        }
    }
    if (!moved) {
        const srcFound = findParentInDoc(next, srcId);
        if (!srcFound) return { ok: false, doc, reason: 'Source node not found' };
        moved = srcFound.parent.children.splice(srcFound.index, 1)[0];
    }

    // 2. Insert at destination (works across main tree and floating trees).
    if (position === 'child') {
        const tgt = findNodeInDoc(next, targetId);
        if (!tgt) return { ok: false, doc, reason: 'Target node not found' };
        delete tgt.collapsed;
        if (tgt.id === next.root.id) {
            moved.side = preferredSide ?? moved.side ?? chooseBalancedSide(next.root);
        } else {
            delete moved.side;
        }
        tgt.children.push(moved);
        return { ok: true, doc: next };
    }

    const tgtFound = findParentInDoc(next, targetId);
    if (!tgtFound) return { ok: false, doc, reason: 'Target parent not found' };

    const ref = tgtFound.parent.children[tgtFound.index];
    if (tgtFound.parent.id === next.root.id) {
        moved.side = preferredSide ?? ref.side ?? 'right';
    } else {
        delete moved.side;
    }

    const insertIdx = position === 'before' ? tgtFound.index : tgtFound.index + 1;
    tgtFound.parent.children.splice(insertIdx, 0, moved);
    return { ok: true, doc: next };
}

export function reorderSibling(
    doc: MindMapDocument,
    id: string,
    direction: 'up' | 'down'
): MindMapDocument {
    if (isAnyRootId(doc, id)) return doc;
    const next = cloneDocument(doc);
    const found = findParentInDoc(next, id);
    if (!found) return doc;

    const { parent, index } = found;
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= parent.children.length) return doc;

    const [item] = parent.children.splice(index, 1);
    parent.children.splice(targetIdx, 0, item);
    return next;
}

export function exportToMarkdown(doc: MindMapDocument): string {
    const lines: string[] = [`# ${doc.root.text}`];
    const walk = (node: MindMapNode, depth: number) => {
        for (const child of node.children) {
            const indent = '  '.repeat(depth);
            lines.push(`${indent}- ${child.text}`);
            walk(child, depth + 1);
        }
    };
    walk(doc.root, 0);

    for (const f of doc.floating ?? []) {
        lines.push('');
        lines.push(`## ${f.node.text}`);
        walk(f.node, 0);
    }

    return lines.join('\n') + '\n';
}

const MD_HEADING_RE = /^ {0,3}(#{1,6})[ \t]+(.+?)(?:[ \t]+#+[ \t]*)?$/;
const MD_LIST_RE = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])[ \t]+(.+)$/;
const MD_THEMATIC_BREAK_RE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const MD_FENCE_RE = /^[ \t]*(`{3,}|~{3,})/;

function visualIndent(line: string): number {
    let w = 0;
    for (const ch of line) {
        if (ch === ' ') w++;
        else if (ch === '\t') w += 4 - (w % 4);
        else break;
    }
    return w;
}

/**
 * Converts a Markdown document (headings, nested lists, and fallback paragraphs)
 * into a native MindMapDocument.
 */
export function importFromMarkdown(
    markdown: string,
    fallbackTitle = 'Mind Map',
    layout: LayoutMode = 'mindmap'
): MindMapDocument {
    const lines = markdown.split(/\r?\n/);

    // Skip leading YAML front matter.
    let startIdx = 0;
    if (lines[0]?.trim() === '---') {
        for (let i = 1; i < lines.length; i++) {
            const t = lines[i].trim();
            if (t === '---' || t === '...') {
                startIdx = i + 1;
                break;
            }
        }
    }

    const virtualRoot: MindMapNode = {
        id: generateNodeId(),
        text: fallbackTitle || 'Mind Map',
        children: [],
    };

    const headingStack: { level: number; node: MindMapNode }[] = [{ level: 0, node: virtualRoot }];
    const listStack: { indent: number; node: MindMapNode }[] = [];
    const fallbackParagraphs: string[] = [];

    let fence: string | null = null;
    for (let i = startIdx; i < lines.length; i++) {
        const line = lines[i];
        const fenceMatch = MD_FENCE_RE.exec(line);
        if (fence) {
            if (
                fenceMatch &&
                fenceMatch[1][0] === fence[0] &&
                fenceMatch[1].length >= fence.length &&
                line.trim() === fenceMatch[1]
            ) {
                fence = null;
            }
            continue;
        }
        if (fenceMatch) {
            fence = fenceMatch[1];
            continue;
        }

        if (line.trim().length === 0) continue;

        const indent = visualIndent(line);
        while (listStack.length > 0 && indent <= listStack[listStack.length - 1].indent) {
            listStack.pop();
        }

        const hMatch = MD_HEADING_RE.exec(line);
        if (hMatch && indent <= 3 && listStack.length === 0) {
            const level = hMatch[1].length;
            const text = hMatch[2].trim();
            while (headingStack.length > 1 && headingStack[headingStack.length - 1].level >= level) {
                headingStack.pop();
            }
            const node: MindMapNode = { id: generateNodeId(), text, children: [] };
            headingStack[headingStack.length - 1].node.children.push(node);
            headingStack.push({ level, node });
            continue;
        }

        const lMatch = MD_LIST_RE.exec(line);
        if (lMatch && !MD_THEMATIC_BREAK_RE.test(line)) {
            const text = lMatch[2].trim();
            const parent =
                listStack.length > 0
                    ? listStack[listStack.length - 1].node
                    : headingStack[headingStack.length - 1].node;
            const node: MindMapNode = { id: generateNodeId(), text, children: [] };
            parent.children.push(node);
            listStack.push({ indent, node });
            continue;
        }

        const trimmed = line.trim();
        if (!MD_THEMATIC_BREAK_RE.test(line)) {
            if (headingStack.length > 1) {
                headingStack[headingStack.length - 1].node.children.push({
                    id: generateNodeId(),
                    text: trimmed,
                    children: [],
                });
            } else {
                fallbackParagraphs.push(trimmed);
            }
        }
    }

    if (virtualRoot.children.length === 0 && fallbackParagraphs.length > 0) {
        for (const p of fallbackParagraphs) {
            virtualRoot.children.push({ id: generateNodeId(), text: p, children: [] });
        }
    }

    const root =
        virtualRoot.children.length === 1 && virtualRoot.children[0].children.length > 0
            ? virtualRoot.children[0]
            : virtualRoot;

    const splitAt = Math.ceil(root.children.length / 2);
    root.children.forEach((child, idx) => {
        child.side = idx < splitAt ? 'right' : 'left';
    });

    return {
        version: 1,
        layout,
        root,
    };
}

export class HistoryStack {
    private past: MindMapDocument[] = [];
    private future: MindMapDocument[] = [];
    private maxEntries: number;

    constructor(maxEntries = 100) {
        this.maxEntries = maxEntries;
    }

    clear(): void {
        this.past = [];
        this.future = [];
    }

    push(snapshot: MindMapDocument): void {
        this.past.push(cloneDocument(snapshot));
        if (this.past.length > this.maxEntries) {
            this.past.shift();
        }
        this.future = [];
    }

    canUndo(): boolean {
        return this.past.length > 0;
    }

    canRedo(): boolean {
        return this.future.length > 0;
    }

    undo(current: MindMapDocument): MindMapDocument | null {
        const prev = this.past.pop();
        if (!prev) return null;
        this.future.push(cloneDocument(current));
        return prev;
    }

    redo(current: MindMapDocument): MindMapDocument | null {
        const next = this.future.pop();
        if (!next) return null;
        this.past.push(cloneDocument(current));
        return next;
    }
}
