import { App, PluginSettingTab, Setting } from 'obsidian';
import MindMapPlugin from './main';
import { LayoutMode } from './model/mindmap-model';

export class MindMapSettingsTab extends PluginSettingTab {
    plugin: MindMapPlugin;

    constructor(app: App, plugin: MindMapPlugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    display(): void {
        const { containerEl } = this;
        containerEl.empty();

        new Setting(containerEl)
            .setName('Default layout')
            .setDesc('Layout used when creating a new .mindmap file.')
            .addDropdown((dd) =>
                dd
                    .addOption('mindmap', 'Mind Map (Balanced)')
                    .addOption('right', 'Logic Chart (Right)')
                    .addOption('org', 'Organization Chart (Down)')
                    .setValue(this.plugin.settings.defaultLayout)
                    .onChange(async (value) => {
                        this.plugin.settings.defaultLayout = value as LayoutMode;
                        await this.plugin.saveSettings();
                    })
            );

        new Setting(containerEl)
            .setName('Max node width (auto-wrap)')
            .setDesc('Maximum width of a node before long text wraps automatically (px). Drag a node\'s bottom-right handle to override per node.')
            .addText((text) =>
                text
                    .setValue(String(this.plugin.settings.maxNodeWidth ?? 260))
                    .setPlaceholder('260')
                    .onChange(async (value) => {
                        const n = Number.parseInt(value, 10);
                        if (!Number.isNaN(n) && n >= 80 && n <= 1200) {
                            this.plugin.settings.maxNodeWidth = n;
                            await this.plugin.saveSettings();
                        }
                    })
            );

        new Setting(containerEl)
            .setName('Horizontal spacing')
            .setDesc('Horizontal distance between parent and child nodes (px).')
            .addText((text) =>
                text
                    .setValue(String(this.plugin.settings.horizontalGap))
                    .setPlaceholder('64')
                    .onChange(async (value) => {
                        const n = Number.parseInt(value, 10);
                        if (!Number.isNaN(n) && n >= 20 && n <= 240) {
                            this.plugin.settings.horizontalGap = n;
                            await this.plugin.saveSettings();
                        }
                    })
            );

        new Setting(containerEl)
            .setName('Vertical spacing')
            .setDesc('Vertical distance between sibling nodes (px).')
            .addText((text) =>
                text
                    .setValue(String(this.plugin.settings.verticalGap))
                    .setPlaceholder('18')
                    .onChange(async (value) => {
                        const n = Number.parseInt(value, 10);
                        if (!Number.isNaN(n) && n >= 4 && n <= 120) {
                            this.plugin.settings.verticalGap = n;
                            await this.plugin.saveSettings();
                        }
                    })
            );
    }
}
