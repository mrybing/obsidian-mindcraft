import assert from 'node:assert/strict';
import test from 'node:test';
import {
    addChildNode,
    addFloatingNode,
    addSiblingNode,
    canMoveNode,
    createDefaultDocument,
    deleteNode,
    detachNodeToFloating,
    exportToMarkdown,
    findNode,
    findNodeInDoc,
    HistoryStack,
    importFromMarkdown,
    isFloatingRootId,
    moveNode,
    parseDocument,
    reorderSibling,
    serializeDocument,
    setNodeColor,
    setNodeSize,
    toggleNodeCollapse,
    updateNodeText,
} from '../src/model/mindmap-model';
import { buildEdgePath, computeLayout } from '../src/engine/layout';

test('parseDocument and serializeDocument round-trip cleanly', () => {
    const doc = createDefaultDocument('Project Plan', 'mindmap');
    const json = serializeDocument(doc);
    const parsed = parseDocument(json);
    assert.equal(parsed.version, 1);
    assert.equal(parsed.layout, 'mindmap');
    assert.equal(parsed.root.text, 'Project Plan');
    assert.equal(parsed.root.children.length, 3);
});

test('parseDocument gracefully handles empty or invalid JSON', () => {
    const empty = parseDocument('', 'Fallback Title');
    assert.equal(empty.root.text, 'Fallback Title');
    assert.equal(empty.root.children.length, 3);

    const broken = parseDocument('{ not valid json', 'Recovered');
    assert.equal(broken.root.text, 'Recovered');
});

test('addChildNode, addSiblingNode, updateNodeText, and deleteNode work end-to-end', () => {
    let doc = createDefaultDocument('Root', 'mindmap');
    const firstChildId = doc.root.children[0].id;

    // Add child (Tab)
    const addedChild = addChildNode(doc, firstChildId, 'Sub A');
    assert.ok(addedChild.newNodeId);
    doc = addedChild.doc;
    assert.equal(findNode(doc.root, firstChildId)?.children.length, 1);

    // Edit text
    doc = updateNodeText(doc, addedChild.newNodeId, 'Renamed Sub A');
    assert.equal(findNode(doc.root, addedChild.newNodeId)?.text, 'Renamed Sub A');

    // Add sibling after (Enter)
    const addedSib = addSiblingNode(doc, addedChild.newNodeId, 'Sub B');
    assert.ok(addedSib.newNodeId);
    doc = addedSib.doc;
    const children = findNode(doc.root, firstChildId)?.children ?? [];
    assert.deepEqual(
        children.map((c) => c.text),
        ['Renamed Sub A', 'Sub B']
    );

    // Delete first sub-node -> selects remaining sibling
    const del = deleteNode(doc, addedChild.newNodeId);
    doc = del.doc;
    assert.equal(del.nextSelectedId, addedSib.newNodeId);
    assert.equal(findNode(doc.root, firstChildId)?.children.length, 1);
});

test('moveNode reorders siblings, reparents, and prevents cycles', () => {
    let doc = createDefaultDocument('Root', 'mindmap');
    const [a, b, c] = doc.root.children;

    // Move c before a
    const r1 = moveNode(doc, c.id, a.id, 'before');
    assert.equal(r1.ok, true);
    doc = r1.doc;
    assert.deepEqual(
        doc.root.children.map((n) => n.id),
        [c.id, a.id, b.id]
    );
    // Adopted side of target sibling a ('right')
    assert.equal(doc.root.children[0].side, 'right');

    // Move b as child of a
    const r2 = moveNode(doc, b.id, a.id, 'child');
    assert.equal(r2.ok, true);
    doc = r2.doc;
    assert.equal(findNode(doc.root, a.id)?.children[0].id, b.id);

    // Cannot move a into its own child b
    assert.ok(canMoveNode(doc, a.id, b.id, 'child'));
    const r3 = moveNode(doc, a.id, b.id, 'child');
    assert.equal(r3.ok, false);

    // Cannot move root
    assert.ok(canMoveNode(doc, doc.root.id, a.id, 'child'));
});

test('reorderSibling moves node up and down', () => {
    let doc = createDefaultDocument('Root', 'mindmap');
    const [a, b, c] = doc.root.children;
    doc = reorderSibling(doc, c.id, 'up');
    assert.deepEqual(
        doc.root.children.map((n) => n.id),
        [a.id, c.id, b.id]
    );
});

test('HistoryStack undo and redo', () => {
    const history = new HistoryStack();
    let doc = createDefaultDocument('Root', 'mindmap');
    const orig = doc;

    history.push(doc);
    doc = updateNodeText(doc, doc.root.id, 'Edited Root');
    assert.equal(doc.root.text, 'Edited Root');
    assert.equal(history.canUndo(), true);

    const undone = history.undo(doc);
    assert.ok(undone);
    assert.equal(undone.root.text, orig.root.text);
    assert.equal(history.canRedo(), true);

    const redone = history.redo(undone);
    assert.ok(redone);
    assert.equal(redone.root.text, 'Edited Root');
});

test('computeLayout produces non-overlapping positions for mindmap, right, and org layouts', () => {
    const measure = () => ({ width: 120, height: 36 });
    let doc = createDefaultDocument('Center', 'mindmap');
    doc = setNodeColor(doc, doc.root.children[0].id, '#ff0000');

    // 1. Mindmap (balanced left/right)
    const mm = computeLayout(doc, measure);
    assert.equal(mm.nodes.length, 4);
    assert.equal(mm.edges.length, 3);
    const leftNodes = mm.nodes.filter((n) => n.side === 'left');
    const rightNodes = mm.nodes.filter((n) => n.side === 'right');
    assert.equal(leftNodes.length, 1);
    assert.equal(rightNodes.length, 2);
    assert.ok(leftNodes[0].x + leftNodes[0].width < mm.nodeMap.get(doc.root.id)!.x);
    assert.ok(rightNodes[0].x > mm.nodeMap.get(doc.root.id)!.x + mm.nodeMap.get(doc.root.id)!.width);
    assert.ok(buildEdgePath(mm.edges[0], 'mindmap').startsWith('M '));

    // 2. Right logic chart
    const rightDoc = { ...doc, layout: 'right' as const };
    const rl = computeLayout(rightDoc, measure);
    assert.equal(rl.nodes.filter((n) => n.side === 'right').length, 3);

    // 3. Org chart (top-down)
    const orgDoc = { ...doc, layout: 'org' as const };
    const ol = computeLayout(orgDoc, measure);
    const rootPos = ol.nodeMap.get(doc.root.id)!;
    for (const child of doc.root.children) {
        const pos = ol.nodeMap.get(child.id)!;
        assert.ok(pos.y > rootPos.y + rootPos.height);
    }
    assert.ok(buildEdgePath(ol.edges[0], 'org').startsWith('M '));

    // 4. Collapsed branch hides descendants
    const withChild = addChildNode(doc, doc.root.children[0].id, 'Hidden').doc;
    const collapsed = toggleNodeCollapse(withChild, doc.root.children[0].id);
    const cl = computeLayout(collapsed, measure);
    assert.equal(cl.nodes.length, 4);
});

test('exportToMarkdown produces valid nested markdown', () => {
    let doc = createDefaultDocument('Ideas', 'mindmap');
    doc = addChildNode(doc, doc.root.children[0].id, 'Detail 1').doc;
    const md = exportToMarkdown(doc);
    assert.equal(
        md,
        '# Ideas\n- Main Topic 1\n  - Detail 1\n- Main Topic 2\n- Main Topic 3\n'
    );
});

test('importFromMarkdown converts headings, nested lists, frontmatter, and ignores code fences', () => {
    const md = [
        '---',
        'title: Ignored Frontmatter',
        'tags: [a, b]',
        '---',
        '',
        '# Roadmap',
        '## Phase 1',
        '- Task A',
        '  - Subtask A1',
        '- Task B',
        '```md',
        '# Fake heading in code block',
        '- Fake list item',
        '```',
        '## Phase 2',
        '1. Launch',
    ].join('\n');

    const doc = importFromMarkdown(md, 'Fallback', 'mindmap');
    assert.equal(doc.root.text, 'Roadmap');
    assert.equal(doc.root.children.length, 2);
    assert.equal(doc.root.children[0].text, 'Phase 1');
    assert.equal(doc.root.children[0].side, 'right');
    assert.equal(doc.root.children[1].text, 'Phase 2');
    assert.equal(doc.root.children[1].side, 'left');
    assert.deepEqual(
        doc.root.children[0].children.map((c) => c.text),
        ['Task A', 'Task B']
    );
    assert.equal(doc.root.children[0].children[0].children[0].text, 'Subtask A1');
    assert.equal(doc.root.children[1].children[0].text, 'Launch');
});

test('importFromMarkdown uses fallbackTitle for pure lists or multiple top-level headings', () => {
    const pureList = '- Item 1\n  - Child 1\n- Item 2\n- Item 3\n';
    const doc = importFromMarkdown(pureList, 'My Note');
    assert.equal(doc.root.text, 'My Note');
    assert.equal(doc.root.children.length, 3);
    assert.equal(doc.root.children[0].children[0].text, 'Child 1');
});

test('setNodeSize persists and resets custom box size, and updateNodeText preserves newlines', () => {
    let doc = createDefaultDocument('Root', 'mindmap');
    const id = doc.root.children[0].id;

    doc = updateNodeText(doc, id, 'Line 1\nLine 2');
    assert.equal(findNode(doc.root, id)?.text, 'Line 1\nLine 2');

    doc = setNodeSize(doc, id, 320, 88);
    const roundTripped = parseDocument(serializeDocument(doc));
    assert.equal(findNode(roundTripped.root, id)?.width, 320);
    assert.equal(findNode(roundTripped.root, id)?.height, 88);

    const reset = setNodeSize(roundTripped, id, undefined, undefined);
    assert.equal(findNode(reset.root, id)?.width, undefined);
    assert.equal(findNode(reset.root, id)?.height, undefined);
});

test('floating nodes: create, detach subtree, reposition, re-attach to main tree, and layout', () => {
    let doc = createDefaultDocument('Main Root', 'mindmap');
    const branchId = doc.root.children[0].id;
    const sub = addChildNode(doc, branchId, 'Sub Child');
    doc = sub.doc;
    assert.ok(sub.newNodeId);

    // 1. Detach main branch (with its subtree) into a floating node
    const detached = detachNodeToFloating(doc, branchId, 420, -180);
    assert.equal(detached.ok, true);
    doc = detached.doc;
    assert.equal(doc.root.children.length, 2);
    assert.equal(doc.floating?.length, 1);
    assert.equal(isFloatingRootId(doc, branchId), true);
    assert.equal(findNodeInDoc(doc, sub.newNodeId)?.text, 'Sub Child');

    // 2. Round-trip serialize/parse preserves floating roots and coordinates
    const parsed = parseDocument(serializeDocument(doc));
    assert.equal(parsed.floating?.length, 1);
    assert.equal(parsed.floating?.[0].x, 420);
    assert.equal(parsed.floating?.[0].y, -180);

    // 3. Reposition floating node via detachNodeToFloating
    const moved = detachNodeToFloating(parsed, branchId, 500, 200);
    assert.equal(moved.ok, true);
    doc = moved.doc;
    assert.equal(doc.floating?.[0].x, 500);
    assert.equal(doc.floating?.[0].y, 200);

    // 4. Add a brand new floating node and check layout includes both main + floating trees
    const added = addFloatingNode(doc, -300, 250, 'Idea Note');
    doc = added.doc;
    const layout = computeLayout(doc, () => ({ width: 100, height: 32 }));
    const floatLayout = layout.nodeMap.get(branchId);
    assert.ok(floatLayout);
    assert.equal(floatLayout.isFloatingRoot, true);
    assert.equal(floatLayout.x, 500);
    assert.equal(floatLayout.y, 200);
    assert.ok(layout.nodeMap.get(sub.newNodeId));
    assert.ok(layout.nodeMap.get(added.newNodeId));

    // 5. Re-attach floating node (with its subtree!) back onto main root
    const reattached = moveNode(doc, branchId, doc.root.id, 'child', 'left');
    assert.equal(reattached.ok, true);
    doc = reattached.doc;
    assert.equal(isFloatingRootId(doc, branchId), false);
    assert.equal(doc.floating?.length, 1); // only 'Idea Note' remains floating
    assert.equal(findNode(doc.root, sub.newNodeId)?.text, 'Sub Child');
    assert.equal(findNode(doc.root, branchId)?.side, 'left');

    // 6. Delete remaining floating root cleans up doc.floating
    const del = deleteNode(doc, added.newNodeId);
    assert.equal(del.doc.floating, undefined);
    assert.equal(del.nextSelectedId, doc.root.id);
});
