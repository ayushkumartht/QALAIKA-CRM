# 7. Business rules

Exact rules used everywhere in the CRM, so every page shows the same numbers.

## What counts as a sale

An order is a **sale** when its status is **Confirmed, In production, Shipped or Delivered**.
**Pending, Returned and Cancelled** are not sales and are left out of revenue, units, profit and top lists.

## Frozen at order time

When an order is created, these are copied onto it and never change later:

- selling **price** of the design
- **unit cost** of the design (sum of fabric, embroidery, tailoring, packaging, shipping, buffer)
- **commission per piece** of the affiliate

So editing a design price or an affiliate's commission affects **new orders only**.

## Money formulas

| Name | Formula |
|---|---|
| Revenue | quantity × price − discount |
| Commission | quantity × commission per piece |
| Net revenue | revenue − commission |
| Gross profit | quantity × (price − unit cost) − discount − commission |
| Average order value | revenue ÷ number of sales |
| Return rate | returned orders ÷ (delivered + returned) |
| Margin per piece (design) | price − unit cost |
| Stock left (design) | batch size − units sold |

The discount can never be more than price × quantity.

## Affiliate commission

- A **flat ₹ amount per piece** (default ₹200), set on each affiliate.
- **Earned** only when the order is **Delivered**. If it is later set to Returned, it stops counting.
- **Paid** = payouts marked paid. **Due** = earned − paid.
- Orders with an affiliate always have the channel *Affiliate*.

> Note: the Dashboard's *Net revenue* and *Gross profit* subtract commission on **all sales** (Confirmed onwards), as an estimate of what you will owe. The Affiliates and Payouts pages count **delivered** orders only, which is what you actually pay.

## Payouts

*Generate this month* makes one payout per affiliate = commission of that month's **Delivered** orders (by order date). It skips affiliates who already have a payout for that month. Mark it paid with UPI or bank transfer and a reference number.

## Dashboard periods

"Last 30 / 60 / 90 days / year / all time" compares with the **previous period of the same length** (the "+x% vs previous" text). Revenue over time can be grouped by day, week or month.

## Points

For tasks set by the admin. Points are given only after **approval**.

Let **base** = points set on the task, and **window** = time between the task being created and its deadline.

### Early (done before the deadline)

`bonus = round(base × 50% × (time left at submission ÷ window))`, never more than 50% of base.
`points = base + bonus`. If the bonus rounds to 0, the result is **On time**.

### On time
`points = base`.

### Late (done after the deadline)

`days late = round up (hours late ÷ 24)`
`penalty = round up (base × 25% × days late)`, never more than base.
`points = −penalty`.

### Examples

| Task | Deadline set | Done | Result | Points |
|---|---|---|---|---|
| 20 pts | in 4 days | after 1 day | Early | 20 + round(20 × 0.5 × 0.75) = **+28** |
| 20 pts | in 4 days | exactly at deadline | On time | **+20** |
| 20 pts | in 4 days | 2 hours late | Late (1 day) | **−5** |
| 20 pts | in 4 days | 2 days 3 hours late | Late (3 days) | **−15** |
| 20 pts | in 4 days | 4+ days late | Late | **−20** (the most) |

### Other points rules

- Time is measured at the moment the team member clicks **Mark as done**, not when the admin approves. Slow approval never costs the team points.
- The admin can **change the suggested points** (between −1000 and +1000) when approving.
- **Send back** returns the task to *In progress* with a note. The clock for lateness still uses the final submission.
- A leaderboard score is the sum of points of all approved tasks.

## Savings

Each entry is either **Added to savings** or **Withdrawn / used**. Balance = total added − total withdrawn. Categories: Business fund, Emergency, Investment, Personal, Other.

## Targets

You enter target units and revenue per month. *Actual* is calculated from sales (units and revenue). "% of target" = actual units ÷ target units.
