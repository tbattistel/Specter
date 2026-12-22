# Design

A three-way choice in Settings (Light, Dark or System) sets the theme for the whole app. A small theme store saves the choice to user settings, works out the theme to show, and sets `data-theme` on the root element. Components read colours only from CSS variables, so one set of variables per theme is all that switches.

## Risks

- Components that hard-code colours instead of using the variables will stay light in the dark theme.

## Assumptions

- User settings can store one more string value without a migration.
- Nothing needs a theme before the settings load; until then the app follows the OS theme.

## Switch themes through one store and CSS variables

The settings toggle and the OS theme both feed one store, and the store is the only place that sets the theme on the page.

```mermaid
flowchart LR
  Toggle[Settings toggle] --> Store[Theme store]
  OS[prefers-color-scheme] --> Store
  Store --> Root[data-theme on html]
  Root --> Tokens[CSS variables]
```

## Save the choice and apply it

Picking an option in Settings writes the choice to the theme store. The store saves it to user settings, works out the effective theme (System follows `prefers-color-scheme`, including changes while the app is open) and sets `data-theme` on the root element.

## Add the store, the toggle and the theme variables

Three small pieces carry the change:

- `themeStore`: `choice` (light | dark | system), `effective` (light | dark), `setChoice()`.
- `ThemeToggle`: a three-option radio group on the Settings page.
- `tokens.css`: one set of variables per theme.

## Fall back to the OS theme when settings can't be read

A missing or unreadable setting should never leave the page unstyled. In that case the store uses System and logs a warning.
