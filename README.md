# Attendance & Payroll

An installable web app (PWA) for a small business: employees check in at the office with location verification, and the owner manages attendance, salary and notices.

**Setup:** see [SETUP.md](SETUP.md).

| File | What it is |
| --- | --- |
| `index.html` | Page layout and styles |
| `app.js` | The app: sign-in, owner screens, employee screens, check-in |
| `config.js` | Your Firebase project settings and the owner email (filled in during setup) |
| `firestore.rules` | Security rules to paste into Firebase |
| `manifest.webmanifest`, `sw.js`, `icon-*.png` | Make the app installable on phones |
