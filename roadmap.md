# Account-isolated Owner and Viewer access
- [x] Create per-account registration with unique SG-XXXXX IDs and separate Owner/Viewer credentials.
- [x] Require Viewer email ownership confirmation without weakening Owner password sign-in.
- [x] Scope guard data and enforce account-level isolation in database policies and server functions.
- [x] Replace shared-passkey access with account ID and Viewer password sign-in.
- [x] Fix and manage only the four security findings selected by the user.

# Signup, public demo, and ESP connection
- [ ] Diagnose and fix Owner signup failures; show actionable account-creation errors.
- [ ] Add a public, client-only, read-only demo with locked-control prompts.
- [ ] Add an Owner-only ESP connection flow and no-device states for live accounts.
- [ ] Verify routes, data isolation, signup behavior, and preview health; do not run a security scan or full test report.
