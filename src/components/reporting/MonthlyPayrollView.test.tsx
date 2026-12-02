import { describe, expect, it, vi } from "vitest";
import React from "react";
import { http, HttpResponse } from "msw";
import { API, server } from "@/test/server";
import { renderWithProviders, screen, waitFor, within } from "@/test/render";
import MonthlyPayrollView from "./MonthlyPayrollView";
import {
  AMINE,
  SARA,
  failGet,
  mockReportingApi,
  plan,
  rangesRequested,
  rawAdvance,
  rawBonus,
  rawEmployee,
  rawRow,
  serverPayroll,
  tableBody,
  clearFeedbackAfterEachTest,
  fixTodayInEachTest,
  type ReportingData,
} from "./__testutils__/reportingApi";

fixTodayInEachTest(); // 2026-03-11 → March
clearFeedbackAfterEachTest();

// Amine 200 DA/h, Sara 100 DA/h
const MARCH: ReportingData = {
  employees: [rawEmployee(AMINE), rawEmployee(SARA)],
  planning: [plan(101, "2026-03-02"), plan(102, "2026-03-09"), plan(101, "2026-02-10")],
  worktime: [
    rawRow({ emp_id: 101, work_date: "2026-03-02", work_hours: "08:00:00", penalty: 150 }),
    rawRow({ emp_id: 101, work_date: "2026-03-09", work_hours: "08:00:00", consommation: 300 }),
    rawRow({ emp_id: 101, work_date: "2026-03-10", work_hours: "07:30:00" }),
    rawRow({ emp_id: 102, work_date: "2026-03-09", work_hours: "06:00", consommation: 100 }),
    rawRow({ emp_id: 102, work_date: "2026-03-12", work_hours: "04:30" }),
    rawRow({ emp_id: 101, work_date: "2026-02-10", work_hours: "04:00" }),
  ],
  advances: [
    rawAdvance({ emp_id: 101, amount: 1000, date: "2026-03-10" }),
    rawAdvance({ emp_id: 101, amount: 500, date: "2026-03-03" }),
    rawAdvance({ emp_id: 102, amount: 200, date: "2026-03-16" }),
  ],
  bonuses: [rawBonus({ emp_id: 101, amount: 250, date: "2026-03-05" })],
};

async function renderView(data: ReportingData = MARCH, url = "/reporting/monthly-payroll") {
  const requests = mockReportingApi(data);
  const view = renderWithProviders(<MonthlyPayrollView />, { url });
  await screen.findByText("Amine Kaci");
  return { ...view, requests };
}

const pill = (label: string) =>
  screen.getAllByText(label).find((el) => el.tagName === "DIV")!.nextElementSibling!.textContent;

describe("MonthlyPayrollView", () => {
  it("shows each employee's pay for the month, with column totals", async () => {
    await renderView();
    expect(screen.getByRole("columnheader", { name: "Gross Salary March 2026" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Net Salary March 2026" })).toBeInTheDocument();
    expect(tableBody()).toEqual([
      // 23.5 h × 200 = 4700; net = 4700 − 150 − 300 − 1500 + 250 = 3000
      ["Amine Kaci", "41600.00 DA", "200.00 DA/h", "23h30", "1500.00 DA", "300.00 DA", "150.00 DA", "250.00 DA", "4700.00 DA", "3000.00 DA✎", "Not given", "Details"],
      // 10.5 h × 100 = 1050; net = 1050 − 100 − 200 = 750
      ["Sara Bel", "20800.00 DA", "100.00 DA/h", "10h30", "200.00 DA", "100.00 DA", "0.00 DA", "0.00 DA", "1050.00 DA", "750.00 DA✎", "Not given", "Details"],
      ["Total", "62400.00 DA", "—", "34h00", "1700.00 DA", "400.00 DA", "150.00 DA", "250.00 DA", "5750.00 DA", "3750.00 DA", "0 / 2", ""],
    ]);
  });

  it("shows the headline totals", async () => {
    await renderView();
    expect(pill("Total Gross")).toBe("5750.00 DA");
    expect(pill("Total Advances")).toBe("1700.00 DA");
    expect(pill("Total Net Payout")).toBe("3750.00 DA");
  });

  it("links each employee to their payroll details for the month", async () => {
    await renderView();
    expect(within(screen.getByRole("row", { name: /Sara Bel/ })).getByRole("link", { name: "Details" })).toHaveAttribute(
      "href",
      "/reporting/employee/102?tab=payroll&start=2026-03-01&end=2026-03-31&from=monthly-payroll"
    );
  });

  it("filters by name, and the totals follow", async () => {
    const { user } = await renderView();
    await user.type(screen.getByPlaceholderText("Search employee…"), "amine");
    expect(screen.queryByText("Sara Bel")).not.toBeInTheDocument();
    expect(pill("Total Net Payout")).toBe("3000.00 DA");
    expect(tableBody().at(-1)![9]).toBe("3000.00 DA");
  });

  it("loads the month picked", async () => {
    const { user, requests } = await renderView();
    await user.selectOptions(screen.getAllByRole("combobox")[0], "1");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(await screen.findByRole("columnheader", { name: "Gross Salary February 2026" })).toBeInTheDocument();
    expect(rangesRequested(requests, "/payroll/period").at(-1)).toBe("2026-02-01..2026-02-28");
    expect(tableBody()[0]).toContain("800.00 DA");
  });

  it("reopens the month given in the address", async () => {
    const requests = mockReportingApi(MARCH);
    renderWithProviders(<MonthlyPayrollView />, { url: "/reporting/monthly-payroll?start=2026-02-01&end=2026-02-28" });
    expect(await screen.findByRole("columnheader", { name: "Net Salary February 2026" })).toBeInTheDocument();
    // The header shows the month straight away; the data request follows
    await waitFor(() => expect(rangesRequested(requests, "/payroll/period")).toEqual(["2026-02-01..2026-02-28"]));
  });

  it("says when nobody is found", async () => {
    mockReportingApi({ ...MARCH, planning: [], worktime: [] });
    renderWithProviders(<MonthlyPayrollView />, { url: "/reporting/monthly-payroll" });
    expect(await screen.findByText("No employees found")).toBeInTheDocument();
    expect(pill("Total Net Payout")).toBe("0.00 DA");
  });

  it("shows the error and loads again on 'Try again'", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockReportingApi(MARCH);
    failGet("/payroll/period", 500);
    const { user } = renderWithProviders(<MonthlyPayrollView />, { url: "/reporting/monthly-payroll" });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't load the monthly payroll");
    mockReportingApi(MARCH);
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Amine Kaci")).toBeInTheDocument();
  });

  it("says nothing about closing for an open month with nothing to close", async () => {
    await renderView();
    expect(screen.queryByText(/is closed|is open/)).toBeNull();
  });

  it("shows that the month is closed", async () => {
    mockReportingApi({
      ...MARCH,
      closings: { "2026-03": { closed: true, closedAt: "2026-04-05T08:00:00.000Z", closedBy: "Nadia Admin" } },
    });
    renderWithProviders(<MonthlyPayrollView />, { url: "/reporting/monthly-payroll" });
    expect(await screen.findByText("March 2026 is closed")).toBeInTheDocument();
    expect(screen.getByText(/Closed on 5 April 2026 by Nadia Admin\./)).toBeInTheDocument();
  });

  it("loads the payroll again after the month is closed", async () => {
    const requests = mockReportingApi({ ...MARCH, closings: { "2026-03": { canClose: true } } });
    server.use(
      http.post(`${API}/payroll/closings/:month/close`, ({ params }) =>
        HttpResponse.json({
          month: params.month,
          closed: true,
          auto: false,
          closedAt: "2026-04-05T08:00:00.000Z",
          closedBy: "Nadia Admin",
          reopenedAt: null,
          reopenedBy: null,
          closesAt: null,
          canClose: false,
        })
      )
    );
    const { user } = renderWithProviders(<MonthlyPayrollView />, { url: "/reporting/monthly-payroll" });
    await user.click(await screen.findByRole("button", { name: "Close month" }));
    await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Close month" }));
    expect(await screen.findByText("March 2026 is closed")).toBeInTheDocument();
    await waitFor(() =>
      expect(rangesRequested(requests, "/payroll/period")).toEqual(["2026-03-01..2026-03-31", "2026-03-01..2026-03-31"])
    );
  });

  // The server calculates the pay: the page asks for it and for no records to add up itself
  it("shows the server's numbers without loading the records behind them", async () => {
    const { requests } = await renderView();
    expect(pill("Total Net Payout")).toBe("3750.00 DA");
    expect([...new Set(requests.map((u) => u.pathname))]).toEqual(["/payroll/period"]);
    expect(requests.some((u) => ["/worktime", "/advances", "/bonuses", "/planning", "/employees"].includes(u.pathname))).toBe(false);
  });

  // BUG-509: the totals row adds rounded hours as floats and shows the binary noise
  it("shows the total hours rounded", async () => {
    await renderView({
      ...MARCH,
      worktime: [
        rawRow({ emp_id: 101, work_date: "2026-03-09", work_hours: "00:06:00" }),
        rawRow({ emp_id: 102, work_date: "2026-03-09", work_hours: "00:12:00" }),
      ],
    });
    expect(tableBody().at(-1)![3]).toBe("0h18");
  });
});

// The manager sets the exact net to pay; the calculated net and every change stay visible
describe("MonthlyPayrollView – net to pay", () => {
  type Saved = { id: string; empId: string; amount: number | null; calculatedNet: number; reason: string; by: string; at: string };

  /** The real server's answers, with the managers' amounts stored and applied. */
  function mockAdjustments(closed = false) {
    const saved: Saved[] = [];
    const posts: Record<string, unknown>[] = [];
    mockReportingApi(MARCH);
    server.use(
      http.get(`${API}/payroll/period`, ({ request }) => {
        const q = new URL(request.url).searchParams;
        const period = serverPayroll(MARCH, q.get("start") ?? "", q.get("end") ?? "", q.get("empId"));
        const rows = period.rows.map((r: { empId: number | string; net: number }) => {
          const latest = saved.filter((a) => a.empId === String(r.empId)).at(-1);
          const adjustment = latest && latest.amount !== null ? latest : null;
          return { ...r, netToPay: adjustment ? adjustment.amount : r.net, adjustment };
        });
        return HttpResponse.json({ ...period, rows, closed });
      }),
      http.get(`${API}/payroll/adjustments`, ({ request }) => {
        const empId = new URL(request.url).searchParams.get("empId");
        return HttpResponse.json(saved.filter((a) => a.empId === empId).slice().reverse());
      }),
      http.post(`${API}/payroll/adjustments`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        posts.push(body);
        const a: Saved = {
          id: String(saved.length + 1),
          empId: String(body.empId),
          amount: body.amount as number | null,
          calculatedNet: String(body.empId) === "101" ? 3000 : 750,
          reason: String(body.reason ?? ""),
          by: "Nadia Admin",
          at: "2026-03-31T09:00:00.000Z",
        };
        saved.push(a);
        return HttpResponse.json({ adjustment: a, history: saved.slice().reverse() }, { status: 201 });
      })
    );
    return { saved, posts };
  }

  const openFor = async (user: { click: (el: Element) => Promise<void> }, name: string) => {
    await user.click(await screen.findByRole("button", { name: `Change the net to pay of ${name}` }));
    return screen.findByRole("heading", { name: "Net to pay" });
  };

  it("pays the amount the manager sets, and keeps the calculated net beside it", async () => {
    const { posts } = mockAdjustments();
    const { user } = renderWithProviders(<MonthlyPayrollView />, { url: "/reporting/monthly-payroll" });
    await openFor(user, "Amine Kaci");
    expect(screen.getByText("No changes yet: the calculated net is paid.")).toBeInTheDocument();
    const amount = screen.getByLabelText(/Amount to pay/);
    expect(amount).toHaveValue(3000);
    await user.clear(amount);
    await user.type(amount, "2950");
    await user.type(screen.getByLabelText("Reason"), "Rounded down");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(tableBody()[0][9]).toBe("2950.00 DA3000.00 DAEdited✎"));
    expect(posts).toEqual([{ start: "2026-03-01", end: "2026-03-31", empId: 101, amount: 2950, reason: "Rounded down" }]);
    expect(pill("Total Net Payout")).toBe("3700.00 DA");
    expect(tableBody().at(-1)![9]).toBe("3700.00 DA");
  });

  it("asks for a reason before saving", async () => {
    const { posts } = mockAdjustments();
    const { user } = renderWithProviders(<MonthlyPayrollView />, { url: "/reporting/monthly-payroll" });
    await openFor(user, "Sara Bel");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Add a reason for this change.")).toBeInTheDocument();
    expect(posts).toEqual([]);
  });

  it("lists every change and can go back to the calculated net", async () => {
    const { posts } = mockAdjustments();
    const { user } = renderWithProviders(<MonthlyPayrollView />, { url: "/reporting/monthly-payroll" });
    await openFor(user, "Amine Kaci");
    await user.clear(screen.getByLabelText(/Amount to pay/));
    await user.type(screen.getByLabelText(/Amount to pay/), "2950");
    await user.type(screen.getByLabelText("Reason"), "Rounded down");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Net to pay" })).toBeNull());

    await openFor(user, "Amine Kaci");
    expect(await screen.findByText("3000.00 DA → 2950.00 DA")).toBeInTheDocument();
    expect(screen.getByText("Rounded down")).toBeInTheDocument();
    expect(screen.getByText(/Nadia Admin/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Pay the calculated net" }));

    await waitFor(() => expect(tableBody()[0][9]).toBe("3000.00 DA✎"));
    expect(posts.at(-1)).toMatchObject({ empId: 101, amount: null });
  });

  it("can't be changed in a closed month", async () => {
    mockAdjustments(true);
    renderWithProviders(<MonthlyPayrollView />, { url: "/reporting/monthly-payroll" });
    await screen.findByText("Amine Kaci");
    expect(screen.queryByRole("button", { name: /Change the net to pay/ })).toBeNull();
  });
});

// Whether each salary was given, and on which day (today unless changed)
describe("MonthlyPayrollView – salary given", () => {
  type Mark = { id: string; empId: string; paidOn: string | null; amount: number; by: string; at: string };

  function mockPayments(closed = false) {
    const marks: Mark[] = [];
    const posts: Record<string, unknown>[] = [];
    mockReportingApi(MARCH);
    server.use(
      http.get(`${API}/payroll/period`, ({ request }) => {
        const q = new URL(request.url).searchParams;
        const period = serverPayroll(MARCH, q.get("start") ?? "", q.get("end") ?? "", q.get("empId"));
        const rows = period.rows.map((r: { empId: number | string; net: number }) => {
          const latest = marks.filter((m) => m.empId === String(r.empId)).at(-1);
          return { ...r, netToPay: r.net, payment: latest && latest.paidOn ? latest : null };
        });
        return HttpResponse.json({ ...period, rows, closed });
      }),
      http.get(`${API}/payroll/payments`, ({ request }) => {
        const empId = new URL(request.url).searchParams.get("empId");
        return HttpResponse.json(marks.filter((m) => m.empId === empId).slice().reverse());
      }),
      http.post(`${API}/payroll/payments`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        posts.push(body);
        const m: Mark = {
          id: String(marks.length + 1),
          empId: String(body.empId),
          paidOn: (body.paidOn as string | null) ?? null,
          amount: String(body.empId) === "101" ? 3000 : 750,
          by: "Nadia Admin",
          at: "2026-03-31T09:00:00.000Z",
        };
        marks.push(m);
        return HttpResponse.json({ payment: m, history: marks.slice().reverse() }, { status: 201 });
      })
    );
    return { posts };
  }

  it("marks a salary as given today unless another day is picked", async () => {
    const { posts } = mockPayments();
    const { user } = renderWithProviders(<MonthlyPayrollView />, { url: "/reporting/monthly-payroll" });
    await user.click(await screen.findByRole("button", { name: "Mark the salary of Amine Kaci as given" }));
    expect(await screen.findByRole("heading", { name: "Salary given" })).toBeInTheDocument();
    expect(screen.getByText("Not given yet.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Mark as given" }));

    await waitFor(() => expect(tableBody()[0][10]).toBe("Given on 11/03/2026"));
    expect(posts).toEqual([{ start: "2026-03-01", end: "2026-03-31", empId: 101, paidOn: "2026-03-11" }]);
    expect(pill("Salaries given")).toBe("1 / 2");
    expect(tableBody().at(-1)![10]).toBe("1 / 2");
  });

  it("lists every mark and can take it back", async () => {
    const { posts } = mockPayments();
    const { user } = renderWithProviders(<MonthlyPayrollView />, { url: "/reporting/monthly-payroll" });
    await user.click(await screen.findByRole("button", { name: "Mark the salary of Sara Bel as given" }));
    await user.click(await screen.findByRole("button", { name: "Mark as given" }));
    await user.click(await screen.findByRole("button", { name: "Given on 11/03/2026" }));
    expect(await screen.findByText("Given on 11/03/2026 (750.00 DA)")).toBeInTheDocument();
    expect(screen.getByText(/Nadia Admin/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Not given" }));

    await waitFor(() => expect(tableBody()[1][10]).toBe("Not given"));
    expect(posts.at(-1)).toMatchObject({ empId: 102, paidOn: null });
  });

  it("can still be marked in a closed month", async () => {
    mockPayments(true);
    renderWithProviders(<MonthlyPayrollView />, { url: "/reporting/monthly-payroll" });
    expect(await screen.findByRole("button", { name: "Mark the salary of Amine Kaci as given" })).toBeInTheDocument();
  });
});
