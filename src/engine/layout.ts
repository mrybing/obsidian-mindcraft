import { BRANCH_PALETTE } from '../constants';
import { FloatingRoot, LayoutMode, MindMapDocument, MindMapNode } from '../model/mindmap-model';

export type NodeSide = 'center' | 'left' | 'right' | 'down';

export interface NodeSize {
    width: number;
    height: number;
}

export interface LayoutOptions {
    horizontalGap: number;
    verticalGap: number;
    orgHorizontalGap: number;
    orgVerticalGap: number;
}

export const DEFAULT_LAYOUT_OPTIONS: LayoutOptions = {
    horizontalGap: 64,
    verticalGap: 18,
    orgHorizontalGap: 28,
    orgVerticalGap: 56,
};

export interface LayoutNode {
    node: MindMapNode;
    parentId: string | null;
    depth: number;
    side: NodeSide;
    x: number;
    y: number;
    width: number;
    height: number;
    color: string;
    isFloatingRoot?: boolean;
}

export interface LayoutEdge {
    from: LayoutNode;
    to: LayoutNode;
    color: string;
}

export interface LayoutBounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    width: number;
    height: number;
}

export interface LayoutResult {
    layout: LayoutMode;
    nodes: LayoutNode[];
    nodeMap: Map<string, LayoutNode>;
    edges: LayoutEdge[];
    bounds: LayoutBounds;
}

interface MeasureCache {
    size: NodeSize;
    span: number;
    children: MeasureCache[];
    node: MindMapNode;
    color: string;
}

function resolveBranchColor(node: MindMapNode, depth: number, inheritedColor: string, branchIndex: number): string {
    if (node.color) return node.color;
    if (depth === 1) {
        return BRANCH_PALETTE[branchIndex % BRANCH_PALETTE.length];
    }
    return inheritedColor;
}

function computeHorizontalTree(
    doc: MindMapDocument,
    measure: (node: MindMapNode, depth: number) => NodeSize,
    opts: LayoutOptions
): LayoutResult {
    const nodes: LayoutNode[] = [];
    const nodeMap = new Map<string, LayoutNode>();
    const edges: LayoutEdge[] = [];

    const rootSize = measure(doc.root, 0);
    const rootColor = doc.root.color || BRANCH_PALETTE[0];
    const rootLayout: LayoutNode = {
        node: doc.root,
        parentId: null,
        depth: 0,
        side: 'center',
        x: -rootSize.width / 2,
        y: -rootSize.height / 2,
        width: rootSize.width,
        height: rootSize.height,
        color: rootColor,
    };
    nodes.push(rootLayout);
    nodeMap.set(doc.root.id, rootLayout);

    if (!doc.root.collapsed && doc.root.children.length > 0) {
        const leftItems: { node: MindMapNode; branchIndex: number }[] = [];
        const rightItems: { node: MindMapNode; branchIndex: number }[] = [];

        doc.root.children.forEach((child, idx) => {
            if (doc.layout === 'right') {
                rightItems.push({ node: child, branchIndex: idx });
            } else {
                const side = child.side ?? (idx % 2 === 0 ? 'right' : 'left');
                if (side === 'left') leftItems.push({ node: child, branchIndex: idx });
                else rightItems.push({ node: child, branchIndex: idx });
            }
        });

        const buildCache = (
            node: MindMapNode,
            depth: number,
            inheritedColor: string,
            branchIndex: number
        ): MeasureCache => {
            const color = resolveBranchColor(node, depth, inheritedColor, branchIndex);
            const size = measure(node, depth);
            if (node.collapsed || node.children.length === 0) {
                return { node, size, span: size.height, children: [], color };
            }
            const children = node.children.map((c) => buildCache(c, depth + 1, color, branchIndex));
            const childrenSpan =
                children.reduce((acc, c) => acc + c.span, 0) +
                opts.verticalGap * Math.max(0, children.length - 1);
            return {
                node,
                size,
                span: Math.max(size.height, childrenSpan),
                children,
                color,
            };
        };

        const placeSubtree = (
            cache: MeasureCache,
            parentLayout: LayoutNode,
            depth: number,
            side: 'left' | 'right',
            topY: number
        ) => {
            const centerY = topY + cache.span / 2;
            const x =
                side === 'right'
                    ? parentLayout.x + parentLayout.width + opts.horizontalGap
                    : parentLayout.x - opts.horizontalGap - cache.size.width;
            const y = centerY - cache.size.height / 2;

            const layoutNode: LayoutNode = {
                node: cache.node,
                parentId: parentLayout.node.id,
                depth,
                side,
                x,
                y,
                width: cache.size.width,
                height: cache.size.height,
                color: cache.color,
            };
            nodes.push(layoutNode);
            nodeMap.set(cache.node.id, layoutNode);
            edges.push({ from: parentLayout, to: layoutNode, color: cache.color });

            if (cache.children.length > 0) {
                const childrenSpan =
                    cache.children.reduce((acc, c) => acc + c.span, 0) +
                    opts.verticalGap * Math.max(0, cache.children.length - 1);
                let cursorY = centerY - childrenSpan / 2;
                for (const childCache of cache.children) {
                    placeSubtree(childCache, layoutNode, depth + 1, side, cursorY);
                    cursorY += childCache.span + opts.verticalGap;
                }
            }
        };

        const placeSide = (items: { node: MindMapNode; branchIndex: number }[], side: 'left' | 'right') => {
            if (items.length === 0) return;
            const caches = items.map((it) => buildCache(it.node, 1, rootColor, it.branchIndex));
            const totalSpan =
                caches.reduce((acc, c) => acc + c.span, 0) +
                opts.verticalGap * Math.max(0, caches.length - 1);
            let cursorY = -totalSpan / 2;
            for (const c of caches) {
                placeSubtree(c, rootLayout, 1, side, cursorY);
                cursorY += c.span + opts.verticalGap;
            }
        };

        placeSide(rightItems, 'right');
        placeSide(leftItems, 'left');
    }

    return { layout: doc.layout, nodes, nodeMap, edges, bounds: computeBounds(nodes) };
}

function computeOrgTree(
    doc: MindMapDocument,
    measure: (node: MindMapNode, depth: number) => NodeSize,
    opts: LayoutOptions
): LayoutResult {
    const nodes: LayoutNode[] = [];
    const nodeMap = new Map<string, LayoutNode>();
    const edges: LayoutEdge[] = [];
    const rootColor = doc.root.color || BRANCH_PALETTE[0];

    const buildCache = (
        node: MindMapNode,
        depth: number,
        inheritedColor: string,
        branchIndex: number
    ): MeasureCache => {
        const color = depth === 0 ? rootColor : resolveBranchColor(node, depth, inheritedColor, branchIndex);
        const size = measure(node, depth);
        if (node.collapsed || node.children.length === 0) {
            return { node, size, span: size.width, children: [], color };
        }
        const children = node.children.map((c, idx) =>
            buildCache(c, depth + 1, color, depth === 0 ? idx : branchIndex)
        );
        const childrenSpan =
            children.reduce((acc, c) => acc + c.span, 0) +
            opts.orgHorizontalGap * Math.max(0, children.length - 1);
        return {
            node,
            size,
            span: Math.max(size.width, childrenSpan),
            children,
            color,
        };
    };

    const rootCache = buildCache(doc.root, 0, rootColor, 0);

    const place = (
        cache: MeasureCache,
        parentLayout: LayoutNode | null,
        depth: number,
        leftX: number,
        topY: number
    ) => {
        const centerX = leftX + cache.span / 2;
        const x = centerX - cache.size.width / 2;
        const y = topY;

        const layoutNode: LayoutNode = {
            node: cache.node,
            parentId: parentLayout ? parentLayout.node.id : null,
            depth,
            side: depth === 0 ? 'center' : 'down',
            x,
            y,
            width: cache.size.width,
            height: cache.size.height,
            color: cache.color,
        };
        nodes.push(layoutNode);
        nodeMap.set(cache.node.id, layoutNode);
        if (parentLayout) {
            edges.push({ from: parentLayout, to: layoutNode, color: cache.color });
        }

        if (cache.children.length > 0) {
            const childrenSpan =
                cache.children.reduce((acc, c) => acc + c.span, 0) +
                opts.orgHorizontalGap * Math.max(0, cache.children.length - 1);
            let cursorX = centerX - childrenSpan / 2;
            const childY = y + cache.size.height + opts.orgVerticalGap;
            for (const childCache of cache.children) {
                place(childCache, layoutNode, depth + 1, cursorX, childY);
                cursorX += childCache.span + opts.orgHorizontalGap;
            }
        }
    };

    place(rootCache, null, 0, -rootCache.span / 2, -rootCache.size.height / 2);

    return { layout: 'org', nodes, nodeMap, edges, bounds: computeBounds(nodes) };
}

function computeBounds(nodes: LayoutNode[]): LayoutBounds {
    if (nodes.length === 0) {
        return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
        if (n.x < minX) minX = n.x;
        if (n.y < minY) minY = n.y;
        if (n.x + n.width > maxX) maxX = n.x + n.width;
        if (n.y + n.height > maxY) maxY = n.y + n.height;
    }
    return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

function appendFloatingTrees(
    floating: FloatingRoot[] | undefined,
    layoutMode: LayoutMode,
    measure: (node: MindMapNode, depth: number) => NodeSize,
    opts: LayoutOptions,
    nodes: LayoutNode[],
    nodeMap: Map<string, LayoutNode>,
    edges: LayoutEdge[]
): void {
    if (!floating || floating.length === 0) return;

    floating.forEach((f, idx) => {
        const rootColor = f.node.color || BRANCH_PALETTE[(idx + 4) % BRANCH_PALETTE.length];

        if (layoutMode === 'org') {
            const buildCache = (node: MindMapNode, depth: number, inherited: string): MeasureCache => {
                const color = node.color || inherited;
                const size = measure(node, depth);
                if (node.collapsed || node.children.length === 0) {
                    return { node, size, span: size.width, children: [], color };
                }
                const children = node.children.map((c) => buildCache(c, depth + 1, color));
                const childrenSpan =
                    children.reduce((acc, c) => acc + c.span, 0) +
                    opts.orgHorizontalGap * Math.max(0, children.length - 1);
                return { node, size, span: Math.max(size.width, childrenSpan), children, color };
            };

            const rootCache = buildCache(f.node, 1, rootColor);
            const rootCenterX = f.x + rootCache.size.width / 2;

            const place = (
                cache: MeasureCache,
                parentLayout: LayoutNode | null,
                depth: number,
                centerX: number,
                topY: number
            ) => {
                const layoutNode: LayoutNode = {
                    node: cache.node,
                    parentId: parentLayout ? parentLayout.node.id : null,
                    depth,
                    side: 'down',
                    x: parentLayout ? centerX - cache.size.width / 2 : f.x,
                    y: topY,
                    width: cache.size.width,
                    height: cache.size.height,
                    color: cache.color,
                    isFloatingRoot: parentLayout === null ? true : undefined,
                };
                nodes.push(layoutNode);
                nodeMap.set(cache.node.id, layoutNode);
                if (parentLayout) {
                    edges.push({ from: parentLayout, to: layoutNode, color: cache.color });
                }

                if (cache.children.length > 0) {
                    const childrenSpan =
                        cache.children.reduce((acc, c) => acc + c.span, 0) +
                        opts.orgHorizontalGap * Math.max(0, cache.children.length - 1);
                    let cursorX = layoutNode.x + layoutNode.width / 2 - childrenSpan / 2;
                    const childY = topY + cache.size.height + opts.orgVerticalGap;
                    for (const c of cache.children) {
                        place(c, layoutNode, depth + 1, cursorX + c.span / 2, childY);
                        cursorX += c.span + opts.orgHorizontalGap;
                    }
                }
            };

            place(rootCache, null, 1, rootCenterX, f.y);
            return;
        }

        // Horizontal right-growing tree anchored at (f.x, f.y)
        const buildCache = (node: MindMapNode, depth: number, inherited: string): MeasureCache => {
            const color = node.color || inherited;
            const size = measure(node, depth);
            if (node.collapsed || node.children.length === 0) {
                return { node, size, span: size.height, children: [], color };
            }
            const children = node.children.map((c) => buildCache(c, depth + 1, color));
            const childrenSpan =
                children.reduce((acc, c) => acc + c.span, 0) +
                opts.verticalGap * Math.max(0, children.length - 1);
            return { node, size, span: Math.max(size.height, childrenSpan), children, color };
        };

        const rootCache = buildCache(f.node, 1, rootColor);
        const rootLayout: LayoutNode = {
            node: f.node,
            parentId: null,
            depth: 1,
            side: 'right',
            x: f.x,
            y: f.y,
            width: rootCache.size.width,
            height: rootCache.size.height,
            color: rootColor,
            isFloatingRoot: true,
        };
        nodes.push(rootLayout);
        nodeMap.set(f.node.id, rootLayout);

        const placeChildren = (parentCache: MeasureCache, parentLayout: LayoutNode, depth: number) => {
            if (parentCache.children.length === 0) return;
            const childrenSpan =
                parentCache.children.reduce((acc, c) => acc + c.span, 0) +
                opts.verticalGap * Math.max(0, parentCache.children.length - 1);
            let cursorY = parentLayout.y + parentLayout.height / 2 - childrenSpan / 2;
            for (const c of parentCache.children) {
                const centerY = cursorY + c.span / 2;
                const childLayout: LayoutNode = {
                    node: c.node,
                    parentId: parentLayout.node.id,
                    depth,
                    side: 'right',
                    x: parentLayout.x + parentLayout.width + opts.horizontalGap,
                    y: centerY - c.size.height / 2,
                    width: c.size.width,
                    height: c.size.height,
                    color: c.color,
                };
                nodes.push(childLayout);
                nodeMap.set(c.node.id, childLayout);
                edges.push({ from: parentLayout, to: childLayout, color: c.color });
                placeChildren(c, childLayout, depth + 1);
                cursorY += c.span + opts.verticalGap;
            }
        };

        placeChildren(rootCache, rootLayout, 2);
    });
}

export function computeLayout(
    doc: MindMapDocument,
    measure: (node: MindMapNode, depth: number) => NodeSize,
    options: Partial<LayoutOptions> = {}
): LayoutResult {
    const opts: LayoutOptions = { ...DEFAULT_LAYOUT_OPTIONS, ...options };
    const result =
        doc.layout === 'org'
            ? computeOrgTree(doc, measure, opts)
            : computeHorizontalTree(doc, measure, opts);

    appendFloatingTrees(
        doc.floating,
        doc.layout,
        measure,
        opts,
        result.nodes,
        result.nodeMap,
        result.edges
    );
    result.bounds = computeBounds(result.nodes);
    return result;
}

/** Builds a smooth cubic Bézier SVG path string for a parent -> child edge. */
export function buildEdgePath(edge: LayoutEdge, layout: LayoutMode): string {
    const { from, to } = edge;
    if (layout === 'org') {
        const x1 = from.x + from.width / 2;
        const y1 = from.y + from.height;
        const x2 = to.x + to.width / 2;
        const y2 = to.y;
        const cy = (y1 + y2) / 2;
        return `M ${x1} ${y1} C ${x1} ${cy}, ${x2} ${cy}, ${x2} ${y2}`;
    }

    const isLeft = to.side === 'left';
    const x1 = isLeft ? from.x : from.x + from.width;
    const y1 = from.y + from.height / 2;
    const x2 = isLeft ? to.x + to.width : to.x;
    const y2 = to.y + to.height / 2;
    const cx = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;
}
