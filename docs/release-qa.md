# Release QA checklist

## Automated checks

- [x] Backend unit tests run locally without a database.
- [ ] Backend integration suite runs in GitHub Actions against its disposable PostgreSQL service. Local execution was unavailable because the Windows PostgreSQL service could not start an isolated cluster in this environment.
- [x] Frontend lint.
- [x] Frontend production build.
- [ ] Browser automation. Playwright is not installed and this environment cannot fetch uncached npm packages.
- [ ] k6 staging run. Script is available at `scripts/k6/booking-api.js`; no staging URL or dedicated test account was configured for a safe run.

## Manual browser and responsive checks

Run these before release and record browser, viewport, result, and date in the team submission:

| Flow | Phone 360 px | Tablet 768 px | Desktop 1366 px |
| --- | --- | --- | --- |
| Sign in and registration layout, validation, and navigation | [ ] | [ ] | [ ] |
| Dashboard summary and quick links | [ ] | [ ] | [ ] |
| Room search, filters, details, calendar, and request form | [ ] | [ ] | [ ] |
| Booking list, details, cancellation, and history | [ ] | [ ] | [ ] |
| Notifications and mark-as-read | [ ] | [ ] | [ ] |
| Admin queue, approval/rejection, and room management | [ ] | [ ] | [ ] |
| Help/support content and navigation | [ ] | [ ] | [ ] |

Check at least current Chromium and Firefox, plus Safari on an Apple device if available. Verify there is no horizontal overflow, clipped text, inaccessible controls, or overlap at each viewport. Use only disposable accounts and test bookings.

## Performance targets

The k6 scenario ramps to 50 virtual users. Target p95 is below 2 seconds for room and booking list reads and below 3 seconds for booking request writes, with under 1% failed requests. Run it only on a dedicated staging deployment and database. Write traffic is opt-in; remove generated pending requests after a write test.
