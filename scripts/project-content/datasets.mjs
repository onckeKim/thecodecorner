// Deterministic synthetic datasets for the Phase 7 practical projects. All names, branches,
// customers and companies are fictional. Each generator also returns the facts a reviewer
// needs (intentional data-quality issues, clean totals) for the admin-only review guide.

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pickW = (r, items) => {
  const total = items.reduce((s, x) => s + x.w, 0);
  let x = r() * total;
  for (const it of items) if ((x -= it.w) < 0) return it;
  return items[items.length - 1];
};
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const pad = (n, w) => String(n).padStart(w, "0");
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
const round2 = (x) => Math.round(x * 100) / 100;
const fmtR = (x) => `R ${Math.round(x).toLocaleString("en-ZA").replace(/,/g, " ")}`;

// ===============================================================================================
// Mzansi Retail (Excel)
// ===============================================================================================
const MZ_BRANCHES = [
  { id: "BR01", name: "Mzansi Sandton", province: "Gauteng", w: 16, variants: ["Sandton", "MZANSI SANDTON"] },
  { id: "BR02", name: "Mzansi Soweto", province: "Gauteng", w: 13, variants: ["Mzansi Soweto Branch"] },
  { id: "BR03", name: "Mzansi Pretoria East", province: "Gauteng", w: 12, variants: ["Pretoria East"] },
  { id: "BR04", name: "Mzansi Durban Central", province: "KwaZulu-Natal", w: 12, variants: ["Durban Central", "Mzansi Durban Ctrl"] },
  { id: "BR05", name: "Mzansi Pietermaritzburg", province: "KwaZulu-Natal", w: 7, variants: ["Mzansi PMB"] },
  { id: "BR06", name: "Mzansi Cape Town CBD", province: "Western Cape", w: 14, variants: ["Cape Town CBD", "Mzansi Cape Town"] },
  { id: "BR07", name: "Mzansi Stellenbosch", province: "Western Cape", w: 7, variants: [] },
  { id: "BR08", name: "Mzansi Gqeberha", province: "Eastern Cape", w: 8, variants: ["Gqeberha"] },
  { id: "BR09", name: "Mzansi Polokwane", province: "Limpopo", w: 6, variants: [] },
  { id: "BR10", name: "Mzansi Bloemfontein", province: "Free State", w: 5, variants: ["Mzansi Bloem"] },
];
const MZ_PRODUCTS = [
  // Groceries
  ["P001", "Maize Meal 10kg", "Groceries", 109.99, 14], ["P002", "Rooibos Tea 80s", "Groceries", 54.99, 12], ["P003", "Sunflower Oil 2L", "Groceries", 79.99, 12],
  ["P004", "Rice 5kg", "Groceries", 94.99, 10], ["P005", "Instant Coffee 200g", "Groceries", 119.99, 9], ["P006", "Peanut Butter 800g", "Groceries", 64.99, 8],
  // Electronics
  ["P010", "Bluetooth Speaker", "Electronics", 899.0, 5], ["P011", "Smartphone A12", "Electronics", 3499.0, 3], ["P012", "Wireless Earbuds", "Electronics", 1199.0, 5],
  ["P013", "32-inch LED TV", "Electronics", 3999.0, 2], ["P014", "Power Bank 20000mAh", "Electronics", 499.0, 6], ["P015", "LED Desk Lamp", "Electronics", 349.0, 4],
  // Home & Kitchen
  ["P020", "Electric Kettle", "Home & Kitchen", 399.0, 6], ["P021", "Non-stick Pot Set", "Home & Kitchen", 1299.0, 3], ["P022", "Microwave 20L", "Home & Kitchen", 1699.0, 3],
  ["P023", "Bath Towel Set", "Home & Kitchen", 449.0, 5], ["P024", "Storage Containers (6)", "Home & Kitchen", 199.0, 6],
  // Clothing
  ["P030", "Men's Golf Shirt", "Clothing", 299.0, 6], ["P031", "Women's Denim Jeans", "Clothing", 549.0, 5], ["P032", "Kids' School Shoes", "Clothing", 399.0, 5],
  ["P033", "Winter Jacket", "Clothing", 899.0, 3], ["P034", "Sports Socks (3 pack)", "Clothing", 129.0, 6],
  // Health & Beauty
  ["P040", "Body Lotion 400ml", "Health & Beauty", 89.99, 8], ["P041", "Toothpaste Twin Pack", "Health & Beauty", 49.99, 8], ["P042", "Hair Food 125ml", "Health & Beauty", 39.99, 7],
  ["P043", "Sunscreen SPF50", "Health & Beauty", 189.0, 5], ["P044", "Electric Shaver", "Health & Beauty", 799.0, 3],
  // Stationery
  ["P050", "A4 Exam Pad", "Stationery", 34.99, 6], ["P051", "Ballpoint Pens (10)", "Stationery", 44.99, 6], ["P052", "Scientific Calculator", "Stationery", 349.0, 4],
  ["P053", "Back-to-School Bundle", "Stationery", 249.0, 3],
].map(([id, name, category, price, w]) => ({ id, name, category, price, w }));
const MZ_CATEGORY_VARIANTS = { Electronics: ["electronics", "ELECTRONICS"], "Home & Kitchen": ["Home & kitchen", "home & kitchen"], Clothing: ["clothing"], "Health & Beauty": ["Health & beauty", "HEALTH & BEAUTY"], Groceries: ["groceries"], Stationery: ["stationery"] };
const MZ_SEGMENTS = [{ v: "Walk-in", w: 50 }, { v: "Loyalty Member", w: 38 }, { v: "Business", w: 12 }];
const MZ_PAYMENTS = [{ v: "Card", w: 52 }, { v: "Cash", w: 22 }, { v: "EFT", w: 10 }, { v: "Mobile Wallet", w: 16 }];
const MONTH_WEIGHT = [0.78, 0.82, 0.9, 0.92, 0.95, 0.94, 0.96, 0.98, 0.97, 1.02, 1.18, 1.58]; // Jan..Dec 2025

export function mzansiRetail() {
  const r = rng(20250101);
  const N = 3200;
  const DAYS = [];
  for (let m = 0; m < 12; m++) {
    const days = new Date(Date.UTC(2025, m + 1, 0)).getUTCDate();
    for (let d = 1; d <= days; d++) DAYS.push({ date: new Date(Date.UTC(2025, m, d)), w: MONTH_WEIGHT[m] * ([0, 6].includes(new Date(Date.UTC(2025, m, d)).getUTCDay()) ? 1.25 : 1) });
  }
  const clean = [];
  for (let i = 0; i < N; i++) {
    const day = pickW(r, DAYS).date;
    let branch = pickW(r, MZ_BRANCHES);
    // Polokwane trades well in H1 then declines sharply in H2 (a pattern worth investigating).
    if (branch.id === "BR09" && day.getUTCMonth() >= 6 && r() < 0.55) branch = MZ_BRANCHES[0];
    const product = pickW(r, MZ_PRODUCTS);
    const qty = product.price > 1000 ? 1 + (r() < 0.12 ? 1 : 0) : 1 + Math.floor(r() * (product.price < 100 ? 6 : 3));
    // Soweto runs heavier discounting.
    const discount = branch.id === "BR02" ? pick(r, [0, 0.05, 0.1, 0.15, 0.2, 0.2]) : pick(r, [0, 0, 0, 0, 0.05, 0.05, 0.1]);
    const segment = pickW(r, MZ_SEGMENTS).v;
    const custN = segment === "Business" ? 1 + Math.floor(r() * 60) : 61 + Math.floor(r() * 540);
    clean.push({
      transaction_id: `MZ-${pad(100001 + i, 6)}`,
      date: iso(day), branch, product, qty, discount,
      revenue: round2(qty * product.price * (1 - discount)),
      customer_id: `CUS-${pad(custN, 4)}`, segment, payment: pickW(r, MZ_PAYMENTS).v,
    });
  }
  clean.sort((a, b) => (a.date === b.date ? a.transaction_id.localeCompare(b.transaction_id) : a.date.localeCompare(b.date)));
  clean.forEach((t, i) => (t.transaction_id = `MZ-${pad(100001 + i, 6)}`));

  // Intentional, documented data-quality issues --------------------------------------------
  const issues = { categoryCase: 0, whitespace: 0, branchVariants: 0, textDates: 0, blankSegment: 0, blankPayment: 0, duplicates: [] };
  const rows = clean.map((t) => {
    let category = t.product.category, branchName = t.branch.name, product = t.product.name, date = { date: t.date };
    let segment = t.segment, payment = t.payment;
    if (r() < 0.06 && MZ_CATEGORY_VARIANTS[category]) { category = pick(r, MZ_CATEGORY_VARIANTS[category]); issues.categoryCase++; }
    if (r() < 0.035) { if (r() < 0.5) category = ` ${category} `; else product = `${product}  `; issues.whitespace++; }
    if (r() < 0.07 && t.branch.variants.length) { branchName = pick(r, t.branch.variants); issues.branchVariants++; }
    if (r() < 0.04) { const [y, m, d] = t.date.split("-"); date = r() < 0.5 ? `${d}/${m}/${y}` : `${y}/${m}/${d}`; issues.textDates++; }
    if (r() < 0.025) { segment = ""; issues.blankSegment++; }
    if (r() < 0.015) { payment = ""; issues.blankPayment++; }
    return [t.transaction_id, date, t.branch.id, branchName, t.branch.province, t.customer_id, segment, t.product.id, product, category,
      t.qty, t.product.price, t.discount, t.revenue, payment];
  });
  // Exact duplicate rows (a re-exported batch), placed a few rows after the original.
  const dupR = rng(777);
  const dupIdx = new Set();
  while (dupIdx.size < 24) dupIdx.add(Math.floor(dupR() * rows.length));
  const sorted = [...dupIdx].sort((a, b) => b - a);
  for (const i of sorted) { rows.splice(Math.min(rows.length, i + 1 + Math.floor(dupR() * 4)), 0, [...rows[i]]); issues.duplicates.push(rows[i][0]); }
  issues.duplicates.sort();

  // Clean reference figures (duplicates removed) for reviewers.
  const sum = (f) => clean.reduce((s, t) => s + f(t), 0);
  const by = (key) => { const m = new Map(); for (const t of clean) m.set(key(t), (m.get(key(t)) ?? 0) + t.revenue); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  const totals = {
    revenue: round2(sum((t) => t.revenue)), transactions: clean.length,
    byBranch: by((t) => t.branch.name), byProvince: by((t) => t.branch.province), byCategory: by((t) => t.product.category),
    byMonth: by((t) => t.date.slice(0, 7)).sort((a, b) => a[0].localeCompare(b[0])), byProduct: by((t) => t.product.name).slice(0, 5),
    polokwaneH1: round2(sum((t) => (t.branch.id === "BR09" && t.date < "2025-07-01" ? t.revenue : 0))),
    polokwaneH2: round2(sum((t) => (t.branch.id === "BR09" && t.date >= "2025-07-01" ? t.revenue : 0))),
  };

  const header = ["transaction_id", "transaction_date", "branch_id", "branch_name", "province", "customer_id", "customer_segment", "product_id",
    "product_name", "category", "quantity", "unit_price", "discount", "revenue", "payment_method"];
  return { header, rows, issues, totals };
}

export const MZANSI_DICTIONARY = [
  ["transaction_id", "Text", "Unique ID of the sale (one row per transaction line)."],
  ["transaction_date", "Date", "Date of the sale (1 Jan – 31 Dec 2025)."],
  ["branch_id", "Text", "Branch code, e.g. BR01."],
  ["branch_name", "Text", "Branch name as captured at the till."],
  ["province", "Text", "Province the branch is in."],
  ["customer_id", "Text", "Anonymised customer reference (no personal details)."],
  ["customer_segment", "Text", "Walk-in, Loyalty Member or Business."],
  ["product_id", "Text", "Product code."],
  ["product_name", "Text", "Product description."],
  ["category", "Text", "Product category."],
  ["quantity", "Whole number", "Units sold."],
  ["unit_price", "Currency (ZAR)", "List price per unit, VAT inclusive."],
  ["discount", "Percentage (0–1)", "Discount applied to the line, e.g. 0.1 = 10%."],
  ["revenue", "Currency (ZAR)", "quantity × unit_price × (1 − discount), rounded to cents."],
  ["payment_method", "Text", "Card, Cash, EFT or Mobile Wallet."],
].map(([column, type, description]) => ({ file: "mzansi-retail-sales-2025.xlsx", column, type, description }));

export function mzansiReviewGuide({ issues, totals }) {
  const lines = (pairs) => pairs.map(([k, v]) => `- ${k}: ${fmtR(v)}`).join("\n");
  return `REVIEWER GUIDE: Mzansi Retail Sales Analysis (admin only, never shown to learners)

Dataset: mzansi-retail-sales-2025.xlsx, sheet "Transactions", ${totals.transactions + issues.duplicates.length} rows including ${issues.duplicates.length} exact duplicates.

Intentional data-quality issues (approximate counts):
- Exact duplicate rows (same transaction_id and values): ${issues.duplicates.length}. IDs: ${issues.duplicates.join(", ")}.
- Category capitalisation variants (e.g. "electronics", "HEALTH & BEAUTY"): ${issues.categoryCase} rows.
- Leading/trailing spaces in category or product_name: ${issues.whitespace} rows (TRIM fixes them).
- Branch name variants that map to the same branch_id (e.g. "Sandton", "MZANSI SANDTON", "Mzansi PMB"): ${issues.branchVariants} rows. branch_id is always correct, so it is the reliable key.
- Dates stored as text instead of real dates ("dd/mm/yyyy" or "yyyy/mm/dd"): ${issues.textDates} rows.
- Blank customer_segment: ${issues.blankSegment} rows; blank payment_method: ${issues.blankPayment} rows. Non-critical: should be labelled (e.g. "Unknown") or excluded from those breakdowns, not deleted, since revenue is valid.

Reference results after cleaning (duplicates removed):
- Total revenue: ${fmtR(totals.revenue)}; transactions: ${totals.transactions}; average transaction value: ${fmtR(totals.revenue / totals.transactions)}.
- Revenue by branch:
${lines(totals.byBranch)}
- Revenue by province:
${lines(totals.byProvince)}
- Revenue by category:
${lines(totals.byCategory)}
- Monthly revenue:
${lines(totals.byMonth)}
- Top 5 products by revenue:
${lines(totals.byProduct)}

Patterns a strong submission may surface:
- Strong December peak (festive season) and a soft January–February.
- Mzansi Polokwane drops sharply in H2 (${fmtR(totals.polokwaneH1)} in Jan–Jun vs ${fmtR(totals.polokwaneH2)} in Jul–Dec).
- Mzansi Soweto discounts far more heavily than other branches (up to 20%), which lowers revenue per unit.
- Electronics drives revenue despite fewer units; Groceries drive volume.

Small differences (a few rand, or a duplicate missed) are fine if the method is sound. Totals that include the duplicates are about ${issues.duplicates.length} transactions too high.`;
}

// ===============================================================================================
// Ubuntu Logistics (Power BI)
// ===============================================================================================
const UL_BRANCHES = [
  ["BR01", "Johannesburg Hub", "Gauteng", "Inland", 20, 0.08], ["BR02", "Pretoria Depot", "Gauteng", "Inland", 12, 0.07],
  ["BR03", "Durban Port Hub", "KwaZulu-Natal", "Coastal", 15, 0.1], ["BR04", "Richards Bay Depot", "KwaZulu-Natal", "Coastal", 6, 0.12],
  ["BR05", "Cape Town Hub", "Western Cape", "Coastal", 14, 0.07], ["BR06", "George Depot", "Western Cape", "Coastal", 5, 0.09],
  ["BR07", "Gqeberha Depot", "Eastern Cape", "Coastal", 8, 0.24], ["BR08", "Bloemfontein Depot", "Free State", "Inland", 7, 0.1],
  ["BR09", "Polokwane Depot", "Limpopo", "Inland", 6, 0.13], ["BR10", "Mbombela Depot", "Mpumalanga", "Inland", 7, 0.11],
].map(([id, name, province, region, w, late]) => ({ id, name, province, region, w, late }));
const PROVINCES = ["Gauteng", "KwaZulu-Natal", "Western Cape", "Eastern Cape", "Free State", "Limpopo", "Mpumalanga", "North West", "Northern Cape"];
const UL_SERVICES = [
  { v: "Express", w: 22, days: [1, 2], rate: 38, lateF: 0.6 },
  { v: "Standard", w: 55, days: [3, 5], rate: 22, lateF: 1 },
  { v: "Economy", w: 23, days: [5, 8], rate: 14, lateF: 1.25 },
];
const NAME_A = ["Baobab", "Karoo", "Impala", "Protea", "Umoya", "Kalahari", "Drakensberg", "Marula", "Fynbos", "Indaba", "Sable", "Highveld", "Lowveld", "Amanzi", "Ilanga", "Zenzele", "Vaal", "Limpopo Valley", "Coastline", "Thembeka"];
const NAME_B = ["Foods", "Pharma", "Agri", "Retailers", "Engineering", "Textiles", "Mining Supplies", "Electronics", "Beverages", "Hardware", "Medical", "Furniture"];
const INDUSTRY_OF = { Foods: "Food & Beverage", Beverages: "Food & Beverage", Pharma: "Healthcare", Medical: "Healthcare", Agri: "Agriculture", Retailers: "Retail",
  Furniture: "Retail", Engineering: "Manufacturing", Textiles: "Manufacturing", Electronics: "Manufacturing", Hardware: "Retail", "Mining Supplies": "Mining" };

export function ubuntuLogistics() {
  const r = rng(20250202);
  const customers = [];
  const used = new Set();
  for (let i = 1; customers.length < 120; i++) {
    const a = pick(r, NAME_A), b = pick(r, NAME_B);
    const name = `${a} ${b} ${pick(r, ["(Pty) Ltd", "CC", "(Pty) Ltd", "Holdings"])}`;
    if (used.has(`${a} ${b}`)) continue;
    used.add(`${a} ${b}`);
    const seg = r() < 0.12 ? "Key Account" : r() < 0.4 ? "Enterprise" : "SME";
    customers.push({ id: `CU${pad(customers.length + 1, 4)}`, name, industry: INDUSTRY_OF[b], province: pick(r, PROVINCES.slice(0, 7)), segment: seg,
      w: seg === "Key Account" ? 9 : seg === "Enterprise" ? 3 : 1 });
  }
  const issues = { blankIndustry: 0, statusCase: 0, provinceSpaces: 0, blankWeight: 0, inTransit: 0, cancelled: 0, returned: 0 };
  // A few customers have no industry captured.
  for (const c of customers) if (r() < 0.05) { c.industry = ""; issues.blankIndustry++; }

  const N = 4800;
  const start = Date.UTC(2025, 0, 1), end = Date.UTC(2025, 11, 31);
  const DAY_W = [];
  for (let t = start; t <= end; t += 86400000) {
    const d = new Date(t), m = d.getUTCMonth(), dow = d.getUTCDay();
    DAY_W.push({ d, w: (dow === 0 ? 0.15 : dow === 6 ? 0.4 : 1) * (0.85 + m * 0.025) * (m === 10 || m === 11 ? 1.25 : 1) });
  }
  const ships = [];
  for (let i = 0; i < N; i++) {
    const branch = pickW(r, UL_BRANCHES);
    const cust = pickW(r, customers);
    const svc = pickW(r, UL_SERVICES);
    const day = pickW(r, DAY_W).d;
    const dest = r() < 0.55 ? branch.province : pick(r, PROVINCES);
    const cross = dest !== branch.province;
    const expectedDays = svc.days[0] + Math.floor(r() * (svc.days[1] - svc.days[0] + 1)) + (cross ? 1 : 0);
    const expected = addDays(day, expectedDays);
    const weight = round2(cust.segment === "Key Account" ? 50 + r() * 900 : 2 + r() * (r() < 0.2 ? 400 : 60));
    const revenue = round2((95 + weight * svc.rate * (cross ? 1.35 : 1)) * (cust.segment === "Key Account" ? 0.88 : 1));
    // Status: recent shipments may still be in transit; a few are cancelled or returned.
    let status = "Delivered", actual = null;
    const daysToYearEnd = (end - day.getTime()) / 86400000;
    if (daysToYearEnd < expectedDays + 2 && r() < 0.8) status = "In Transit";
    else if (r() < 0.02) status = "Cancelled";
    else if (r() < 0.012) status = "Returned";
    if (status === "Delivered" || status === "Returned") {
      const peak = day.getUTCMonth() >= 10 ? 1.5 : 1;
      const late = r() < branch.late * svc.lateF * peak;
      actual = addDays(expected, late ? 1 + Math.floor(r() * (r() < 0.25 ? 6 : 3)) : -Math.floor(r() * Math.min(2, expectedDays)) * (r() < 0.35 ? 1 : 0));
    }
    ships.push({ day, branch, cust, svc, dest, expected, actual, status, weight, revenue });
  }
  ships.sort((a, b) => a.day - b.day || a.branch.id.localeCompare(b.branch.id));

  const late = (s) => s.actual && s.status === "Delivered" && s.actual > s.expected;
  const delivered = ships.filter((s) => s.status === "Delivered");
  const shipmentRows = ships.map((s, i) => {
    let status = s.status, origin = s.branch.province, weight = s.weight;
    if (r() < 0.04) { status = pick(r, [status.toLowerCase(), status.toUpperCase()]); issues.statusCase++; }
    if (r() < 0.02) { origin = `${origin} `; issues.provinceSpaces++; }
    if (r() < 0.01) { weight = ""; issues.blankWeight++; }
    if (s.status === "In Transit") issues.inTransit++;
    if (s.status === "Cancelled") issues.cancelled++;
    if (s.status === "Returned") issues.returned++;
    return [`SHP-${pad(i + 1, 6)}`, s.cust.id, s.branch.id, origin, s.dest, iso(s.day), iso(s.expected), s.actual ? iso(s.actual) : "", status, s.revenue.toFixed(2), weight === "" ? "" : weight.toFixed(2), s.svc.v];
  });

  const byBranch = UL_BRANCHES.map((b) => {
    const ds = delivered.filter((s) => s.branch.id === b.id);
    return { name: b.name, shipments: ships.filter((s) => s.branch.id === b.id).length, revenue: round2(ships.filter((s) => s.branch.id === b.id).reduce((t, s) => t + s.revenue, 0)), latePct: (100 * ds.filter(late).length) / ds.length };
  });
  const custRev = new Map();
  for (const s of ships) custRev.set(s.cust.name, (custRev.get(s.cust.name) ?? 0) + s.revenue);
  const totals = {
    shipments: ships.length, revenue: round2(ships.reduce((t, s) => t + s.revenue, 0)), delivered: delivered.length,
    late: delivered.filter(late).length, latePct: (100 * delivered.filter(late).length) / delivered.length,
    avgDays: delivered.reduce((t, s) => t + (s.actual - s.day) / 86400000, 0) / delivered.length,
    byBranch, topCustomers: [...custRev.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5),
    bySvc: UL_SERVICES.map((v) => { const ds = delivered.filter((s) => s.svc.v === v.v); return [v.v, (100 * ds.filter(late).length) / ds.length]; }),
  };
  return {
    files: {
      "shipments.csv": { header: ["shipment_id", "customer_id", "branch_id", "origin_province", "destination_province", "shipment_date", "expected_delivery_date", "actual_delivery_date", "status", "revenue", "weight_kg", "service_type"], rows: shipmentRows },
      "customers.csv": { header: ["customer_id", "customer_name", "industry", "province", "customer_segment"], rows: customers.map((c) => [c.id, c.name, c.industry, c.province, c.segment]) },
      "branches.csv": { header: ["branch_id", "branch_name", "province", "region"], rows: UL_BRANCHES.map((b) => [b.id, b.name, b.province, b.region]) },
    },
    issues, totals,
  };
}

export const UBUNTU_DICTIONARY = [
  ["shipments.csv", "shipment_id", "Text", "Unique shipment reference (fact table key)."],
  ["shipments.csv", "customer_id", "Text", "Customer who booked the shipment (relates to customers.csv)."],
  ["shipments.csv", "branch_id", "Text", "Branch that dispatched the shipment (relates to branches.csv)."],
  ["shipments.csv", "origin_province", "Text", "Province the shipment left from."],
  ["shipments.csv", "destination_province", "Text", "Province the shipment was delivered to."],
  ["shipments.csv", "shipment_date", "Date (yyyy-mm-dd)", "Date the shipment was collected."],
  ["shipments.csv", "expected_delivery_date", "Date (yyyy-mm-dd)", "Delivery date promised for the service type."],
  ["shipments.csv", "actual_delivery_date", "Date (yyyy-mm-dd)", "Date it was delivered. Blank while in transit or if cancelled."],
  ["shipments.csv", "status", "Text", "Delivered, In Transit, Cancelled or Returned."],
  ["shipments.csv", "revenue", "Decimal (ZAR)", "Amount billed for the shipment, excluding VAT."],
  ["shipments.csv", "weight_kg", "Decimal", "Billable weight in kilograms."],
  ["shipments.csv", "service_type", "Text", "Express, Standard or Economy."],
  ["customers.csv", "customer_id", "Text", "Unique customer reference (dimension key)."],
  ["customers.csv", "customer_name", "Text", "Fictional company name."],
  ["customers.csv", "industry", "Text", "Customer's industry."],
  ["customers.csv", "province", "Text", "Province of the customer's head office."],
  ["customers.csv", "customer_segment", "Text", "SME, Enterprise or Key Account."],
  ["branches.csv", "branch_id", "Text", "Unique branch reference (dimension key)."],
  ["branches.csv", "branch_name", "Text", "Branch name."],
  ["branches.csv", "province", "Text", "Province the branch is in."],
  ["branches.csv", "region", "Text", "Inland or Coastal operations region."],
].map(([file, column, type, description]) => ({ file, column, type, description }));

export function ubuntuReviewGuide({ issues, totals }) {
  const pct = (x) => `${x.toFixed(1)}%`;
  return `REVIEWER GUIDE: Ubuntu Logistics Operations Dashboard (admin only, never shown to learners)

Files: shipments.csv (${totals.shipments} rows), customers.csv (120 rows), branches.csv (10 rows). Model: shipments is the fact table; customers and branches are dimensions (one-to-many on customer_id and branch_id). A date table is a plus.

Intentional data-quality points:
- status capitalisation varies ("delivered", "DELIVERED"): ${issues.statusCase} rows. Should be standardised before counting.
- origin_province has trailing spaces: ${issues.provinceSpaces} rows (Trim in Power Query).
- weight_kg blank: ${issues.blankWeight} rows. Revenue is still valid; blanks should not become 0 in weight averages.
- industry blank for ${issues.blankIndustry} customers (label as "Unknown" or similar).
- actual_delivery_date is blank for In Transit (${issues.inTransit}) and Cancelled (${issues.cancelled}) shipments. These must be excluded from delivery-time and late calculations, not treated as late. Returned: ${issues.returned}.

Reference values (revenue includes all statuses; delivery metrics use Delivered shipments only):
- Total shipments: ${totals.shipments}; total revenue: ${fmtR(totals.revenue)}; revenue per shipment: ${fmtR(totals.revenue / totals.shipments)}.
- Delivered: ${totals.delivered}; late deliveries (actual > expected): ${totals.late}; late %: ${pct(totals.latePct)}; on-time %: ${pct(100 - totals.latePct)}.
- Average delivery time (actual − shipment date, delivered): ${totals.avgDays.toFixed(2)} days.
- Late % by service: ${totals.bySvc.map(([s, p]) => `${s} ${pct(p)}`).join(", ")}.
- By branch (shipments / revenue / late %):
${totals.byBranch.map((b) => `- ${b.name}: ${b.shipments} / ${fmtR(b.revenue)} / ${pct(b.latePct)}`).join("\n")}
- Top 5 customers by revenue:
${totals.topCustomers.map(([n, v]) => `- ${n}: ${fmtR(v)}`).join("\n")}

Patterns a strong submission may surface:
- Gqeberha Depot has a far higher late-delivery rate than every other branch.
- Late deliveries rise in November–December as volumes peak.
- Express is the most reliable service; Economy the least.
- A small number of Key Account customers generate a large share of revenue.

Accept reasonable alternative definitions if the learner states them (e.g. counting Returned as delivered). Treating blank delivery dates as late, or as 0 days, is an error.`;
}
