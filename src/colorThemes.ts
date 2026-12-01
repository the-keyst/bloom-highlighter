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

const colorVisionAware: ColorTheme = {
    id: 'color-vision-aware',
    name: 'Color Vision Aware',
    description: 'Separates warm, cool and neutral hues while avoiding red-green-only distinctions.',
    colors: {
        alert: '#f0ad4e',
        logic: '#55b8d8',
        mutation: '#f27b35',
        guards: '#67c587',
        anchor: '#e6e1d5',
        interface: '#f3d35c',
        native: '#6797e8',
        prototype: '#b293e6',
        structural: '#e478a6',
        internal: '#c17bbd',
        danger: '#f05b67',
        functions: '#62c6b0'
    },
    lightColors: {
        alert: '#825700',
        logic: '#126078',
        mutation: '#884000',
        guards: '#2b6841',
        anchor: '#4f4b44',
        interface: '#756000',
        native: '#234f92',
        prototype: '#60438c',
        structural: '#8a315b',
        internal: '#744073',
        danger: '#a72e3f',
        functions: '#176859'
    }
};

const highContrast: ColorTheme = {
    id: 'high-contrast',
    name: 'High Contrast',
    description: 'Bright dark-editor colors and deep light-editor colors for stronger separation.',
    colors: {
        alert: '#ff9b8e',
        logic: '#72e1f4',
        mutation: '#ffc36d',
        guards: '#87eab2',
        anchor: '#faf7ed',
        interface: '#ffe37a',
        native: '#89bcff',
        prototype: '#c1adff',
        structural: '#ffa2cb',
        internal: '#dfabf3',
        danger: '#ff6673',
        functions: '#87e5d1'
    },
    lightColors: {
        alert: '#8b211d',
        logic: '#00535f',
        mutation: '#7b3900',
        guards: '#185c36',
        anchor: '#373633',
        interface: '#645000',
        native: '#174d91',
        prototype: '#4e388e',
        structural: '#84234f',
        internal: '#6e287b',
        danger: '#9e1725',
        functions: '#07584c'
    }
};

const warmFocus: ColorTheme = {
    id: 'warm-focus',
    name: 'Warm Focus',
    description: 'Soft, warm accents balanced with cool blues and violets.',
    colors: {
        alert: '#ff907e',
        logic: '#68c9df',
        mutation: '#f6ad70',
        guards: '#8bd5a5',
        anchor: '#e8dfd3',
        interface: '#f2d27b',
        native: '#82afe9',
        prototype: '#b49ee7',
        structural: '#e993b6',
        internal: '#cf9be0',
        danger: '#f45f68',
        functions: '#76cdb8'
    },
    lightColors: {
        alert: '#913a35',
        logic: '#086778',
        mutation: '#8b480e',
        guards: '#286143',
        anchor: '#4f4a44',
        interface: '#715b08',
        native: '#285488',
        prototype: '#59458d',
        structural: '#873c60',
        internal: '#704080',
        danger: '#a52e38',
        functions: '#176455'
    }
};

export const builtInColorThemes: readonly ColorTheme[] = [
    bloomBalanced, oceanGlass, colorVisionAware, highContrast, warmFocus
];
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
