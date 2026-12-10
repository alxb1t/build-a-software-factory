export type Category = "pies" | "street" | "sweets" | "drinks" | "salads";

export type Dish = {
  id: string;
  category: Category;
  name: string;
  greekName: string;
  description: string;
  /** Price in euro cents. Ignored when priceOnRequest is true. */
  priceCents: number;
  /** Price before the discount, in cents. Set together with discountLabel. */
  oldPriceCents?: number;
  discountLabel?: string; // e.g. "−20%"
  priceOnRequest?: boolean;
  outOfStock?: boolean;
  portion: string;
  rating: number;
  reviews: number;
  /** The photo's path under public/. Leave undefined to show the no-photo fallback. */
  photo?: string;
  /** Position in the "Recommended" sort. */
  rank: number;
};

export const CATEGORIES: { id: Category | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "pies", label: "Pies" },
  { id: "street", label: "Street food" },
  { id: "sweets", label: "Sweets" },
  { id: "drinks", label: "Drinks" },
  { id: "salads", label: "Salads" },
];

// Every dish has its photo in public/photos, named by its id: Pexels photos, credited in public/photos/CREDITS.md.
// A dish without a photo shows the no-photo fallback.
const photo = (id: string) => `/photos/${id}.jpg`;

export const DISHES: Dish[] = [
  { id: "bougatsa-cream", photo: photo("bougatsa-cream"), rank: 1, category: "pies", name: "Bougatsa with cream", greekName: "Μπουγάτσα με κρέμα", description: "Custard, crisp phyllo, cinnamon", priceCents: 320, portion: "1 piece", rating: 4.9, reviews: 412 },
  { id: "gyros-pita", photo: photo("gyros-pita"), rank: 2, category: "street", name: "Gyros pita", greekName: "Γύρος πίτα", description: "Pork, tzatziki, fries, tomato", priceCents: 390, portion: "1 pita", rating: 4.8, reviews: 534 },
  { id: "koulouri", photo: photo("koulouri"), rank: 3, category: "street", name: "Koulouri", greekName: "Κουλούρι", description: "Sesame ring, baked at dawn", priceCents: 120, portion: "1 piece", rating: 4.5, reviews: 640 },
  { id: "trigona", photo: photo("trigona"), rank: 4, category: "sweets", name: "Trigona Panoramatos", greekName: "Τρίγωνα Πανοράματος", description: "Phyllo cones, cool custard", priceCents: 280, portion: "2 pieces", rating: 4.9, reviews: 377 },
  { id: "frappe", photo: photo("frappe"), rank: 5, category: "drinks", name: "Frappé", greekName: "Φραπέ", description: "Whipped iced coffee", priceCents: 250, portion: "400 ml", rating: 4.6, reviews: 488 },
  { id: "spanakopita", photo: photo("spanakopita"), rank: 6, category: "pies", name: "Spanakopita", greekName: "Σπανακόπιτα", description: "Spinach, feta and dill", priceCents: 280, oldPriceCents: 350, discountLabel: "−20%", portion: "1 piece", rating: 4.6, reviews: 198 },
  { id: "souvlaki-pita", photo: photo("souvlaki-pita"), rank: 7, category: "street", name: "Souvlaki pita", greekName: "Σουβλάκι πίτα", description: "Chicken skewer, tzatziki, onion", priceCents: 370, portion: "1 pita", rating: 4.6, reviews: 301 },
  { id: "bougatsa-cheese", photo: photo("bougatsa-cheese"), rank: 8, category: "pies", name: "Bougatsa with cheese", greekName: "Μπουγάτσα με τυρί", description: "Feta in buttery phyllo", priceCents: 320, portion: "1 piece", rating: 4.7, reviews: 286 },
  { id: "freddo", photo: photo("freddo"), rank: 9, category: "drinks", name: "Freddo espresso", greekName: "Φρέντο εσπρέσο", description: "Double espresso over ice", priceCents: 280, portion: "350 ml", rating: 4.7, reviews: 356 },
  { id: "loukoumades", photo: photo("loukoumades"), rank: 10, category: "sweets", name: "Loukoumades", greekName: "Λουκουμάδες", description: "Honey puffs with walnuts", priceCents: 450, portion: "12 pieces", rating: 4.7, reviews: 251, outOfStock: true },
  { id: "greek-salad", photo: photo("greek-salad"), rank: 11, category: "salads", name: "Greek salad", greekName: "Χωριάτικη", description: "Tomato, cucumber, feta, olives", priceCents: 850, portion: "1 bowl", rating: 4.6, reviews: 229 },
  { id: "galaktoboureko", photo: photo("galaktoboureko"), rank: 12, category: "sweets", name: "Galaktoboureko", greekName: "Γαλακτομπούρεκο", description: "Custard pie in syrup", priceCents: 380, portion: "1 piece", rating: 4.6, reviews: 182 },
  { id: "tyropita", photo: photo("tyropita"), rank: 13, category: "pies", name: "Tyropita", greekName: "Τυρόπιτα", description: "Golden, flaky cheese pie", priceCents: 280, portion: "1 piece", rating: 4.4, reviews: 164 },
  { id: "kalamaki", photo: photo("kalamaki"), rank: 14, category: "street", name: "Kalamaki", greekName: "Καλαμάκι", description: "Pork skewers, lemon, oregano", priceCents: 260, portion: "2 pieces", rating: 4.5, reviews: 147 },
  { id: "baklava", photo: photo("baklava"), rank: 15, category: "sweets", name: "Baklava", greekName: "Μπακλαβάς", description: "Walnuts, pistachio, honey", priceCents: 340, portion: "2 pieces", rating: 4.4, reviews: 140 },
  { id: "dakos", photo: photo("dakos"), rank: 16, category: "salads", name: "Dakos", greekName: "Ντάκος", description: "Barley rusk, tomato, feta", priceCents: 650, portion: "1 plate", rating: 4.4, reviews: 112 },
  { id: "mountain-tea", photo: photo("mountain-tea"), rank: 17, category: "drinks", name: "Mountain tea", greekName: "Τσάι του βουνού", description: "Sideritis with Greek honey", priceCents: 220, portion: "350 ml", rating: 4.3, reviews: 77 },
  { id: "kourou", photo: photo("kourou"), rank: 18, category: "pies", name: "Kourou pie", greekName: "Κουρού", description: "Olive-oil pastry with feta", priceCents: 260, portion: "1 piece", rating: 4.2, reviews: 73 },
  { id: "bifteki", photo: photo("bifteki"), rank: 19, category: "street", name: "Bifteki", greekName: "Μπιφτέκι", description: "Chargrilled beef patty", priceCents: 650, portion: "250 g", rating: 4.3, reviews: 88 },
  { id: "tsipouro", photo: photo("tsipouro"), rank: 20, category: "drinks", name: "Tsipouro", greekName: "Τσίπουρο", description: "Grape spirit, served cold", priceCents: 0, priceOnRequest: true, portion: "200 ml", rating: 4.5, reviews: 95 },
  { id: "revani", photo: photo("revani"), rank: 21, category: "sweets", name: "Revani", greekName: "Ρεβανί", description: "Semolina cake, orange syrup", priceCents: 300, portion: "1 piece", rating: 4.0, reviews: 59 },
  { id: "loukaniko", photo: photo("loukaniko"), rank: 22, category: "street", name: "Loukaniko", greekName: "Λουκάνικο", description: "Village sausage with leek", priceCents: 590, portion: "250 g", rating: 4.1, reviews: 64 },
  { id: "politiki", photo: photo("politiki"), rank: 23, category: "salads", name: "Politiki", greekName: "Πολίτικη", description: "Cabbage, carrot, vinegar", priceCents: 450, portion: "1 bowl", rating: 3.8, reviews: 52 },
  { id: "soumada", photo: photo("soumada"), rank: 24, category: "drinks", name: "Soumada", greekName: "Σουμάδα", description: "Chilled almond drink", priceCents: 300, portion: "330 ml", rating: 3.9, reviews: 41 },
];
