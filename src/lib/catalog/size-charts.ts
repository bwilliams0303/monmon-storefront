/** Garment measurements for the size guide page and the product page pop-up. Cells are copy, written exactly as shown. */

export type SizeChartKey = "women" | "men" | "kids" | "baby" | "dog";

export type SizeCell = { in: string; cm: string };

export type SizeChart = {
  key: SizeChartKey;
  /** Tab and heading label. */
  label: string;
  /** Column headers after the measurement name (the sizes). */
  sizes: string[];
  rows: { name: string; cells: SizeCell[] }[];
  note: string;
};

/** Builds cells from "inches|cm" pairs so the tables below stay readable. */
function row(name: string, ...pairs: [string, string][]) {
  return { name, cells: pairs.map(([inches, cm]) => ({ in: inches, cm })) };
}

export const SIZE_CHARTS: Record<SizeChartKey, SizeChart> = {
  women: {
    key: "women",
    label: "Women",
    sizes: ["XS", "S", "M", "L", "XL"],
    rows: [
      row("Bust", ["37¾″", "96 cm"], ["39¼″", "100 cm"], ["41″", "104 cm"], ["43¼″", "110 cm"], ["45¾″", "116 cm"]),
      row("Top length", ["26″", "66 cm"], ["26½″", "67 cm"], ["26¾″", "68 cm"], ["27¼″", "69 cm"], ["28″", "71 cm"]),
      row("Sleeve length", ["24½″", "62 cm"], ["24¾″", "63 cm"], ["25¼″", "64 cm"], ["25¾″", "65.5 cm"], ["26½″", "67 cm"]),
      row("Waist (relaxed)", ["24¾″", "63 cm"], ["26¾″", "68 cm"], ["28¾″", "73 cm"], ["30¾″", "78 cm"], ["32¾″", "83 cm"]),
      row("Hip", ["41″", "104 cm"], ["42½″", "108 cm"], ["44″", "112 cm"], ["46½″", "118 cm"], ["48¾″", "124 cm"]),
      row("Pant length", ["39″", "99 cm"], ["39¼″", "100 cm"], ["39¾″", "101 cm"], ["40½″", "103 cm"], ["41″", "104 cm"]),
    ],
    note: "These are measurements of the pajamas themselves, not body measurements. Bust and hip are measured all the way around; the waist is elastic and measured relaxed. Runs a little big. Between sizes? Size down.",
  },
  men: {
    key: "men",
    label: "Men",
    sizes: ["S", "M", "L", "XL"],
    rows: [
      row("Chest", ["41″", "104 cm"], ["45″", "114 cm"], ["48¾″", "124 cm"], ["52¾″", "134 cm"]),
      row("Top length", ["28″", "71 cm"], ["28¼″", "72 cm"], ["29″", "73.5 cm"], ["29½″", "75 cm"]),
      row("Sleeve length", ["24½″", "62 cm"], ["25¼″", "64 cm"], ["25½″", "65 cm"], ["26″", "66 cm"]),
      row("Waist (relaxed)", ["29¼″", "74 cm"], ["30¾″", "78 cm"], ["32¼″", "82 cm"], ["33¾″", "86 cm"]),
      row("Hip", ["43¼″", "110 cm"], ["45¾″", "116 cm"], ["48¾″", "124 cm"], ["51¼″", "130 cm"]),
      row("Pant length", ["41¼″", "105 cm"], ["41¾″", "106 cm"], ["42½″", "108 cm"], ["43″", "109 cm"]),
    ],
    note: "These are measurements of the pajamas themselves, not body measurements. Chest and hip are measured all the way around; the waist is elastic and measured relaxed. Runs a little big. Between sizes? Size down.",
  },
  kids: {
    key: "kids",
    label: "Kids",
    sizes: ["2T", "3T", "4T", "5T"],
    rows: [
      row("Height", ["35–36½ in", "88–93 cm"], ["36½–39 in", "93–98 cm"], ["39–41½ in", "99–105 cm"], ["41½–44 in", "105–112 cm"]),
      row("Weight", ["29–31 lb", "13–14 kg"], ["31–33 lb", "14–15 kg"], ["33–37½ lb", "15–17 kg"], ["37½–42 lb", "17–19 kg"]),
      row("Chest", ["26″", "66 cm"], ["26¾″", "68 cm"], ["27½″", "70 cm"], ["29¼″", "74 cm"]),
      row("Top length", ["15″", "38 cm"], ["15½″", "39.5 cm"], ["16½″", "42 cm"], ["17¾″", "45 cm"]),
      row("Sleeve length", ["13¼″", "33.5 cm"], ["14″", "35.5 cm"], ["14¾″", "37.5 cm"], ["16″", "40.5 cm"]),
      row("Waist (relaxed)", ["16½″", "42 cm"], ["18″", "46 cm"], ["19¾″", "50 cm"], ["21¼″", "54 cm"]),
      row("Hip", ["26″", "66 cm"], ["29¼″", "74 cm"], ["31½″", "80 cm"], ["33″", "84 cm"]),
      row("Pant length", ["21¼″", "54 cm"], ["22¾″", "58 cm"], ["24½″", "62 cm"], ["26″", "66 cm"]),
    ],
    note: "Height and weight are a guide. The other measurements are of the pajamas themselves: chest and hip are measured all the way around, and the waist is elastic and measured relaxed. Our kids' sets are flame resistant and run a little big. Between sizes? Size down.",
  },
  baby: {
    key: "baby",
    label: "Baby",
    sizes: ["0–3M", "3–6M", "6–12M", "12–18M", "18–24M"],
    rows: [
      row("Height", ["18–24 in", "46–61 cm"], ["24–27 in", "61–69 cm"], ["27–30 in", "69–76 cm"], ["30–32 in", "76–81 cm"], ["32–34 in", "81–86 cm"]),
      row("Weight", ["6–12½ lb", "2.7–5.7 kg"], ["12½–17 lb", "5.7–7.5 kg"], ["17–25 lb", "7.5–11.1 kg"], ["25–28 lb", "11.1–12.5 kg"], ["28–30 lb", "12.5–13.6 kg"]),
    ],
    note: "Choose by your baby's height and weight. Rompers fit snugly for safety: choose your baby's true size and don't size up.",
  },
  dog: {
    key: "dog",
    label: "Dog Bandana",
    sizes: ["One size"],
    rows: [row("Long edge", ["30¾″", "78 cm"]), row("Short edges (each)", ["18½″", "47 cm"])],
    note: "One size, triangle tie bandana.",
  },
};

export const SIZE_CHART_LIST: SizeChart[] = [
  SIZE_CHARTS.women,
  SIZE_CHARTS.men,
  SIZE_CHARTS.kids,
  SIZE_CHARTS.baby,
  SIZE_CHARTS.dog,
];

export function isSizeChartKey(value: string): value is SizeChartKey {
  return value in SIZE_CHARTS;
}

/**
 * Which chart a product gets: the first audience collection (women, men, kids, baby, in that order)
 * among its collection slugs, then the dog bandana for a dog collection or a "bandana" slug.
 * Null means no size guide link.
 */
export function sizeChartFor(
  collectionSlugs: readonly string[],
  productSlug: string,
): SizeChartKey | null {
  for (const key of ["women", "men", "kids", "baby"] as const) {
    if (collectionSlugs.includes(key)) return key;
  }
  if (
    collectionSlugs.includes("dog") ||
    collectionSlugs.includes("dog-bandana") ||
    productSlug.includes("bandana")
  ) {
    return "dog";
  }
  return null;
}
