## 6. UI & Design System

* **Icons:** **Phosphor Icons (`@phosphor-icons/react`)** (`regular` for nav, `duotone` for feature/empty states, `fill` for active badges).
* **Components:** **shadcn/ui** (Radix + Tailwind CSS) copied selectively into `apps/web/components/ui`.
* **Fonts:** `Inter` + `JetBrains Mono` (`tabular-nums` on all prices, IDs, OTP codes, and ledger columns).
* **Landing page (`/`):** Keep uncluttered and fast on slow mobile data—show **6–8 popular OTP apps** + **3–4 starter SMM highlights** with `"View all →"` links to public, server-rendered `/services` and `/smm`.
* **Order History (`/orders`):** Poll our DB; clearly display statuses: `Pending` (with countdown), `Still Dropping` (SMM progress bar), `Fulfilled`, `Partial` (auto-refunded amount shown), `Expired / Cancelled` (reason + refund shown).
* **Overwatch (`/overwatch`):** Dark slate theme, pinned KPI live strip, Solvency & Runway cards, and filterable **Refunds & Failed Orders** table with CSV export.

