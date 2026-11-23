# B17-6: browser findings before changes

Reproduced with Chromium, HTTP mode, localhost:3062 proxying Django on 8062,
create_admin test account and a pyotp-generated authenticator code. All data is
in erp-b17-6/backend/db.sqlite3; the original database was never opened.

- State (a): GET /api/v1/admin/departments/, /admin/roles/ and /admin/employees/
  return 200 with []. The no-slash requests redirect with 308 as configured.
- Department and Role / Post open in body portals, z-index 50, outside the card.
  Their panels are approximately 205 x 14px because Select renders zero items.
  There is no empty message or creation action, and both fields are required.
- Reports to opens normally with None. An admin user without an employee profile
  is not a manager option: the API lists employee profiles, not login accounts.
- State (b): two departments (Engineering, Sales) and their roles return 200 with
  correct id/name/departmentId values. Department opens with both names.
- Role always shows Engineer and Sales Executive, regardless of department.
  Selecting Sales Executive then Engineering leaves Sales Executive selected.
  EmployeeForm maps all roles and has no dependency/reset handler.
- The shared Select has keyboard typeahead but no visible search for long lists.
- Add and Edit use the same EmployeeForm. Catalog role editing also uses the
  same department Select; employee-list department/role filters are independent.

Root causes: missing empty-state recovery in the shared catalog pickers, and
missing role filtering/reset in EmployeeForm. No API loading, portal, overflow,
or z-index defect was observed.

## Delivered behavior

- Shared catalog picker uses the existing glass Select and Dialog components.
  Empty Department shows No departments yet and + Add department; an empty
  department's role list offers + Add role / post. Before choosing a department,
  Role explains Choose a department first. Reports to has None and other employee
  profiles, excluding the profile being edited.
- Quick-create validates the trimmed 1-80 character name using departmentSchema,
  calls the existing POST endpoint (roles include departmentId), displays server
  errors inline, updates the people cache and selects the saved ID. Existing API
  uniqueness and company authorization rules remain in force. Portal form submits
  stop propagation so they cannot submit the employee or outer catalog form.
- Role options follow Department; changing Department clears an incompatible
  selected role. Selecting a valid item refreshes validation feedback.
- Shared Select exposes search above six options, retains keyboard typeahead,
  supports ArrowDown/Enter from search, keeps the current item mounted to avoid
  stealing search focus, and hands focus to the quick-create dialog.
- Add/Edit share EmployeeForm. The role catalog reuses the department quick-create
  picker. Employee-list filters also constrain roles by the selected department
  and reset an incompatible role filter to All roles.
- No backend/API/schema changes, new dependencies or migrations.

## Verification (2026-11-19, Asia/Dhaka)

- npm test: **55 files / 532 tests passed**, including five new component tests.
  After correcting a Testing Library query option's TypeScript type, the five
  affected tests passed again.
- npm run typecheck: passed. npm run lint: passed.
- npm run build: passed, 51 static pages and 49 RSC segment aliases exported.
- npm run format:check: fails on 346 existing, untouched files. Prettier --check
  on all six changed source/test files passes. No unrelated formatting changes.
- Backend tests not run: backend code is unchanged.
- Chromium on 8062/3062, real isolated SQLite database and HTTP adapter:
  - Empty catalogs: created Operations and Coordinator from the employee form;
    both POSTs returned 201 and auto-selected. Created IA-1001, employee POST 201,
    then verified the list row displays Operations / Coordinator.
  - Populated catalogs: Engineering and Operations each have roles. At 390px,
    switched departments, confirmed role reset/filtering, searched ten Engineering
    roles, selected Engineer 9 and an existing Reports to employee, then created
    IA-1002 (201). The response and Employees row had the chosen department/role;
    reportsTo was IA-1001.
  - Login slip rendered with the chosen username and temporary password before
    both creates; the current form intentionally navigates to Employees on save.
  - Edited IA-1002, switched departments/roles and saved; reopened and checked
    persistence. Final saved values: Engineering / Engineer 9, reportsTo IA-1001.
  - Mobile quick-created Support / Support Officer, checked dialog autofocus and
    valid field feedback; keyboard-selected a searched role. No horizontal overflow.
  - Role catalog: created People inside the Add role dialog's department picker,
    then saved People Partner without submitting or losing the outer form draft.
  - Inspected 1440px and 390px screenshots. Screenshots contain synthetic data only:
    [desktop Job card](assets/b17-6/job-1440.png),
    [mobile Job card](assets/b17-6/job-390.png).
- Only task-owned servers were stopped. Original database was never used; no
  seed_demo or flush ran. Local configuration, test credentials, temporary scripts
  and the database are excluded from the commit. CHANGELOG.md and
  project-documentation.md are untouched per the owner's task instructions.
