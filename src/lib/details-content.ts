/**
 * Everything the /details page says. It lives here, apart from the layout, so a test can read every
 * word (details-content.test.ts) and check it against the style guide: how it feels, never a
 * medical, temperature, environmental or "luxury" claim, and no spec we haven't been given.
 *
 * Facts used: adult and baby sets are viscose from bamboo, kids' sets are flame-resistant fabric,
 * baby rompers fit snugly (all from /help/fabric-care and audience-content.ts). Nothing here gives
 * a fibre percentage, weight, certification or where it's made; the owner hasn't supplied them.
 */
export const DETAILS_COPY = {
  title: "In the details",
  description:
    "How our viscose from bamboo feels next to cotton and synthetics, plus the scalloped and notch collars and the zip rompers.",
  hero: {
    eyebrow: "In the details",
    headline: "Softer, the whole way through.",
  },
  fabric: {
    heading: "Viscose from bamboo",
    intro: "Viscose from bamboo is a type of rayon, spun from bamboo cellulose into a soft, smooth fabric.",
    feels: ["Silky-soft against the skin.", "Smooth, with a fluid drape.", "Breathable through the night."],
    careLink: "Fabric & care",
    compare: {
      heading: "Next to cotton and synthetics",
      intro: "A quiet look at how each one feels.",
      rows: ["Against the skin", "Breathability"],
      columns: [
        {
          name: "Viscose from bamboo",
          values: ["Silky-soft and smooth, with a fluid drape.", "Breathable through the night."],
        },
        {
          name: "Cotton",
          values: ["A familiar classic. Crisper, with a little more texture.", "Breathable."],
        },
        {
          name: "Synthetics",
          values: ["Like polyester, they can be durable. Often slicker against the skin.", "Often less breathable."],
        },
      ],
    },
    scope:
      "Our adult and baby sets are viscose from bamboo. Kids' sets are made from flame-resistant fabric, as children's sleepwear requires.",
  },
  collar: {
    heading: "Collars, made to match",
    items: [
      { label: "For her and the girls", text: "A scalloped collar, softly curved." },
      { label: "For him", text: "A classic notch collar." },
    ],
  },
  romper: {
    heading: "Made for easy night changes",
    text: "Zip rompers for the littlest ones, so the middle-of-the-night change stays simple.",
    fit: "Rompers fit snugly. Choose your baby's true size.",
    fitLink: "Size guide",
  },
  close: {
    heading: "The whole family, in one print.",
    button: "Shop Now",
  },
} as const;
