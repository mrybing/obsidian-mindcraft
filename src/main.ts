import { Notice, Plugin, TFile, TFolder, WorkspaceLeaf } from 'obsidian';
import { MM_FILE_EXTENSION, MM_VIEW_TYPE } from './constants';
import { MindMapFileView } from './mindmap-file-view';
import { createDefaultDocument, importFromMarkdown, serializeDocument } from './model/mindmap-model';
import { DEFAULT_SETTINGS, MindMapSettings } from './settings';
import { MindMapSettingsTab } from './settings-tab';

export default class MindMapPlugin extends Plugin {
    settings: MindMapSettings;

    async onload(): Promise<void> {
        await this.loadSettings();

        this.registerView(
            MM_VIEW_TYPE,
            (leaf: WorkspaceLeaf) => new MindMapFileView(leaf, this)
        );

        this.registerExtensions([MM_FILE_EXTENSION], MM_VIEW_TYPE);

        this.addRibbonIcon('git-fork', 'Create new mind map', () => {
            void this.createNewMindMap();
        });

        this.addCommand({
            id: 'create-new-mind-map',
            name: 'Create new mind map',
            callback: () => {
                void this.createNewMindMap();
            },
        });

        this.addCommand({
            id: 'convert-markdown-to-mind-map',
            name: 'Convert current Markdown note to mind map',
            checkCallback: (checking) => {
                const file = this.app.workspace.getActiveFile();
                if (!file || file.extension !== 'md') return false;
                if (!checking) {
                    void this.convertMarkdownFileToMindMap(file);
                }
                return true;
            },
        });

        this.addCommand({
            id: 'export-mind-map-markdown',
            name: 'Export current mind map as Markdown',
            checkCallback: (checking) => {
                const view = this.app.workspace.getActiveViewOfType(MindMapFileView);
                if (!view) return false;
                if (!checking) {
                    void view.exportAsMarkdownFile();
                }
                return true;
            },
        });

        this.registerEvent(
            this.app.workspace.on('file-menu', (menu, file) => {
                if (file instanceof TFolder) {
                    menu.addItem((item) =>
                        item
                            .setIcon('git-fork')
                            .setTitle('New mind map')
                            .onClick(() => {
                                void this.createNewMindMap(file);
                            })
                    );
                } else if (file instanceof TFile && file.extension === 'md') {
                    menu.addItem((item) =>
                        item
                            .setIcon('git-fork')
                            .setTitle('Convert to Mind Map (.mindmap)')
                            .onClick(() => {
                                void this.convertMarkdownFileToMindMap(file);
                            })
                    );
                }
            })
        );

        this.addSettingTab(new MindMapSettingsTab(this.app, this));
    }

    async loadSettings(): Promise<void> {
        const saved = await this.loadData();
        this.settings = Object.assign({}, DEFAULT_SETTINGS, saved);
    }

    async saveSettings(): Promise<void> {
        await this.saveData(this.settings);
        for (const leaf of this.app.workspace.getLeavesOfType(MM_VIEW_TYPE)) {
            if (leaf.view instanceof MindMapFileView) {
                leaf.view.updateSettings();
            }
        }
    }

    async createNewMindMap(folder?: TFolder): Promise<void> {
        const targetFolder =
            folder ??
            this.app.fileManager.getNewFileParent(
                this.app.workspace.getActiveFile()?.path ?? ''
            );
        const prefix = targetFolder.path === '/' || targetFolder.path === '' ? '' : `${targetFolder.path}/`;

        let base = 'Untitled Mind Map';
        let path = `${prefix}${base}.${MM_FILE_EXTENSION}`;
        let index = 1;
        while (this.app.vault.getAbstractFileByPath(path)) {
            base = `Untitled Mind Map ${index}`;
            path = `${prefix}${base}.${MM_FILE_EXTENSION}`;
            index++;
        }

        try {
            const doc = createDefaultDocument(base, this.settings.defaultLayout);
            const file = await this.app.vault.create(path, serializeDocument(doc));
            const leaf = this.app.workspace.getLeaf(false);
            await leaf.openFile(file);
        } catch (err) {
            console.error('Failed to create mind map file:', err);
            new Notice('Failed to create new mind map file');
        }
    }

    async convertMarkdownFileToMindMap(sourceFile: TFile): Promise<void> {
        try {
            const raw = await this.app.vault.cachedRead(sourceFile);
            const doc = importFromMarkdown(raw, sourceFile.basename, this.settings.defaultLayout);

            const folderPath = sourceFile.parent?.path ?? '';
            const prefix = folderPath === '/' || folderPath === '' ? '' : `${folderPath}/`;
            let path = `${prefix}${sourceFile.basename}.${MM_FILE_EXTENSION}`;
            let index = 1;
            while (this.app.vault.getAbstractFileByPath(path)) {
                path = `${prefix}${sourceFile.basename} ${index}.${MM_FILE_EXTENSION}`;
                index++;
            }

            const created = await this.app.vault.create(path, serializeDocument(doc));
            const leaf = this.app.workspace.getLeaf(true);
            await leaf.openFile(created);
            new Notice(`Converted to ${created.name}`);
        } catch (err) {
            console.error('Failed to convert Markdown to mind map:', err);
            new Notice('Failed to convert Markdown to mind map');
        }
    }

    onunload(): void {
        // Leave open leaves intact so user workspace layout is preserved across updates.
    }
}
