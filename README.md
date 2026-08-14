# Cash Cleaner Companion PWA

Mobile-first offline companion app for tracking currency inventory and staged orders.

## v1.0 features

- USD, EUR, JPY, GBP inventory
- Inventory entered by 100-bill stacks
- Stack-first proportional order solver
- Single-denomination quest orders
- `50k`, `2.5k`, `1m` amount shorthand
- Customers
- Session-only staged orders
- Compact staged stack codes such as `3|0|6|5`
- Commit/release/clear batch
- Past orders that do not alter inventory
- Scrollable/searchable order history
- Lifetime ordered totals
- JSON backup export/import
- Local persistent storage
- Offline PWA service worker
- iPhone Home Screen support

## Data privacy

The repository contains only the application code. Inventory, customers, order history, and lifetime totals are stored in the browser/PWA's local storage on the device. Exported JSON backups contain tracker data and should not be committed to this public repository.

## GitHub Pages

After these files are uploaded to the repository:

1. Open repository **Settings**
2. Open **Pages**
3. Under **Build and deployment**, choose **Deploy from a branch**
4. Select branch **main**
5. Select folder **/(root)**
6. Save

Then open the published `github.io` URL in Safari. On iPhone use **Share → Add to Home Screen**.

## Important

Keep your Pyto v5.2 tracker until this PWA has been tested with fake data. Export a JSON backup periodically.
