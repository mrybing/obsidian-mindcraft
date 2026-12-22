import { Notice } from 'obsidian';
import { buildEdgePath, LayoutResult } from './engine/layout';

function escapeXml(str: string): string {
    return str
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function stripWikilinkSyntax(text: string): string {
    return text.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_m, target: string, alias?: string) => alias || target);
}

function wrapSvgText(text: string, maxWidthPx: number, fontSize: number): string[] {
    const out: string[] = [];
    const usable = Math.max(40, maxWidthPx);
    const charWidth = (ch: string) => (ch.charCodeAt(0) > 255 ? fontSize : fontSize * 0.56);

    for (const para of text.split('\n')) {
        if (!para) {
            out.push('');
            continue;
        }
        let line = '';
        let w = 0;
        for (const ch of para) {
            const cw = charWidth(ch);
            if (line && w + cw > usable) {
                out.push(line);
                line = ch;
                w = cw;
            } else {
                line += ch;
                w += cw;
            }
        }
        if (line) out.push(line);
    }
    return out.length ? out : [''];
}

/**
 * Generates a clean, self-contained SVG string from the current layout so it
 * can be exported directly or rasterized to PNG without foreignObject tainting.
 */
export function buildStandaloneSvg(layout: LayoutResult, containerEl: HTMLElement): string {
    const style = getComputedStyle(containerEl);
    const bg = style.getPropertyValue('--background-primary').trim() || '#ffffff';
    const cardBg = style.getPropertyValue('--background-secondary').trim() || '#f5f6f8';
    const textColor = style.getPropertyValue('--text-normal').trim() || '#222222';
    const fontFamily = style.getPropertyValue('--font-text').trim() || 'sans-serif';

    const pad = 40;
    const vx = layout.bounds.minX - pad;
    const vy = layout.bounds.minY - pad;
    const vw = Math.max(200, Math.ceil(layout.bounds.width + pad * 2));
    const vh = Math.max(120, Math.ceil(layout.bounds.height + pad * 2));

    const parts: string[] = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${vw}" height="${vh}" viewBox="${vx} ${vy} ${vw} ${vh}">`,
        `<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="${escapeXml(bg)}" />`,
    ];

    for (const edge of layout.edges) {
        const d = buildEdgePath(edge, layout.layout);
        const sw = edge.from.depth === 0 ? 2.6 : 2;
        parts.push(
            `<path d="${d}" fill="none" stroke="${escapeXml(edge.color)}" stroke-width="${sw}" stroke-linecap="round" />`
        );
    }

    for (const ln of layout.nodes) {
        const plain = stripWikilinkSyntax(ln.node.text);
        const rx = ln.depth === 0 ? 10 : 7;
        const fill = ln.depth === 0 ? ln.color : cardBg;
        const stroke = ln.color;
        const strokeWidth = ln.depth === 0 ? 0 : ln.depth === 1 ? 2 : 1.25;
        const fillText = ln.depth === 0 ? '#ffffff' : textColor;
        const fontSize = ln.depth === 0 ? 16 : ln.depth === 1 ? 14 : 13;
        const fontWeight = ln.depth <= 1 ? '600' : '400';
        const padX = ln.depth === 0 ? 44 : ln.depth === 1 ? 30 : 24;
        const wrappedLines = wrapSvgText(plain, ln.width - padX, fontSize);
        const lineHeight = fontSize * 1.35;
        const totalTextH = wrappedLines.length * lineHeight;
        const startY = ln.y + (ln.height - totalTextH) / 2 + lineHeight / 2;

        parts.push(
            `<rect x="${ln.x}" y="${ln.y}" width="${ln.width}" height="${ln.height}" rx="${rx}" ry="${rx}" fill="${escapeXml(fill)}" stroke="${escapeXml(stroke)}" stroke-width="${strokeWidth}" />`
        );
        const tspans = wrappedLines
            .map(
                (line, idx) =>
                    `<tspan x="${ln.x + ln.width / 2}" y="${startY + idx * lineHeight}">${escapeXml(line)}</tspan>`
            )
            .join('');
        parts.push(
            `<text fill="${escapeXml(fillText)}" font-family="${escapeXml(fontFamily)}" font-size="${fontSize}" font-weight="${fontWeight}" text-anchor="middle" dominant-baseline="central">${tspans}</text>`
        );
    }

    parts.push('</svg>');
    return parts.join('\n');
}

export async function copyLayoutPngToClipboard(layout: LayoutResult | null, containerEl: HTMLElement): Promise<void> {
    if (!layout) {
        new Notice('Nothing to copy');
        return;
    }

    try {
        const svgStr = buildStandaloneSvg(layout, containerEl);
        const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);

        const img = new Image();
        await new Promise<void>((resolve, reject) => {
            img.onload = () => resolve();
            img.onerror = (err) => reject(err);
            img.src = url;
        });

        const dpr = Math.min(window.devicePixelRatio || 2, 2);
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(img.width * dpr);
        canvas.height = Math.ceil(img.height * dpr);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Could not acquire 2D canvas context');

        ctx.scale(dpr, dpr);
        ctx.drawImage(img, 0, 0);
        URL.revokeObjectURL(url);

        const pngBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!pngBlob) throw new Error('Failed to encode PNG');

        await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
        new Notice('Mind map PNG copied to clipboard');
    } catch (err) {
        console.error('Failed to copy mind map image:', err);
        new Notice('Failed to copy image to clipboard');
    }
}
