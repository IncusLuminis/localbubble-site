# Consent V1 vendor snapshot

Source repository: `IncusLuminis/web`  
Source branch: `integration/consent-v1`  
Source commit: `576b13c510f992c174bb5f3820e64294c8013bdf`

| File | SHA-256 |
|---|---|
| `consent/vendor/consent-core.js` | `7a9ceb6fb0f9146ab451002b6129d0a68bc95eb6113a44ecb6756d37df19d272` |
| `consent/vendor/preferences-store.js` | `582467c6c5198af42d2d69541f55a5615998f918fcecaf0a1cf396b1debf7e4e` |
| `consent/vendor/consent-ui.js` | `c1ddb3634d70abfb216fb8753959c6f8ad0f01b8504d64f1f344dc856d28bfae` |
| `consent/vendor/consent-ui.css` | `7775f5e866ab8acd0fd502473f25c5747f3715b5eb288a9970da76d4ce80a621` |
| `consent/vendor/localbubble.json` | `7119bd60dc35671598b69b65022d7ef6f1f235577014db9a9407310bdf03f8ec` |

The site does not fetch the private coordination repository at runtime. Vendor files are copied unchanged. Local Bubble keeps its existing consent banner and does not mount the generic Consent V1 banner.

## Request classification

- First-party HTML/CSS/JS, scientific catalog data, and Cloudflare Pages delivery are necessary to render the explorer.
- Optional persistence is limited to viewer settings: star render style, radius, object size, structure opacity, Bloom, and REALWORLD tuning.
- Analytics, ads, media, and observer-location memory are unavailable in the Local Bubble manifest.
- Cloudflare Web Analytics / RUM remains a separate hosting concern (`IncusLuminis/web#7`) and is not changed here.

## Release blockers

- A draft Local Bubble privacy notice is available at `privacy.html` and linked from Settings. Owner review of the final wording is still required before publication. The draft is not a legally approved notice. Cloudflare Web Analytics / RUM remains unresolved in `IncusLuminis/web#7`.
- A push or merge to `master` would deploy `localbubble.space` through GitHub Actions. This branch must not be merged to `master` without separate owner approval.

## Rollback

Restore `c1f10dd391e403d49ae7c32b1d814254f47152e3`, or roll Cloudflare Pages `localbubble` back to production deployment `c7218f11-5bc0-496c-9358-2f117ebe3b35`.
