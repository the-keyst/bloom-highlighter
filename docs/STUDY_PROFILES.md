# Study profiles and language recipes

Bloom keeps its four built-in views: Operational, Interfaces, Structural and Dangerous. Use **Language recipes** to start with a focused combination of categories, or create a named profile for a combination you want to reuse.

## Create a study profile

1. Open a supported code file and the Bloom sidebar.
2. Select **Create profile** under **Study profiles**.
3. Enter a name, choose one or more categories, and confirm the selection.

Bloom applies the new profile immediately. Its category combination is saved across workspaces, while the active profile is remembered separately for each workspace. Choose categories that are useful together; categories not defined by the current language do not produce highlights for that language.

The button requires an active supported code file. You can also run **Bloom: Create Study Profile** from the Command Palette.

## Use language recipes

Recipes are available when the active file has Bloom language definitions. Each recipe combines existing categories; Bloom filters out categories that the current language does not define.

| Recipe | Categories | Good for |
| --- | --- | --- |
| **Control flow** | Errors and warnings, Conditions and derived values, Flow and lifecycle | Following branches, guards and exits. |
| **Types and contracts** | Contracts and functions, Built-in types and APIs | Exploring APIs and the types they use. |
| **Side effects** | Writes and state changes, Potentially risky operations | Reviewing mutations and operations that deserve extra attention. |
| **Program structure** | Declarations and modules, Stable values, Private identifiers | Mapping files, declarations and less-visible implementation details. |

Select a recipe to apply it. To customize and keep that combination, select **Create profile**; Bloom preselects the current combination in the category picker.

## Example custom profiles

These are starting ideas, not additional fixed modes. Choose the matching categories in **Create profile** and give the combination a name that describes your task.

| Profile idea | Categories | Use it to |
| --- | --- | --- |
| **Trace a request** | Conditions and derived values, Flow and lifecycle, Writes and state changes, Errors and warnings | Follow how a request branches, changes state and reports failure. |
| **Review an execution boundary** | Contracts and functions, Functions and calls, Potentially risky operations | Inspect the call path around process, file or dynamic-evaluation operations. |
| **Find a stable API surface** | Declarations and modules, Stable values, Contracts and functions, Built-in types and APIs | Locate public structures and the types or contracts they expose. |

## Apply, edit or delete a profile

- Select a profile card to apply it in the current workspace.
- Select its edit icon to change its categories. Editing an active profile updates it immediately in that workspace.
- Select its delete icon and confirm to remove it. Profiles are shared across workspaces, so deleting one removes it everywhere.

Language-specific category preferences still apply. If a category is disabled for a language, a profile containing it does not override that setting.
