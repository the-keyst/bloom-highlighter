import { categories, OperationalKey } from './core/schemaParser';

export type ColorPalette = Record<OperationalKey, string>;

export interface ColorTheme {
    id: string;
    name: string;
    description: string;
    colors: ColorPalette;
    lightColors: ColorPalette;
}

export type SavedColorTheme = Omit<ColorTheme, 'description'>;

export const COLOR_THEME_STATE_KEY = 'bloom.colorThemes';

const bloomBalanced: ColorTheme = {
    id: 'bloom-balanced',
    name: 'Bloom Balanced',
    description: 'A clean, distinct palette tuned for dark and light editors.',
    colors: {
        alert: '#ff7b72',
        logic: '#45c6d8',
        mutation: '#f4a259',
        guards: '#78d6a2',
        anchor: '#e8e3d8',
        interface: '#f2d16b',
        native: '#72a7f2',
        prototype: '#aa97f1',
        structural: '#f08cb8',
        internal: '#ce8be5',
        danger: '#ff4d5a',
        functions: '#67c9b7'
    },
    lightColors: {
        alert: '#b13c36',
        logic: '#007783',
        mutation: '#a94e00',
        guards: '#21754d',
        anchor: '#4a4a48',
        interface: '#806000',
        native: '#2e5fa8',
        prototype: '#6250a4',
        structural: '#a23866',
        internal: '#853a91',
        danger: '#b4232d',
        functions: '#0d6b61'
    }
};

const oceanGlass: ColorTheme = {
    id: 'ocean-glass',
    name: 'Ocean Glass',
    description: 'A cooler palette with crisp aqua, blue and violet accents.',
    colors: {
        alert: '#ff8b7b',
        logic: '#4dd0c8',
        mutation: '#f0a66a',
        guards: '#83d7a8',
        anchor: '#dce7e9',
        interface: '#ded18a',
        native: '#72b6f5',
        prototype: '#a99bf2',
        structural: '#e89ac2',
        internal: '#c69be7',
        danger: '#f25366',
        functions: '#72c9d0'
    },
    lightColors: {
        alert: '#a3433d',
        logic: '#08756e',
        mutation: '#99500e',
        guards: '#287149',
        anchor: '#46545a',
        interface: '#75650a',
        native: '#285e9a',
        prototype: '#5d4ca0',
        structural: '#993b69',
        internal: '#783d8c',
        danger: '#ad2f45',
        functions: '#176a72'
    }
};

export const builtInColorThemes: readonly ColorTheme[] = [bloomBalanced, oceanGlass];
export const defaultColorTheme = bloomBalanced;

const legacyDefinitionColors: ColorPalette = {
    alert: '#ff0055',
    logic: '#00f2ff',
    mutation: '#ff8c00',
    guards: '#34d399',
    anchor: '#ffffff',
    interface: '#fbbf24',
    native: '#38bdf8',
    prototype: '#818cf8',
    structural: '#f472b6',
    internal: '#a855f7',
    danger: '#ff4d4d',
    functions: '#fbbf24'
};

export function defaultCategoryColor(key: OperationalKey, definitionColor: unknown): string {
    if (typeof definitionColor === 'string' &&
        /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(definitionColor) &&
        definitionColor.toLowerCase() !== legacyDefinitionColors[key]) return definitionColor;
    return defaultColorTheme.colors[key];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
    !!value && typeof value === 'object' && !Array.isArray(value);

const isColorPalette = (value: unknown): value is ColorPalette => {
    if (!isRecord(value)) return false;
    return categories.every(key => {
        const color = value[key];
        return typeof color === 'string' && /^#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.test(color);
    });
};

export function validateSavedColorThemes(value: unknown): SavedColorTheme[] {
    if (!Array.isArray(value)) throw new Error('Saved color themes must be an array.');
    const themes: SavedColorTheme[] = [];
    const ids = new Set<string>();
    const names = new Set(builtInColorThemes.map(theme => theme.name.toLocaleLowerCase()));
    for (const item of value) {
        const colors = isRecord(item) ? item.colors : undefined;
        const lightColors = isRecord(item) ? item.lightColors : undefined;
        if (!isRecord(item) || typeof item.id !== 'string' || !/^custom-[a-z0-9-]+$/.test(item.id) ||
            typeof item.name !== 'string' || !item.name.trim() || item.name !== item.name.trim() ||
            !isColorPalette(colors) || !isColorPalette(lightColors)) {
            throw new Error('A saved color theme is invalid.');
        }
        const normalizedName = item.name.toLocaleLowerCase();
        if (ids.has(item.id) || names.has(normalizedName)) {
            throw new Error('Saved color theme IDs and names must be unique.');
        }
        ids.add(item.id);
        names.add(normalizedName);
        themes.push({
            id: item.id,
            name: item.name,
            colors: Object.fromEntries(categories.map(key => [key, colors[key]])) as ColorPalette,
            lightColors: Object.fromEntries(categories.map(key => [key, lightColors[key]])) as ColorPalette
        });
    }
    return themes;
}

export function createColorThemeId(name: string, existing: readonly SavedColorTheme[]): string {
    const base = `custom-${name.toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'theme'}`;
    const used = new Set([...builtInColorThemes.map(theme => theme.id), ...existing.map(theme => theme.id)]);
    let id = base;
    let suffix = 2;
    while (used.has(id)) id = `${base}-${suffix++}`;
    return id;
}
