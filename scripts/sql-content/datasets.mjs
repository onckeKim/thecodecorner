// Synthetic training datasets (deterministic). Every value is generated from a fixed seed,
// so rebuilding produces byte-identical SQL and expected challenge results never drift.
// All names and figures are fictional; no real people, customers or companies.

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
const pick = (r, list) => list[Math.floor(r() * list.length)];
const between = (r, lo, hi) => lo + Math.floor(r() * (hi - lo + 1));
const isoDate = (d) => d.toISOString().slice(0, 10);
const addDays = (iso, n) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return isoDate(d); };

// ---------------------------------------------------------------------------------------
// Ubuntu Logistics v1: a fictional South African courier and freight company.
// ---------------------------------------------------------------------------------------
export function ubuntuLogistics() {
  const r = rng(20250101);
  const branches = [
    [1, "Johannesburg Hub", "Gauteng", "Inland"],
    [2, "Pretoria Depot", "Gauteng", "Inland"],
    [3, "Durban Port", "KwaZulu-Natal", "Coastal"],
    [4, "Pietermaritzburg Depot", "KwaZulu-Natal", "Inland"],
    [5, "Cape Town Harbour", "Western Cape", "Coastal"],
    [6, "Gqeberha Depot", "Eastern Cape", "Coastal"],
    [7, "Bloemfontein Depot", "Free State", "Inland"],
    [8, "Polokwane Depot", "Limpopo", "Northern"],
  ];
  const branchCity = { 1: "Johannesburg", 2: "Pretoria", 3: "Durban", 4: "Pietermaritzburg", 5: "Cape Town", 6: "Gqeberha", 7: "Bloemfontein", 8: "Polokwane" };
  const provinces = ["Gauteng", "KwaZulu-Natal", "Western Cape", "Eastern Cape", "Free State", "Limpopo", "Mpumalanga", "North West", "Northern Cape"];
  const industries = ["Retail", "Agriculture", "Mining", "Manufacturing", "Healthcare", "Construction"];
  const first = ["Baobab", "Karoo", "Protea", "Umoya", "Indlovu", "Kopano", "Sizwe", "Tswelopele", "Ilanga", "Marula", "Fynbos", "Amandla", "Thaba", "Lethabo", "Nandi", "Mvelo", "Khaya", "Zenzele", "Jabula", "Sebenza"];
  const second = ["Foods", "Agri", "Minerals", "Engineering", "Pharmacy", "Builders", "Textiles", "Traders", "Packaging", "Motors"];
  const usedNames = new Set();
  const customers = [];
  for (let id = 1; id <= 40; id++) {
    let name;
    do { name = `${pick(r, first)} ${pick(r, second)}`; } while (usedNames.has(name));
    usedNames.add(name);
    const signup = addDays("2023-01-01", between(r, 0, 900));
    customers.push([id, name, pick(r, industries), pick(r, provinces), signup]);
  }
  const noShipments = new Set([9, 18, 27, 36]); // customers who have never shipped (LEFT JOIN practice)
  const active = customers.filter((c) => !noShipments.has(c[0]));
  const destinations = ["Johannesburg", "Pretoria", "Durban", "Cape Town", "Gqeberha", "Bloemfontein", "Polokwane", "Mbombela", "Kimberley", "East London", "Rustenburg", "George"];
  const statuses = [["Delivered", 0.62], ["In transit", 0.14], ["Delayed", 0.14], ["Cancelled", 0.1]];
  const pickStatus = () => { let x = r(); for (const [s, p] of statuses) { if ((x -= p) <= 0) return s; } return "Delivered"; };
  const usedRevenue = new Set();
  const shipments = [];
  for (let i = 0; i < 300; i++) {
    const id = 1001 + i;
    const customer = pick(r, active)[0];
    const branch = i < 8 ? i + 1 : between(r, 1, 8); // every branch ships at least once
    const origin = branchCity[branch];
    let destination; do { destination = pick(r, destinations); } while (destination === origin);
    const shipDate = addDays("2025-01-01", between(r, 0, 180));
    const status = pickStatus();
    let delivery = null;
    if (status === "Delivered") delivery = addDays(shipDate, between(r, 1, 6));
    else if (status === "Delayed") delivery = r() < 0.5 ? addDays(shipDate, between(r, 8, 15)) : null; // some delayed still undelivered
    let revenue;
    do { revenue = Math.round((500 + r() * 24500) * 100) / 100; } while (usedRevenue.has(revenue));
    usedRevenue.add(revenue);
    const weight = Math.round((50 + r() * 4950) * 10) / 10;
    shipments.push([id, customer, branch, origin, destination, shipDate, delivery, status, revenue, weight]);
  }
  return {
    slug: "ubuntu-logistics",
    version: 1,
    name: "Ubuntu Logistics",
    description: "A fictional South African courier company: customers, branches and six months of shipments (January to June 2025). All data is synthetic.",
    tables: [
      {
        name: "customers",
        description: "Businesses that send shipments. Four customers have never shipped anything.",
        columns: [
          { name: "customer_id", type: "INTEGER", pk: true },
          { name: "customer_name", type: "TEXT" },
          { name: "industry", type: "TEXT" },
          { name: "province", type: "TEXT" },
          { name: "signup_date", type: "TEXT", note: "YYYY-MM-DD" },
        ],
        rows: customers,
      },
      {
        name: "branches",
        description: "Ubuntu Logistics branches that dispatch shipments.",
        columns: [
          { name: "branch_id", type: "INTEGER", pk: true },
          { name: "branch_name", type: "TEXT" },
          { name: "province", type: "TEXT" },
          { name: "region", type: "TEXT" },
        ],
        rows: branches,
      },
      {
        name: "shipments",
        description: "One row per shipment. delivery_date is NULL until a shipment is delivered.",
        columns: [
          { name: "shipment_id", type: "INTEGER", pk: true },
          { name: "customer_id", type: "INTEGER", references: "customers.customer_id" },
          { name: "branch_id", type: "INTEGER", references: "branches.branch_id" },
          { name: "origin", type: "TEXT" },
          { name: "destination", type: "TEXT" },
          { name: "shipment_date", type: "TEXT", note: "YYYY-MM-DD" },
          { name: "delivery_date", type: "TEXT", note: "YYYY-MM-DD, NULL if not delivered" },
          { name: "status", type: "TEXT", note: "Delivered, In transit, Delayed or Cancelled" },
          { name: "revenue", type: "REAL", note: "Rand" },
          { name: "weight_kg", type: "REAL" },
        ],
        rows: shipments,
      },
    ],
  };
}

// ---------------------------------------------------------------------------------------
// Mzansi Retail v1: a fictional South African retail chain (for later intermediate work).
// ---------------------------------------------------------------------------------------
export function mzansiRetail() {
  const r = rng(20250202);
  const branches = [
    [1, "Sandton City", "Johannesburg", "Gauteng"],
    [2, "Menlyn", "Pretoria", "Gauteng"],
    [3, "Gateway", "Durban", "KwaZulu-Natal"],
    [4, "Canal Walk", "Cape Town", "Western Cape"],
    [5, "Boardwalk", "Gqeberha", "Eastern Cape"],
    [6, "Mimosa", "Bloemfontein", "Free State"],
  ];
  const catalogue = [
    ["Rooibos Tea 80s", "Groceries", 54.99], ["Maize Meal 5kg", "Groceries", 79.99], ["Chakalaka 410g", "Groceries", 21.49],
    ["Biltong 250g", "Groceries", 119.0], ["Rusks 500g", "Groceries", 64.99], ["Peri-Peri Sauce", "Groceries", 39.99],
    ["Braai Tongs", "Home", 149.0], ["Enamel Mug", "Home", 89.0], ["Cotton Throw", "Home", 349.0], ["Scented Candle", "Home", 129.0],
    ["Running Shoes", "Clothing", 899.0], ["Rugby Jersey", "Clothing", 1099.0], ["Winter Beanie", "Clothing", 149.0], ["Denim Jacket", "Clothing", 749.0],
    ["Wireless Earbuds", "Electronics", 699.0], ["Power Bank 20000mAh", "Electronics", 499.0], ["Smart Plug", "Electronics", 299.0], ["Solar Lantern", "Electronics", 379.0],
    ["Sunscreen SPF50", "Health", 159.0], ["Vitamin C 60s", "Health", 119.0], ["Hand Cream", "Health", 74.99],
    ["Cricket Bat", "Sport", 1299.0], ["Yoga Mat", "Sport", 399.0], ["Water Bottle 1L", "Sport", 189.0], ["Soccer Ball", "Sport", 349.0],
  ];
  const products = catalogue.map(([n, c, p], i) => [i + 1, n, c, p]);
  const neverSold = new Set([10, 21]); // products with no sales
  const firstNames = ["Thandi", "Sipho", "Lerato", "Johan", "Ayesha", "Bongani", "Naledi", "Pieter", "Zanele", "Kagiso", "Fatima", "Themba", "Annelie", "Lwazi", "Refilwe", "Riaan", "Nomsa", "Tshepo", "Priya", "Mandla"];
  const lastInitials = "ABCDEFGHJKLMNPRSTVZ";
  const customers = [];
  for (let id = 1; id <= 60; id++) {
    customers.push([id, `${pick(r, firstNames)} ${pick(r, [...lastInitials])}.`, pick(r, ["Johannesburg", "Pretoria", "Durban", "Cape Town", "Gqeberha", "Bloemfontein"]), addDays("2022-06-01", between(r, 0, 1000))]);
  }
  const payments = ["Card", "Cash", "EFT", "SnapScan"];
  const sales = [];
  const items = [];
  let itemId = 1;
  const sellable = products.filter((p) => !neverSold.has(p[0]));
  for (let i = 0; i < 200; i++) {
    const saleId = 5001 + i;
    const customer = r() < 0.15 ? null : between(r, 1, 60); // walk-in sales have no customer
    sales.push([saleId, customer, between(r, 1, 6), addDays("2025-01-01", between(r, 0, 180)), pick(r, payments)]);
    const lines = between(r, 1, 4);
    const chosen = new Set();
    for (let l = 0; l < lines; l++) {
      const p = pick(r, sellable);
      if (chosen.has(p[0])) continue;
      chosen.add(p[0]);
      items.push([itemId++, saleId, p[0], between(r, 1, 5), p[3]]);
    }
  }
  return {
    slug: "mzansi-retail",
    version: 1,
    name: "Mzansi Retail",
    description: "A fictional South African retail chain: customers, products, stores and six months of sales. All data is synthetic.",
    tables: [
      { name: "customers", description: "Loyalty-card customers (fictional).", columns: [
        { name: "customer_id", type: "INTEGER", pk: true }, { name: "customer_name", type: "TEXT" }, { name: "city", type: "TEXT" }, { name: "joined_date", type: "TEXT", note: "YYYY-MM-DD" },
      ], rows: customers },
      { name: "products", description: "Products on sale. Two products have never been sold.", columns: [
        { name: "product_id", type: "INTEGER", pk: true }, { name: "product_name", type: "TEXT" }, { name: "category", type: "TEXT" }, { name: "unit_price", type: "REAL", note: "Rand" },
      ], rows: products },
      { name: "branches", description: "Stores.", columns: [
        { name: "branch_id", type: "INTEGER", pk: true }, { name: "branch_name", type: "TEXT" }, { name: "city", type: "TEXT" }, { name: "province", type: "TEXT" },
      ], rows: branches },
      { name: "sales", description: "One row per till transaction. customer_id is NULL for walk-in customers.", columns: [
        { name: "sale_id", type: "INTEGER", pk: true }, { name: "customer_id", type: "INTEGER", references: "customers.customer_id" },
        { name: "branch_id", type: "INTEGER", references: "branches.branch_id" }, { name: "sale_date", type: "TEXT", note: "YYYY-MM-DD" }, { name: "payment_method", type: "TEXT" },
      ], rows: sales },
      { name: "sale_items", description: "Products in each sale.", columns: [
        { name: "sale_item_id", type: "INTEGER", pk: true }, { name: "sale_id", type: "INTEGER", references: "sales.sale_id" },
        { name: "product_id", type: "INTEGER", references: "products.product_id" }, { name: "quantity", type: "INTEGER" }, { name: "unit_price", type: "REAL", note: "Rand" },
      ], rows: items },
    ],
  };
}

const lit = (v) => (v === null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

/** CREATE + INSERT script for a dataset (SQLite). */
export function toSql(ds) {
  const out = [`-- ${ds.name} v${ds.version}: synthetic training data generated by scripts/build-sql-content.mjs. Do not edit by hand.`];
  for (const t of ds.tables) {
    const cols = t.columns.map((c) => `  ${c.name} ${c.type}${c.pk ? " PRIMARY KEY" : ""}${c.references ? ` REFERENCES ${c.references.replace(".", "(")})` : ""}`);
    out.push(`CREATE TABLE ${t.name} (\n${cols.join(",\n")}\n);`);
  }
  for (const t of ds.tables) {
    for (let i = 0; i < t.rows.length; i += 100) {
      const chunk = t.rows.slice(i, i + 100).map((row) => `(${row.map(lit).join(", ")})`);
      out.push(`INSERT INTO ${t.name} VALUES\n${chunk.join(",\n")};`);
    }
  }
  return out.join("\n\n") + "\n";
}

/** Learner-facing schema metadata (stored in sql_datasets.schema). */
export function toSchema(ds) {
  return {
    tables: ds.tables.map((t) => ({
      name: t.name,
      description: t.description,
      row_count: t.rows.length,
      columns: t.columns.map((c) => ({ name: c.name, type: c.type, ...(c.pk ? { primary_key: true } : {}), ...(c.references ? { references: c.references } : {}), ...(c.note ? { note: c.note } : {}) })),
    })),
  };
}

export const DATASETS = [ubuntuLogistics, mzansiRetail];
