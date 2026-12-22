# Fix design

Signing in with a plus address such as `ana+work@example.com` crashes because the email validator builds a regular expression from the typed address. The fix uses the shared `isEmail()` helper instead, and catches any unexpected validator error so the form shows an inline message rather than a blank page.

## Risks

- `isEmail()` may differ from today's check on other unusual addresses; the unchanged-behavior task checks the known cases.

## Assumptions

Nothing worth noting.

## Find where the typed address becomes a regular expression

`validateEmail()` builds a `RegExp` from the raw input to check the domain. A `+` in the local part becomes an invalid quantifier, so the constructor throws and nothing catches it.

```mermaid
flowchart LR
  Form[Login form submit] --> V["validateEmail(input)"]
  V --> R["new RegExp(input)"]
  R -->|"'+' in input"| X[SyntaxError → blank page]
```

## Replace the regular expression with the shared helper

The login form should check addresses the same way the rest of the app does. Call the shared `isEmail()` helper instead of building a regex from the input, and wrap the call so an unexpected validator error shows an inline error rather than a blank page.
