# 1. Overview

## What it is

A private web app for the Qalaika brand (Indian artforms and embroidery on modern streetwear). It replaces notebooks and spreadsheets with one system that shows what is selling, who earns commission, how much is saved, what the team is doing, and how Instagram is growing.

## Pages

| Page | Who sees it | What it does |
|---|---|---|
| **Dashboard** | Admin | 10 headline numbers and 8 graphs: revenue, orders by channel, top designs, top affiliates, cities, order funnel, artforms, targets vs actual |
| **Orders** | Admin | Every order, search, filters, new order form, CSV export |
| **Designs** | Admin | Each dress with photos (drag and drop), story, costs, margin and stock |
| **Affiliates** | Admin | Affiliates, their sales, commission earned, paid and due |
| **Production** | Admin | Batches moving from fabric bought to delivered |
| **Payouts** | Admin | Commission owed and paid to affiliates |
| **Savings** | Admin | Money saved and withdrawn, with graphs |
| **Instagram ↗** | Admin | Opens **Instagram Studio** in a separate window |
| **Tasks** | Admin and team | Give tasks with deadline and points, approve finished work |
| **Leaderboard** | Admin and team | Points ranking of the team |
| **Targets** | Admin | Monthly goals compared with real sales |
| **Settings** | Admin and team | Change your password. Admin also manages team logins |

## Who can see what

| | Admin | Team member |
|---|---|---|
| Orders, designs, affiliates, payouts, savings, targets, production | Yes | **No** (blocked by the server, not only hidden) |
| Tasks | All tasks, can add, edit, approve | Only their own, can start and mark done |
| Leaderboard | Yes | Yes |
| Team logins | Add, reset, remove | No |
| Instagram Studio | Yes | No |

## Ideas the system is built on

1. **One true set of numbers.** Every graph uses the same rules (see [Business rules](07-business-rules.md)), so the dashboard and the pages never disagree.
2. **Prices are frozen on each order.** If you change a design price or an affiliate's commission later, old orders do not change.
3. **Real sales only.** Cancelled and returned orders are not counted as sales.
4. **Approval before points.** Team members never give themselves points. The admin approves.
