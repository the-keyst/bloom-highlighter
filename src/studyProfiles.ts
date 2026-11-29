import { categories, OperationalKey } from './core/schemaParser';

export type StudyIcon = 'flow' | 'types' | 'effects' | 'structure' | 'profile';

export interface StudyRecipe {
    id: string;
    name: string;
    description: string;
    icon: StudyIcon;
    categories: OperationalKey[];
}

export interface StudyProfile {
    id: string;
    name: string;
    categories: OperationalKey[];
}

export type ActiveStudy = { kind: 'profile' | 'recipe'; id: string };

export const categoryLabels: Record<OperationalKey, string> = {
    alert: 'Errors and warnings', logic: 'Conditions and derived values', mutation: 'Writes and state changes',
    guards: 'Flow and lifecycle', interface: 'Contracts and functions', native: 'Built-in types and APIs',
    prototype: 'Inheritance and special methods', structural: 'Declarations and modules',
    anchor: 'Stable values', internal: 'Private identifiers', danger: 'Potentially risky operations', functions: 'Functions and calls'
};

const recipes: readonly StudyRecipe[] = [
    { id: 'control-flow', name: 'Control flow', description: 'Conditions, branches and exits',
        icon: 'flow', categories: ['alert', 'logic', 'guards'] },
    { id: 'types', name: 'Types and contracts', description: 'Declarations, built-in types and interfaces',
        icon: 'types', categories: ['interface', 'native'] },
    { id: 'side-effects', name: 'Side effects', description: 'Writes and potentially risky operations',
        icon: 'effects', categories: ['mutation', 'danger'] },
    { id: 'program-structure', name: 'Program structure', description: 'Modules, stable values and private names',
        icon: 'structure', categories: ['structural', 'anchor', 'internal'] }
];

export function recipesForLanguage(available: readonly OperationalKey[]): StudyRecipe[] {
    const supported = new Set(available);
    return recipes.map(recipe => ({
        ...recipe,
        categories: recipe.categories.filter(category => supported.has(category))
    })).filter(recipe => recipe.categories.length > 0);
}

export function recipeById(id: string): StudyRecipe | undefined {
    const recipe = recipes.find(candidate => candidate.id === id);
    return recipe && { ...recipe, categories: [...recipe.categories] };
}

export function validateStudyProfiles(value: unknown): StudyProfile[] {
    if (!Array.isArray(value)) throw new Error('Saved study profiles must be a list.');
    const ids = new Set<string>();
    for (const [index, candidate] of value.entries()) {
        if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
            throw new Error(`Saved study profile ${index + 1} is invalid.`);
        }
        const profile = candidate as Record<string, unknown>;
        if (typeof profile.id !== 'string' || !profile.id || typeof profile.name !== 'string' ||
            !profile.name.trim() || !Array.isArray(profile.categories) || !profile.categories.length ||
            profile.categories.some(key => typeof key !== 'string' || !categories.includes(key as OperationalKey))) {
            throw new Error(`Saved study profile ${index + 1} is invalid.`);
        }
        if (ids.has(profile.id)) throw new Error(`Duplicate saved study profile id: ${profile.id}.`);
        ids.add(profile.id);
    }
    return value.map(candidate => {
        const profile = candidate as StudyProfile;
        return { ...profile, categories: [...new Set(profile.categories)] };
    });
}

export function createStudyProfileId(name: string, profiles: readonly StudyProfile[]): string {
    const base = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'study';
    const ids = new Set(profiles.map(profile => profile.id));
    let id = base;
    let suffix = 2;
    while (ids.has(id)) id = `${base}-${suffix++}`;
    return id;
}
