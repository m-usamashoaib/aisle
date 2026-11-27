// The demo store's catalog. Juniper & Co. is fictional.
// Plain data with no server imports, so tests and the UI can share it.

export type Category = "Jackets" | "Tops" | "Bottoms" | "Knitwear" | "Accessories";

export type Product = {
  id: string;
  name: string;
  category: Category;
  price: number; // USD
  description: string;
  tags: string[];
  colors: string[];
  sizes: string[];
  /** Final-sale items can't be returned or exchanged. */
  finalSale?: boolean;
  /** Starting stock per variant, keyed by variantKey(color, size). Missing keys default to 6. */
  stock?: Record<string, number>;
};

export const STORE_NAME = "Juniper & Co.";

export const variantKey = (productId: string, color: string, size: string) => `${productId}|${color}|${size}`;

const APPAREL = ["XS", "S", "M", "L", "XL"];
const ONE = ["One size"];

export const CATALOG: Product[] = [
  {
    id: "ridge-rain-jacket",
    name: "Ridge Rain Jacket",
    category: "Jackets",
    price: 118,
    description: "Fully waterproof 2.5-layer shell with taped seams, an adjustable hood and pit zips. Packs into its own pocket.",
    tags: ["waterproof", "rain", "hiking", "packable", "lightweight", "shell", "outdoor"],
    colors: ["Olive", "Black", "Rust"],
    sizes: APPAREL,
    stock: { "Olive|M": 0, "Olive|L": 2, "Rust|S": 0 },
  },
  {
    id: "summit-down-parka",
    name: "Summit Down Parka",
    category: "Jackets",
    price: 245,
    description: "Warm 650-fill responsibly sourced down parka with a water-resistant face fabric and a fleece-lined hood.",
    tags: ["warm", "winter", "down", "insulated", "water-resistant", "cold weather"],
    colors: ["Black", "Navy"],
    sizes: APPAREL,
    stock: { "Navy|XL": 0 },
  },
  {
    id: "harbor-hoodie",
    name: "Harbor Hoodie",
    category: "Tops",
    price: 64,
    description: "Heavyweight brushed-cotton hoodie with a double-layer hood and a relaxed fit.",
    tags: ["cotton", "casual", "hoodie", "relaxed fit", "everyday"],
    colors: ["Navy", "Heather Grey", "Forest"],
    sizes: APPAREL,
    stock: { "Navy|M": 4, "Navy|S": 0, "Forest|L": 1 },
  },
  {
    id: "linen-camp-shirt",
    name: "Linen Camp Shirt",
    category: "Tops",
    price: 58,
    description: "Breathable 100% linen short-sleeve shirt with a camp collar. Made for hot days.",
    tags: ["linen", "summer", "breathable", "short sleeve", "lightweight"],
    colors: ["White", "Sand", "Sage"],
    sizes: APPAREL,
  },
  {
    id: "everyday-tee",
    name: "Everyday Organic Tee",
    category: "Tops",
    price: 28,
    description: "Mid-weight organic cotton crew-neck tee that holds its shape wash after wash.",
    tags: ["organic", "cotton", "basics", "tee", "t-shirt", "everyday"],
    colors: ["White", "Black", "Navy", "Olive"],
    sizes: APPAREL,
  },
  {
    id: "clearance-graphic-tee",
    name: "Mountain Graphic Tee (Clearance)",
    category: "Tops",
    price: 15,
    description: "Last-season graphic tee in soft cotton. Clearance item: final sale.",
    tags: ["graphic", "tee", "t-shirt", "sale", "clearance"],
    colors: ["Charcoal"],
    sizes: APPAREL,
    finalSale: true,
  },
  {
    id: "field-chinos",
    name: "Field Chinos",
    category: "Bottoms",
    price: 72,
    description: "Stretch cotton-twill chinos with a tapered leg and a gusseted crotch for easy movement.",
    tags: ["chinos", "trousers", "pants", "stretch", "smart casual"],
    colors: ["Khaki", "Navy", "Olive"],
    sizes: ["28", "30", "32", "34", "36"],
  },
  {
    id: "trail-shorts",
    name: "Trail Shorts",
    category: "Bottoms",
    price: 48,
    description: "Quick-dry ripstop shorts with a zip pocket and a 7-inch inseam.",
    tags: ["shorts", "quick-dry", "hiking", "summer", "running", "outdoor"],
    colors: ["Black", "Stone"],
    sizes: APPAREL,
  },
  {
    id: "merino-crew-sweater",
    name: "Merino Crew Sweater",
    category: "Knitwear",
    price: 96,
    description: "Fine-gauge extra-fine merino sweater: warm, breathable and naturally odour-resistant.",
    tags: ["merino", "wool", "sweater", "jumper", "warm", "knit"],
    colors: ["Oatmeal", "Navy", "Burgundy"],
    sizes: APPAREL,
    stock: { "Burgundy|M": 0 },
  },
  {
    id: "merino-beanie",
    name: "Merino Beanie",
    category: "Accessories",
    price: 30,
    description: "Rib-knit merino wool beanie with a fold-over cuff.",
    tags: ["beanie", "hat", "merino", "wool", "winter", "warm"],
    colors: ["Charcoal", "Mustard", "Navy"],
    sizes: ONE,
  },
  {
    id: "trail-socks-3pack",
    name: "Trail Socks (3-pack)",
    category: "Accessories",
    price: 24,
    description: "Cushioned merino-blend hiking socks with arch support. Three pairs.",
    tags: ["socks", "hiking", "merino", "cushioned", "outdoor"],
    colors: ["Assorted"],
    sizes: ["S", "M", "L"],
  },
  {
    id: "canvas-tote",
    name: "Waxed Canvas Tote",
    category: "Accessories",
    price: 54,
    description: "Water-resistant waxed canvas tote with leather handles and an inside zip pocket.",
    tags: ["bag", "tote", "water-resistant", "canvas", "gift"],
    colors: ["Tan", "Black"],
    sizes: ONE,
  },
  {
    id: "packable-daypack",
    name: "Packable Daypack 18L",
    category: "Accessories",
    price: 42,
    description: "Ultralight 18-litre daypack that folds into its own pocket. Water-resistant coating.",
    tags: ["backpack", "bag", "packable", "travel", "hiking", "lightweight", "water-resistant"],
    colors: ["Black", "Rust"],
    sizes: ONE,
  },
];

export function findProduct(id: string): Product | undefined {
  return CATALOG.find((p) => p.id === id);
}

/** Starting stock for every variant, before any orders or exchanges in a visitor's sandbox. */
export function initialStock(): Record<string, number> {
  const stock: Record<string, number> = {};
  for (const p of CATALOG) {
    for (const color of p.colors) {
      for (const size of p.sizes) stock[variantKey(p.id, color, size)] = p.stock?.[`${color}|${size}`] ?? 6;
    }
  }
  return stock;
}
