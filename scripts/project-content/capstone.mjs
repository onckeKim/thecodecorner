// Deterministic synthetic dataset for the Data Analyst capstone: Mzansi Commerce (fictional).
// 12 months (2025) of multi-channel retail: sales, customers, products, branches, returns.
// Financials reconcile by construction:
//   gross_sales = quantity × unit_price;  net_sales = gross_sales − discount_amount;
//   cost_amount = quantity × unit_cost;    refund_amount = net_sales / quantity × quantity_returned.
// Patterns are designed in (documented in the admin-only reviewer guide), and controlled
// data-quality issues are injected after the clean data is built.

export const CAPSTONE_VERSION = "mzansi-commerce-capstone-v1";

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
const pickW = (r, items, w = (x) => x.w) => {
  const total = items.reduce((s, x) => s + w(x), 0);
  let x = r() * total;
  for (const it of items) if ((x -= w(it)) < 0) return it;
  return items[items.length - 1];
};
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const pad = (n, w) => String(n).padStart(w, "0");
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
const r2 = (x) => Math.round(x * 100) / 100;
const fmtR = (x) => `R ${Math.round(x).toLocaleString("en-ZA").replace(/,/g, " ")}`;
const pct = (x) => `${(x * 100).toFixed(1)}%`;

// Branches --------------------------------------------------------------------------------------
const BRANCHES = [
  ["BR01", "Mzansi Sandton City", "Gauteng", "Gauteng & North", "2018-03-01", "Flagship", 15],
  ["BR02", "Mzansi Menlyn", "Gauteng", "Gauteng & North", "2019-08-15", "Standard", 10],
  ["BR03", "Mzansi Soweto Maponya", "Gauteng", "Gauteng & North", "2020-02-01", "Standard", 8],
  ["BR04", "Mzansi Gateway Umhlanga", "KwaZulu-Natal", "Coastal", "2018-11-01", "Flagship", 11],
  ["BR05", "Mzansi Pietermaritzburg", "KwaZulu-Natal", "Coastal", "2021-04-01", "Express", 5],
  ["BR06", "Mzansi V&A Waterfront", "Western Cape", "Coastal", "2019-05-01", "Flagship", 11],
  ["BR07", "Mzansi Canal Walk", "Western Cape", "Coastal", "2020-09-01", "Standard", 8],
  ["BR08", "Mzansi Stellenbosch", "Western Cape", "Coastal", "2022-03-01", "Express", 5],
  ["BR09", "Mzansi Gqeberha Boardwalk", "Eastern Cape", "Coastal", "2019-10-01", "Standard", 7],
  ["BR10", "Mzansi East London", "Eastern Cape", "Coastal", "2021-07-01", "Express", 5],
  ["BR11", "Mzansi Bloemfontein", "Free State", "Central", "2020-06-01", "Standard", 6],
  ["BR12", "Mzansi Polokwane Mall", "Limpopo", "Gauteng & North", "2021-11-01", "Standard", 5],
  ["BR13", "Mzansi Mbombela", "Mpumalanga", "Gauteng & North", "2025-05-02", "Express", 5],
  ["WEB1", "Mzansi Online Fulfilment Centre", "Gauteng", "Online", "2020-01-15", "Online", 0],
].map(([id, name, province, region, opened, type, w]) => ({ id, name, province, region, opened, type, w }));

// Products: [id, name, category, subcategory, supplier, unit_cost, standard_price, popularity, returnRate]
const PRODUCTS = [
  ["P101", "Volta X5 Smartphone", "Electronics", "Mobile", "Imported", 4320, 4999, 6, 0.05],
  ["P102", "Volta Lite Smartphone", "Electronics", "Mobile", "Imported", 2210, 2599, 7, 0.05],
  ["P103", "Pulse Wireless Earbuds", "Electronics", "Audio", "Imported", 640, 899, 9, 0.24],
  ["P104", "Boomer Bluetooth Speaker", "Electronics", "Audio", "Imported", 980, 1199, 5, 0.05],
  ["P105", "Kopano 14\" Laptop", "Electronics", "Computing", "Imported", 7650, 8999, 3, 0.04],
  ["P106", "Kopano Wireless Mouse", "Electronics", "Computing", "Imported", 210, 299, 6, 0.03],
  ["P107", "Vista 43\" Smart TV", "Electronics", "Television", "Imported", 5240, 5999, 3, 0.04],
  ["P108", "Vista 55\" Smart TV", "Electronics", "Television", "Imported", 7830, 8999, 2, 0.05],
  ["P109", "ChargeUp Power Bank", "Electronics", "Mobile", "Imported", 330, 449, 8, 0.04],
  ["P201", "Karoo Cast-Iron Pot", "Home & Living", "Kitchen", "Local", 380, 799, 5, 0.02],
  ["P202", "Protea Dinner Set (16)", "Home & Living", "Kitchen", "Local", 420, 899, 4, 0.03],
  ["P203", "Umoya Coffee Maker", "Home & Living", "Kitchen", "Imported", 690, 1299, 4, 0.04],
  ["P204", "Fynbos Scented Candle Set", "Home & Living", "Decor", "Local", 95, 249, 7, 0.02],
  ["P205", "Baobab Throw Blanket", "Home & Living", "Bedding", "Local", 230, 549, 5, 0.03],
  ["P206", "Kalahari Cotton Duvet Set", "Home & Living", "Bedding", "Local", 560, 1199, 4, 0.04],
  ["P207", "Ndebele Print Cushion", "Home & Living", "Decor", "Local", 85, 229, 6, 0.02],
  ["P208", "Marula Wall Mirror", "Home & Living", "Decor", "Local", 410, 899, 1, 0.03],
  ["P301", "Ubuntu Denim Jeans", "Fashion", "Women", "Local", 260, 599, 7, 0.14],
  ["P302", "Sisi Summer Dress", "Fashion", "Women", "Local", 220, 549, 6, 0.16],
  ["P303", "Madiba Print Shirt", "Fashion", "Men", "Local", 190, 449, 6, 0.12],
  ["P304", "Highveld Puffer Jacket", "Fashion", "Men", "Imported", 520, 1099, 4, 0.13],
  ["P305", "Stride Running Shoes", "Fashion", "Footwear", "Imported", 610, 1199, 5, 0.17],
  ["P306", "Kasi Canvas Sneakers", "Fashion", "Footwear", "Local", 240, 549, 7, 0.15],
  ["P307", "Lowveld Leather Belt", "Fashion", "Accessories", "Local", 90, 249, 3, 0.05],
  ["P401", "Rooibos Glow Face Serum", "Beauty & Health", "Skincare", "Local", 110, 249, 7, 0.03],
  ["P402", "Aloe Ferox Body Lotion", "Beauty & Health", "Skincare", "Local", 48, 119, 8, 0.02],
  ["P403", "Shea Hair Food", "Beauty & Health", "Haircare", "Local", 35, 89, 8, 0.02],
  ["P404", "Ignite Electric Shaver", "Beauty & Health", "Grooming", "Imported", 470, 799, 3, 0.06],
  ["P405", "Vitality Multivitamin (60)", "Beauty & Health", "Wellness", "Imported", 95, 189, 6, 0.02],
  ["P406", "SunSafe SPF50 Lotion", "Beauty & Health", "Skincare", "Local", 82, 179, 5, 0.02],
  ["P501", "Drakensberg Hiking Backpack", "Sports & Outdoor", "Outdoor", "Imported", 520, 899, 3, 0.05],
  ["P502", "Comrades Running Watch", "Sports & Outdoor", "Fitness", "Imported", 1650, 2299, 2, 0.06],
  ["P503", "Kruger Camping Chair", "Sports & Outdoor", "Outdoor", "Imported", 260, 449, 3, 0.04],
  ["P504", "Flex Yoga Mat", "Sports & Outdoor", "Fitness", "Imported", 150, 299, 4, 0.03],
  ["P505", "Braai Master Grill Set", "Sports & Outdoor", "Outdoor", "Local", 330, 599, 4, 0.03],
  ["P506", "Proteas Replica Cricket Bat", "Sports & Outdoor", "Team Sports", "Local", 610, 999, 1, 0.04],
  ["P601", "Mzansi Rooibos Tea (80)", "Groceries", "Beverages", "Local", 48, 59, 9, 0.01],
  ["P602", "Kasi Coffee Beans 1kg", "Groceries", "Beverages", "Local", 205, 249, 6, 0.01],
  ["P603", "Biltong Snack Pack", "Groceries", "Snacks", "Local", 68, 85, 8, 0.01],
  ["P604", "Chakalaka Gift Hamper", "Groceries", "Gifting", "Local", 290, 349, 2, 0.01],
].map(([id, name, category, sub, supplier, cost, price, w, ret]) => ({ id, name, category, sub, supplier, cost, price, w, ret }));

const SEGMENTS = [{ v: "Value", w: 50, basket: 0.8 }, { v: "Regular", w: 35, basket: 1 }, { v: "Premium", w: 15, basket: 1.9 }];
const PROVINCES = ["Gauteng", "KwaZulu-Natal", "Western Cape", "Eastern Cape", "Free State", "Limpopo", "Mpumalanga", "North West", "Northern Cape"];
const MONTH_W = [0.72, 0.8, 0.88, 0.9, 0.92, 0.9, 0.93, 0.95, 0.97, 1.02, 1.32, 1.6];

export function mzansiCommerce() {
  const r = rng(20250901);

  // Customers ------------------------------------------------------------------------------------
  const customers = [];
  for (let i = 1; i <= 3200; i++) {
    const seg = pickW(r, SEGMENTS);
    const online = r() < 0.38;
    const acq = online ? pickW(r, [{ v: "Social Media", w: 45 }, { v: "Search", w: 30 }, { v: "Email", w: 15 }, { v: "Referral", w: 10 }]).v : pickW(r, [{ v: "In-store", w: 70 }, { v: "Referral", w: 20 }, { v: "Email", w: 10 }]).v;
    const signup = new Date(Date.UTC(2021, 0, 1) + Math.floor(r() * 1825) * 86400000);
    customers.push({ id: `C${pad(i, 5)}`, segment: seg.v, basket: seg.basket, province: pickW(r, PROVINCES.map((p, k) => ({ p, w: [30, 18, 20, 8, 5, 6, 6, 4, 3][k] })), (x) => x.w).p, signup: iso(signup > new Date(Date.UTC(2025, 11, 1)) ? new Date(Date.UTC(2025, 10, 1)) : signup), acq, online });
  }
  const onlineCustomers = customers.filter((c) => c.online), storeCustomers = customers.filter((c) => !c.online);

  // Sales -------------------------------------------------------------------------------------------
  const days = [];
  for (let m = 0; m < 12; m++) {
    const n = new Date(Date.UTC(2025, m + 1, 0)).getUTCDate();
    for (let d = 1; d <= n; d++) {
      const date = new Date(Date.UTC(2025, m, d));
      const dow = date.getUTCDay();
      const blackFriday = m === 10 && d >= 24 && d <= 30;
      days.push({ date, m, w: MONTH_W[m] * (dow === 0 || dow === 6 ? 1.3 : 1) * (blackFriday ? 2.6 : 1) * (m === 11 && d >= 15 && d <= 24 ? 1.4 : 1), blackFriday });
    }
  }
  const physical = BRANCHES.filter((b) => b.type !== "Online");
  const web = BRANCHES.find((b) => b.type === "Online");
  const sales = [];
  for (let i = 0; i < 15000; i++) {
    const day = pickW(r, days);
    const onlineShare = 0.14 + (day.m / 11) * 0.22 + (day.blackFriday ? 0.15 : 0);
    const online = r() < onlineShare;
    let branch = web;
    if (!online) {
      // Western Cape grows through the year; Eastern Cape fades in H2; Mbombela opens in May.
      branch = pickW(r, physical, (b) => {
        if (iso(day.date) < b.opened) return 0;
        let w = b.w;
        if (b.province === "Western Cape") w *= 0.8 + (day.m / 11) * 0.6;
        if (b.province === "Eastern Cape" && day.m >= 6) w *= 0.55;
        return w;
      });
    }
    const cust = online ? pick(r, onlineCustomers) : pick(r, storeCustomers);
    // Premium customers lean towards electronics; online leans to fashion and electronics.
    const product = pickW(r, PRODUCTS, (p) => p.w * (cust.segment === "Premium" && p.category === "Electronics" ? 2 : 1) * (online && (p.category === "Fashion" || p.category === "Electronics") ? 1.5 : 1) * (online && p.category === "Groceries" ? 0.4 : 1));
    const qty = product.price > 2000 ? 1 : Math.max(1, Math.round((1 + r() * (product.price < 300 ? 3 : 1.5)) * (cust.basket > 1.5 && r() < 0.4 ? 1.5 : 1)));
    let rate = 0;
    if (day.blackFriday && online) rate = 0.2;
    else if (day.blackFriday) rate = 0.1;
    else if (r() < 0.18) rate = pick(r, [0.05, 0.05, 0.1]);
    if (cust.segment === "Premium" && rate === 0 && r() < 0.3) rate = 0.05;
    const unitPrice = product.price;
    const gross = r2(qty * unitPrice);
    const discount = r2(gross * rate);
    const pay = online ? pickW(r, [{ v: "Card", w: 60 }, { v: "EFT", w: 15 }, { v: "Mobile Wallet", w: 25 }]).v : pickW(r, [{ v: "Card", w: 58 }, { v: "Cash", w: 27 }, { v: "Mobile Wallet", w: 15 }]).v;
    sales.push({ day: day.date, online, branch, cust, product, qty, unitPrice, gross, discount, net: r2(gross - discount), cost: r2(qty * product.cost), pay, walkIn: !online && pay === "Cash" && r() < 0.16 });
  }
  sales.sort((a, b) => a.day - b.day || (a.branch.id < b.branch.id ? -1 : 1));
  sales.forEach((s, i) => (s.id = `S${pad(i + 1, 6)}`));

  // Returns ---------------------------------------------------------------------------------------
  const returns = [];
  for (const s of sales) {
    const p = s.product.ret * (s.online ? 1.6 : 1);
    if (r() >= p) continue;
    const qtyBack = s.qty > 1 && r() < 0.3 ? 1 + Math.floor(r() * (s.qty - 1)) : s.qty;
    const reason = s.product.id === "P103" ? pickW(r, [{ v: "Defective", w: 70 }, { v: "Changed mind", w: 15 }, { v: "Not as described", w: 15 }]).v
      : s.product.category === "Fashion" ? pickW(r, [{ v: "Wrong size", w: 60 }, { v: "Changed mind", w: 25 }, { v: "Not as described", w: 15 }]).v
      : pickW(r, [{ v: "Defective", w: 30 }, { v: "Changed mind", w: 35 }, { v: "Not as described", w: 15 }, { v: s.online ? "Damaged in delivery" : "Damaged", w: 20 }]).v;
    const date = addDays(s.day, 1 + Math.floor(r() * 25));
    if (date > new Date(Date.UTC(2025, 11, 31))) continue;
    returns.push({ sale: s, date, qty: qtyBack, reason, refund: r2((s.net / s.qty) * qtyBack) });
  }
  returns.sort((a, b) => a.date - b.date);
  returns.forEach((x, i) => (x.id = `R${pad(i + 1, 5)}`));

  // Reference figures (clean data) for the reviewer guide ---------------------------------------
  const sum = (arr, f) => arr.reduce((t, x) => t + f(x), 0);
  const group = (arr, key, val) => { const m = new Map(); for (const x of arr) m.set(key(x), (m.get(key(x)) ?? 0) + val(x)); return m; };
  const netBy = (key) => [...group(sales, key, (s) => s.net).entries()].sort((a, b) => b[1] - a[1]);
  const cat = [...new Set(PRODUCTS.map((p) => p.category))].map((c) => {
    const ss = sales.filter((s) => s.product.category === c), rs = returns.filter((x) => x.sale.product.category === c);
    const net = sum(ss, (s) => s.net), cost = sum(ss, (s) => s.cost);
    return { c, net, margin: (net - cost) / net, returnRate: sum(rs, (x) => x.qty) / sum(ss, (s) => s.qty) };
  }).sort((a, b) => b.net - a.net);
  const q = (s) => Math.floor(s.day.getUTCMonth() / 3) + 1;
  const channelByQ = [1, 2, 3, 4].map((k) => { const ss = sales.filter((s) => q(s) === k); return [k, sum(ss.filter((s) => s.online), (s) => s.net) / sum(ss, (s) => s.net)]; });
  const regionH = (prov) => [0, 1].map((h) => sum(sales.filter((s) => !s.online && s.branch.province === prov && (s.day.getUTCMonth() >= 6) === !!h), (s) => s.net));
  const net = sum(sales, (s) => s.net), cost = sum(sales, (s) => s.cost), gross = sum(sales, (s) => s.gross);
  const earbuds = { sold: sum(sales.filter((s) => s.product.id === "P103"), (s) => s.qty), back: sum(returns.filter((x) => x.sale.product.id === "P103"), (x) => x.qty) };
  const seg = SEGMENTS.map((g) => { const ss = sales.filter((s) => s.cust.segment === g.v); return [g.v, sum(ss, (s) => s.net), sum(ss, (s) => s.net) / ss.length, customers.filter((c) => c.segment === g.v).length]; });
  const totals = {
    sales: sales.length, returns: returns.length, customers: customers.length, gross, net, cost, profit: net - cost, margin: (net - cost) / net, atv: net / sales.length,
    refunds: sum(returns, (x) => x.refund), returnRate: sum(returns, (x) => x.qty) / sum(sales, (s) => s.qty),
    byMonth: [...group(sales, (s) => iso(s.day).slice(0, 7), (s) => s.net).entries()].sort((a, b) => a[0].localeCompare(b[0])),
    byRegion: netBy((s) => s.branch.region), byBranch: netBy((s) => s.branch.name), cat, channelByQ, wc: regionH("Western Cape"), ec: regionH("Eastern Cape"), earbuds, seg,
    topProducts: netBy((s) => s.product.name).slice(0, 5), weakProducts: netBy((s) => s.product.name).slice(-3),
  };

  // Data-quality issues (injected into the learner files) ------------------------------------------
  const q2 = rng(4242);
  const issues = { channelLabels: 0, branchSpaces: 0, dupSales: [], blankCustomer: 0, blankPayment: 0, categoryLabels: [], provinceCase: 0, blankAcq: 0, orphanReturns: 0, overReturns: 0, earlyReturns: 0 };
  const branchRows = BRANCHES.map((b) => [b.id, b.id === "BR04" || b.id === "BR11" ? `${b.name}  ` : b.name, b.province, b.region, b.opened, b.type]);
  issues.branchSpaces = 2;
  const catVariant = { P205: "home & living", P304: "FASHION", P405: "Beauty and Health" };
  const productRows = PRODUCTS.map((p) => { if (catVariant[p.id]) issues.categoryLabels.push(`${p.id} "${catVariant[p.id]}"`); return [p.id, p.name, catVariant[p.id] ?? p.category, p.sub, p.supplier, p.cost.toFixed(2), p.price.toFixed(2)]; });
  const customerRows = customers.map((c) => {
    let prov = c.province, acq = c.acq;
    if (q2() < 0.02) { prov = prov.toUpperCase(); issues.provinceCase++; }
    if (q2() < 0.025) { acq = ""; issues.blankAcq++; }
    return [c.id, c.segment, prov, c.signup, acq];
  });
  let saleRows = sales.map((s) => {
    let channel = s.online ? "Online" : "Branch";
    if (q2() < 0.05) { channel = s.online ? pick(q2, ["online", "ONLINE", "Web", "Online "]) : pick(q2, ["branch", "In-store", "BRANCH"]); issues.channelLabels++; }
    let cust = s.cust.id;
    if (s.walkIn) { cust = ""; issues.blankCustomer++; }
    let pay = s.pay;
    if (q2() < 0.01) { pay = ""; issues.blankPayment++; }
    return [s.id, iso(s.day), cust, s.product.id, s.branch.id, channel, s.qty, s.unitPrice.toFixed(2), s.discount.toFixed(2), s.gross.toFixed(2), s.net.toFixed(2), s.cost.toFixed(2), pay];
  });
  // Exact duplicate rows (a double-loaded batch).
  const dupIdx = new Set();
  while (dupIdx.size < 36) dupIdx.add(Math.floor(q2() * saleRows.length));
  for (const i of [...dupIdx].sort((a, b) => b - a)) { saleRows.splice(i + 1, 0, [...saleRows[i]]); issues.dupSales.push(saleRows[i][0]); }
  issues.dupSales.sort();
  const returnRows = returns.map((x) => [x.id, x.sale.id, iso(x.date), x.qty, x.reason, x.refund.toFixed(2)]);
  // Returns that need validation against sales.
  for (let k = 0; k < 9; k++) { const row = returnRows[Math.floor(q2() * returnRows.length)]; row[1] = `S${pad(15001 + Math.floor(q2() * 900), 6)}`; issues.orphanReturns++; }
  for (let k = 0; k < 6; k++) { const i = Math.floor(q2() * returnRows.length); returnRows[i][3] = returns[i].qty + 2; issues.overReturns++; }
  for (let k = 0; k < 5; k++) { const i = Math.floor(q2() * returnRows.length); returnRows[i][2] = iso(addDays(returns[i].sale.day, -3)); issues.earlyReturns++; }

  const files = {
    "sales.csv": { header: ["sale_id", "transaction_date", "customer_id", "product_id", "branch_id", "sales_channel", "quantity", "unit_price", "discount_amount", "gross_sales", "net_sales", "cost_amount", "payment_method"], rows: saleRows },
    "customers.csv": { header: ["customer_id", "customer_segment", "province", "signup_date", "acquisition_channel"], rows: customerRows },
    "products.csv": { header: ["product_id", "product_name", "category", "subcategory", "supplier_category", "unit_cost", "standard_price"], rows: productRows },
    "branches.csv": { header: ["branch_id", "branch_name", "province", "region", "opening_date", "branch_type"], rows: branchRows },
    "returns.csv": { header: ["return_id", "sale_id", "return_date", "quantity_returned", "return_reason", "refund_amount"], rows: returnRows },
  };
  return { files, issues, totals };
}

// SQLite version of the same raw files (types for SQL; no keys enforced, the data isn't clean).
const SQL_TYPES = {
  quantity: "INTEGER", quantity_returned: "INTEGER", unit_price: "REAL", discount_amount: "REAL", gross_sales: "REAL", net_sales: "REAL", cost_amount: "REAL",
  unit_cost: "REAL", standard_price: "REAL", refund_amount: "REAL",
};
export function toSqlite(files) {
  const lit = (v, type) => (v === "" || v === null || v === undefined ? "NULL" : type === "TEXT" ? `'${String(v).replace(/'/g, "''")}'` : String(Number(v)));
  const out = ["-- Mzansi Commerce capstone dataset (mzansi-commerce-capstone-v1). Synthetic training data. Raw: not cleaned."];
  for (const [file, t] of Object.entries(files)) {
    const name = file.replace(".csv", "");
    const types = t.header.map((h) => SQL_TYPES[h] ?? "TEXT");
    out.push(`CREATE TABLE ${name} (\n${t.header.map((h, i) => `  ${h} ${types[i]}`).join(",\n")}\n);`);
    for (let i = 0; i < t.rows.length; i += 200) {
      out.push(`INSERT INTO ${name} VALUES\n${t.rows.slice(i, i + 200).map((row) => `(${row.map((v, k) => lit(v, types[k])).join(", ")})`).join(",\n")};`);
    }
  }
  return out.join("\n\n") + "\n";
}

const D = (file, column, type, description, key = "") => ({ file, column, type, description, ...(key ? { key } : {}) });
export const CAPSTONE_DICTIONARY = [
  D("sales.csv", "sale_id", "Text", "Identifier of a sales line.", "Primary key"),
  D("sales.csv", "transaction_date", "Date (yyyy-mm-dd)", "Date of the sale (1 Jan – 31 Dec 2025)."),
  D("sales.csv", "customer_id", "Text", "Customer who bought, if known.", "→ customers.customer_id"),
  D("sales.csv", "product_id", "Text", "Product sold.", "→ products.product_id"),
  D("sales.csv", "branch_id", "Text", "Branch that made the sale (online orders: the online fulfilment centre).", "→ branches.branch_id"),
  D("sales.csv", "sales_channel", "Text", "Branch or Online."),
  D("sales.csv", "quantity", "Whole number", "Units sold."),
  D("sales.csv", "unit_price", "Decimal (ZAR)", "Selling price per unit, VAT inclusive."),
  D("sales.csv", "discount_amount", "Decimal (ZAR)", "Total discount on the line."),
  D("sales.csv", "gross_sales", "Decimal (ZAR)", "quantity × unit_price."),
  D("sales.csv", "net_sales", "Decimal (ZAR)", "gross_sales − discount_amount."),
  D("sales.csv", "cost_amount", "Decimal (ZAR)", "quantity × the product's unit cost."),
  D("sales.csv", "payment_method", "Text", "How the customer paid."),
  D("customers.csv", "customer_id", "Text", "Anonymised customer identifier (no personal details).", "Primary key"),
  D("customers.csv", "customer_segment", "Text", "Value, Regular or Premium."),
  D("customers.csv", "province", "Text", "Customer's home province."),
  D("customers.csv", "signup_date", "Date (yyyy-mm-dd)", "When the customer joined the loyalty programme."),
  D("customers.csv", "acquisition_channel", "Text", "How the customer first found Mzansi Commerce."),
  D("products.csv", "product_id", "Text", "Product identifier.", "Primary key"),
  D("products.csv", "product_name", "Text", "Product description."),
  D("products.csv", "category", "Text", "Product category."),
  D("products.csv", "subcategory", "Text", "Product subcategory."),
  D("products.csv", "supplier_category", "Text", "Local or Imported supply."),
  D("products.csv", "unit_cost", "Decimal (ZAR)", "Cost to Mzansi Commerce per unit."),
  D("products.csv", "standard_price", "Decimal (ZAR)", "Standard selling price per unit."),
  D("branches.csv", "branch_id", "Text", "Branch identifier.", "Primary key"),
  D("branches.csv", "branch_name", "Text", "Branch name."),
  D("branches.csv", "province", "Text", "Province the branch is in."),
  D("branches.csv", "region", "Text", "Management region."),
  D("branches.csv", "opening_date", "Date (yyyy-mm-dd)", "Date the branch opened."),
  D("branches.csv", "branch_type", "Text", "Flagship, Standard, Express or Online."),
  D("returns.csv", "return_id", "Text", "Return identifier.", "Primary key"),
  D("returns.csv", "sale_id", "Text", "The sales line being returned.", "→ sales.sale_id"),
  D("returns.csv", "return_date", "Date (yyyy-mm-dd)", "Date the return was processed."),
  D("returns.csv", "quantity_returned", "Whole number", "Units returned."),
  D("returns.csv", "return_reason", "Text", "Reason captured at the return desk."),
  D("returns.csv", "refund_amount", "Decimal (ZAR)", "Amount refunded to the customer."),
];

export function capstoneReviewGuide({ issues, totals: t }) {
  const list = (pairs, f = fmtR) => pairs.map(([k, v]) => `- ${k}: ${f(v)}`).join("\n");
  return `REVIEWER GUIDE: Data Analyst Capstone, Mzansi Commerce (${CAPSTONE_VERSION}). Admin only; never shown to learners.

There is no single correct dashboard or answer. Reward accurate, evidence-based analysis, sound method and clear communication. Learners may surface other valid findings; the patterns below are what the data was designed to contain.

FILES: sales.csv (${t.sales + issues.dupSales.length} rows incl. ${issues.dupSales.length} duplicates), customers.csv (${t.customers}), products.csv (${PRODUCTS.length}), branches.csv (${BRANCHES.length}), returns.csv (${t.returns}); also mzansi-commerce-v1.sqlite (same raw data). Period: 1 Jan – 31 Dec 2025. Financials reconcile: gross = qty × unit_price, net = gross − discount, cost = qty × unit_cost, refund = net / qty × qty returned.

INTENTIONAL DATA-QUALITY ISSUES
- ${issues.dupSales.length} exact duplicate sales rows (double-loaded batch): ${issues.dupSales.slice(0, 12).join(", ")}, …
- sales_channel label variants (online, ONLINE, Web, "Online ", branch, In-store, BRANCH): ${issues.channelLabels} rows. Map to Online / Branch.
- Blank customer_id on ${issues.blankCustomer} branch cash sales (walk-in customers). Valid sales: keep them for revenue, exclude only from customer-level analysis.
- Blank payment_method: ${issues.blankPayment} rows.
- Product category variants: ${issues.categoryLabels.join(", ")}.
- Trailing spaces in branch_name for 2 branches (BR04, BR11).
- customers.csv: province in capitals for ${issues.provinceCase} rows; blank acquisition_channel for ${issues.blankAcq}.
- returns.csv needs validation against sales: ${issues.orphanReturns} returns point to sale_ids that don't exist; ${issues.overReturns} return more units than were sold; ${issues.earlyReturns} are dated before their sale.

REFERENCE FIGURES (clean data: duplicates removed, labels standardised)
- Net sales ${fmtR(t.net)} (gross ${fmtR(t.gross)}); cost ${fmtR(t.cost)}; gross profit ${fmtR(t.profit)} (${pct(t.margin)} margin); ${t.sales} transactions; average transaction value ${fmtR(t.atv)}.
- Returns: ${t.returns} returns, refunds ${fmtR(t.refunds)}; unit return rate ${pct(t.returnRate)}.
- Net sales by month:
${list(t.byMonth)}
- Net sales by region:
${list(t.byRegion)}
- Category net sales / gross margin / unit return rate:
${t.cat.map((c) => `- ${c.c}: ${fmtR(c.net)} / ${pct(c.margin)} / ${pct(c.returnRate)}`).join("\n")}
- Online share of net sales by quarter: ${t.channelByQ.map(([k, v]) => `Q${k} ${pct(v)}`).join(", ")}.
- Customer segments (net sales / average sale / customers): ${t.seg.map(([s, n, a, c]) => `${s} ${fmtR(n)} / ${fmtR(a)} / ${c}`).join("; ")}.
- Top 5 products by net sales:
${list(t.topProducts)}
- Weakest products: ${t.weakProducts.map(([n, v]) => `${n} (${fmtR(v)})`).join(", ")}.

DESIGNED PATTERNS (broad themes a strong submission may surface)
- Seasonality: weak January, Black Friday spike (24–30 Nov) and a December peak.
- Online grows steadily all year and dominates Black Friday (deeper online discounts).
- Western Cape branches grow through the year (H1 ${fmtR(t.wc[0])} → H2 ${fmtR(t.wc[1])}); Eastern Cape branches fall away in H2 (H1 ${fmtR(t.ec[0])} → H2 ${fmtR(t.ec[1])}).
- Mbombela (BR13) opened on 2 May 2025: no sales before then. Fair comparisons should account for it.
- Electronics brings the most revenue at the thinnest margin; Home & Living has the best margins.
- Fashion has the highest return rate (mostly "Wrong size"); online orders are returned more often than branch sales.
- Pulse Wireless Earbuds (P103): ${earbudsLine(t.earbuds)} of units returned, mostly "Defective": a product-quality issue.
- Premium customers are a minority but have much larger baskets; online customers come mainly from Social Media and Search.

COMMON ERRORS TO WATCH FOR
- Totals that include the duplicates (about ${issues.dupSales.length} transactions too many).
- Counting Online and online/Web as different channels.
- Return rates computed from returns that don't match a sale, or above 100% for a product.
- Comparing Mbombela's full-year total with branches open all year without noting it.
- Recommendations with no link to a finding.`;
}
const earbudsLine = (e) => `${pct(e.back / e.sold)} (${e.back} of ${e.sold})`;
