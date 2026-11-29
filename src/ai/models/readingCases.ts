import type { LanguageSchema } from '../../core/loader';
import type { ConstructKind } from '../../core/constructs';
import type { OperationalKey } from '../../core/schemaParser';

export interface ReadingCase {
    id: string;
    name: string;
    description: string;
    categories: readonly OperationalKey[];
    priorities: Partial<Record<OperationalKey, number>>;
    constructPriorities: Partial<Record<ConstructKind, number>>;
}

export const targetConstructLabels: Partial<Record<ConstructKind, string>> = {
    'error-handling': 'Error path',
    branch: 'Branch',
    loop: 'Loop',
    return: 'Exit',
    async: 'Async boundary',
    mutation: 'State change',
    route: 'Route',
    handler: 'Handler',
    middleware: 'Middleware',
    authorization: 'Authorization',
    validation: 'Validation',
    'data-access': 'Data access',
    component: 'Component',
    render: 'Render path',
    lifecycle: 'Lifecycle',
    function: 'Function',
    type: 'Type',
    call: 'Call',
    declaration: 'Declaration'
};

export const readingCases: readonly ReadingCase[] = [
    { id: 'debug-behavior', name: 'Debug surprising behavior',
        description: 'Start at errors and exits, then check branches and state changes.',
        categories: ['alert', 'logic', 'guards', 'mutation'],
        priorities: { alert: 4, guards: 3, logic: 2, mutation: 1 },
        constructPriorities: { 'error-handling': 5, branch: 4, return: 3, loop: 2, mutation: 2, async: 1 } },
    { id: 'trace-request', name: 'Trace a request',
        description: 'Start at routes or handlers, then follow checks and state changes.',
        categories: ['functions', 'guards', 'mutation', 'alert'],
        priorities: { functions: 3, guards: 2, mutation: 1, alert: 1 },
        constructPriorities: { route: 5, handler: 5, middleware: 4, authorization: 3, validation: 3, 'data-access': 3, async: 2, call: 2 } },
    { id: 'review-side-effects', name: 'Review side effects',
        description: 'Start at writes and risky operations, then inspect nearby calls.',
        categories: ['mutation', 'danger', 'functions'],
        priorities: { danger: 4, mutation: 3, functions: 1 },
        constructPriorities: { mutation: 5, 'data-access': 5, async: 3, call: 2 } },
    { id: 'understand-component', name: 'Understand a component',
        description: 'Start at its API or lifecycle, then follow rendering and state.',
        categories: ['interface', 'functions', 'guards', 'mutation', 'structural'],
        priorities: { structural: 4, interface: 3, functions: 3, guards: 1, mutation: 1 },
        constructPriorities: { component: 5, render: 4, lifecycle: 4, function: 3, declaration: 2, type: 2, branch: 1, mutation: 1 } }
];

export function readingCasesForSchema(schema: LanguageSchema): ReadingCase[] {
    return readingCases.map(readingCase => ({
        ...readingCase,
        categories: readingCase.categories.filter(key => !!schema.mapping[key])
    })).filter(readingCase => readingCase.categories.length > 0);
}
