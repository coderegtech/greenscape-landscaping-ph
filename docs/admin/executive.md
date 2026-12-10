# Executive: approvals, projects, calendar, workload, payroll, finance, performance, reports

The Executive group of the admin console. Related: [HR and attendance](hr.md) (employees, schedules, leave),
[commerce](commerce.md) (orders, quotations). Each page redirects away without its permission, and the API checks it
again on every request. Roles are listed per section; `super_admin` and `admin` have all of them. No screenshots yet.

---

## Approvals

**URL** `/approvals` · **Permission** `approvals.read` (`hr_manager`, `ecommerce_manager`) · **Source**
`apps/admin/app/(console)/approvals/`, `components/decision-buttons.tsx`; API `/v1/approvals`

One list of everything waiting for your decision, oldest first. Each kind appears only if you may decide it:

| Kind | Needs | Link opens |
|---|---|---|
| Leave request | `leave.approve` | [Leave](hr.md#leave) |
| Attendance correction | `attendance.approve` | Corrections queue |
| Quotation awaiting sign-off | `quotations.approve` (refused for one you sent) | The quotation |
| Submitted payroll run | `payroll.approve` (refused for one you submitted) | The [payroll](#payroll) run |

**Approve** or **Decline**; declining asks for a short note (an employee sees the one on their leave or correction).
The decision goes through the source's own audited route. The sidebar shows a badge. At most 200 items per kind.

---

## Client projects

**URLs** `/projects`, `/projects/new`, `/projects/[id]` · **Permission** `projects.read` (`hr_manager`,
`ecommerce_manager`); create and edit `projects.manage` (`ecommerce_manager`) · **Source**
`apps/admin/app/(console)/projects/`, `components/project-form.tsx`; API `/v1/projects`

Landscaping jobs. Not the website portfolio, which is [CMS](cms.md) content.

| Feature | Behaviour |
|---|---|
| List | Status tabs (Planned, Active, On hold, Done), search by name, client, number or site; actual cost against budget, marked when over |
| Record | Number `PRJ-<year>-<n>`, client, site, dates, status, crew, budget, actual cost, notes; audited |
| Crew | Picked from active and probation employees (names only, so no access to employee records is needed) |
| From a quotation | An accepted (won) quotation can become one project |

---

## Calendar

**URL** `/calendar` · **Permission** `calendar.read` (`hr_manager`, `ecommerce_manager`) · **Source**
`apps/admin/app/(console)/calendar/`; API `/v1/calendar`

Read-only month or week view (weeks run Sunday to Saturday); change things in their own pages. Each source needs its
own permission:

| Shown | Needs |
|---|---|
| Projects with a start date | `projects.read` |
| Approved leave | `leave.read` |
| Deliveries, on the day they went out or arrived (no scheduled delivery date exists) | `orders.read` |
| Who is on shift, from work schedules | `employees.read` |

---

## Workload

**URL** `/workload` · **Permission** `employees.read` (`hr_manager`) · **Source**
`apps/admin/app/(console)/workload/`; API `/v1/workload`

One week (Monday to Sunday) per active or probation employee: scheduled hours minus approved leave, and the planned or
active projects they are crew on (shown with `projects.read`).

| Flag | Meaning |
|---|---|
| Over capacity | More than 48 hours, or more than 2 projects |
| On a project, no hours | Crew on a project but no scheduled time that week |
| No project | Scheduled but on no project |

---

## Payroll

**URLs** `/payroll`, `/payroll/[id]`, `/payroll/rates`, `/payroll/deductions` · **Permission** `payroll.read`;
`payroll.manage` to change (`hr_manager`); `payroll.approve` to decide (administrators only) · **Source**
`apps/admin/app/(console)/payroll/`, `components/payroll-controls.tsx`, `payroll-editors.tsx`; API `/v1/payroll`

Semi-monthly: the 1st to the 15th, or the 16th to the end of the month. Pay is sensitive personal data (RA 10173) and
every change is audited.

| Step | What happens |
|---|---|
| Draft | **Start payroll** with any day in the period. A payslip for everyone with a daily rate who worked or took paid leave; employees without a rate are listed and left out. **Recalculate** as often as needed |
| Waiting for approval | **Submit**; someone other than the submitter approves it, or declines it back to draft with a note |
| Approved | Payslip PDFs become available |
| Locked | Final |

- **Daily rates**: a rate starts on its date; a run uses the rate in effect on the last day of the period. The daily rate
  buys 8 hours.
- **Deductions**: SSS, PhilHealth, Pag-IBIG and withholding tax, edited as dated rules when the official tables change.
  Contributions are monthly amounts, half taken each period.
- **Not included**: overtime and holiday premiums.

---

## Finance

**URLs** `/finance`, `/finance/entries`, `/finance/entries/new`, `/finance/entries/[id]` · **Permission** `finance.read`,
`finance.manage` (administrators only) · **Source** `apps/admin/app/(console)/finance/`,
`components/finance-entry-form.tsx`, `cash-flow-chart.tsx`; API `/v1/finance`

- **Profit and loss** by year: income, expenses, net profit and running balance per month, a cash-flow chart and totals
  by category.
- **Counted automatically**: paid order sales net of refunds, and gross pay of approved or locked payroll (by the month
  the period ends). A notice appears when sales include test payments.
- **Entries**: manual income and expenses with a category and an optional receipt (photo or PDF, 10 MB, private storage;
  the link lasts 5 minutes). Add, edit and delete are audited.

---

## Performance

**URLs** `/performance`, `/performance/[id]` · **Permission** `performance.read`, `performance.review` to write
(`hr_manager`) · **Source** `apps/admin/app/(console)/performance/`, `components/review-form.tsx`; API
`/v1/performance`

Per quarter and employee: attendance and on-time rates, hours, overtime recorded, late, leave, missed punches and
projects, all from existing records. One manager review per quarter (rating 1 to 5 with notes), with the history of
earlier ones. You cannot review yourself or a quarter that has not started.

---

## Reports

**URL** `/reports` · **Permission** `reports.read` (`hr_manager`, `ecommerce_manager`) · **Source**
`apps/admin/app/(console)/reports/page.tsx`, `apps/admin/lib/reports.ts`

A hub of links to every report you can open, grouped as Money, People and Operations; each report still needs its own
permission, and downloads are on the report's own page. The two with their own URL under `/reports` are the
[sales report](commerce.md#sales-report) and the [attendance report](hr.md#attendance-report).
