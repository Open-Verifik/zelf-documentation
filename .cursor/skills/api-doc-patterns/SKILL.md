---
name: api-doc-patterns
description: Follow Zelf public API page patterns in Docusaurus. Use when creating or editing API reference pages, response tabs, code examples, sidebar entries, or cross-checking docs against backend behavior.
---

# API Doc Patterns

Use this skill when editing docs pages in `zelf-documentation`.

## Priority references

When there is ambiguity, check these files first:

1. `docs/api/tags/search-tag.md`
2. `docs/api/tags/lease-tag.md`
3. `docs/api/licenses/get-licenses.md`
4. `config/zelf-public-api.config.json` (`publicApiOrigin` for Tags/v3.6, `publicApiV4Origin` for `/api/zelf-ids`; loaded by `config/zelf-public-api.cjs`)
5. `docusaurus.config.js`
6. `sidebars.js`
7. The corresponding backend route, controller, module, and tests in `zelf`

## Default API page structure

- Frontmatter with `title`, `description`, `keywords`, and `image`
- Short introduction
- `## Endpoint` — in the code fence, show the full URL so the production base is visible above the fold: Tags/v3.6 use `{{ZELF_PUBLIC_API_ORIGIN}}`, Zelf ID uses `https://v4.zelf.world`.
- `## Description`
- `## Authentication` when needed
- `## Parameters`
- `## Response` with Docusaurus tabs for status variants
- `## Examples` with language tabs

## Examples guidance

- Default to cURL, Node.js, Python, PHP, and Rust for full API references.
- Prefer consistent auth examples that show session creation before protected calls.
- Keep Tags/v3.6 example URLs on `{{ZELF_PUBLIC_API_ORIGIN}}` and Zelf ID example URLs on `https://v4.zelf.world`.
- Do not spread older language drift unless the page intentionally needs a special language example.

## Sidebar guidance

- If you add or move an API page, update `sidebars.js`.
- If the Spanish docs should mirror the change, also update `docs-es/` and `sidebars-es.js`.

## Mobile language navigation

- `src/theme/Navbar/Content/index.js` keeps the English/Spanish selector visible outside the mobile document sidebar. The selected language follows the `/docs/` or `/docs-es/` route.
- Verify language switching, next-page navigation and reload in Chromium and WebKit mobile profiles, and verify the existing desktop dropdown after `npm run build` with `npm run serve`.
- Keep the native select at least 44 px tall with an explicit `height`; mobile WebKit can ignore `min-height` on native selects.

## Review checklist

- Does the page structure match nearby API docs?
- Does the endpoint and auth model match the backend repo?
- Are response tabs and examples clear and complete?
- Did any sidebar entries need updating?
