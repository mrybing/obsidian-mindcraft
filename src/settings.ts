import { LayoutMode } from './model/mindmap-model';

export interface MindMapSettings {
    defaultLayout: LayoutMode;
    maxNodeWidth: number;
    horizontalGap: number;
    verticalGap: number;
}

export const DEFAULT_SETTINGS: MindMapSettings = {
    defaultLayout: 'mindmap',
    maxNodeWidth: 260,
    horizontalGap: 64,
    verticalGap: 18,
};
