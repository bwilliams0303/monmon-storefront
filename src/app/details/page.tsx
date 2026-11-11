import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { BrandPhoto } from "@/components/brand-photo";
import type { BrandPhotoName } from "@/lib/brand-photos";
import { DETAILS_COPY as copy } from "@/lib/details-content";
import { DEFAULT_SHARE_IMAGES } from "@/lib/share-image";

export const metadata: Metadata = {
  title: copy.title,
  description: copy.description,
  alternates: { canonical: "/details" },
  openGraph: { title: copy.title, description: copy.description, url: "/details", ...DEFAULT_SHARE_IMAGES },
};

/** Same sizes as the home print names, one step down so a sentence-length heading fits half the page. */
const HEADING = "font-display text-[clamp(2.5rem,1rem+5vw,5.5rem)] font-medium leading-[1] tracking-[-0.01em]";

type Tone = {
  band: string;
  heading: string;
  body: string;
  muted: string;
  link: string;
  ring: string;
};

// Night to morning, like the home page: each band is lighter than the one before.
const OLIVE: Tone = {
  band: "bg-olive text-on-olive",
  heading: "text-on-olive",
  body: "text-on-olive",
  muted: "text-on-olive-muted",
  link: "text-on-olive hover:text-on-olive-muted",
  ring: "focus-visible:outline-on-olive",
};
const LINEN: Tone = {
  band: "bg-linen",
  heading: "text-olive",
  body: "text-moss",
  muted: "text-stone",
  link: "",
  ring: "",
};
const WARM_WHITE: Tone = { ...LINEN, band: "bg-warm-white" };

/** A full-width band: words on one side, a photo on the other (the same grid as the home print bands). */
function Band({
  id,
  tone,
  photo,
  imageFirst,
  children,
  after,
}: {
  id: string;
  tone: Tone;
  photo: BrandPhotoName;
  imageFirst: boolean;
  children: ReactNode;
  /** Full-width content under the photo row. */
  after?: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className={tone.band}>
      <div className="container-page grid items-center gap-10 py-16 lg:grid-cols-2 lg:gap-20 lg:py-24">
        <div className={imageFirst ? "lg:order-2" : ""}>{children}</div>
        <BrandPhoto
          name={photo}
          sizes="(min-width: 1280px) 600px, (min-width: 1024px) 45vw, 100vw"
          className={`aspect-[4/5] lg:aspect-square ${imageFirst ? "lg:order-1" : ""}`}
        />
      </div>
      {after}
    </section>
  );
}

export default function DetailsPage() {
  const { hero, fabric, collar, romper, close } = copy;

  return (
    <>
      {/* Night: the Olive Deep opening, like the home hero without the lemon. */}
      <section aria-labelledby="details-heading" className="bg-olive-deep text-warm-white">
        <div className="container-page pb-20 pt-16 sm:pb-28 sm:pt-24 lg:pb-36 lg:pt-32">
          <p className="label-caps text-on-olive-muted">{hero.eyebrow}</p>
          <h1
            id="details-heading"
            className="mt-6 font-display text-[clamp(3.5rem,1.5rem+7.6vw,7.5rem)] font-medium leading-[0.96] tracking-[-0.01em] lg:max-w-[10.5em]"
          >
            {hero.headline}
          </h1>
        </div>
      </section>

      <Band
        id="fabric"
        tone={OLIVE}
        photo="detailFabric"
        imageFirst={false}
        after={
          <div className="container-page pb-16 lg:pb-24">
            <div className="border-t border-olive-deep pt-12 lg:pt-16">
              <h3 className="font-display text-[clamp(1.75rem,1rem+2.4vw,3rem)] font-medium leading-[1.05] text-on-olive">
                {fabric.compare.heading}
              </h3>
              <p className="mt-3 text-lead text-on-olive-muted">{fabric.compare.intro}</p>
              <ul className="mt-8 grid gap-4 md:grid-cols-3 md:gap-6">
                {fabric.compare.columns.map((column, i) => (
                  <li
                    key={column.name}
                    className={`p-6 sm:p-8 ${i === 0 ? "bg-olive-deep" : "border border-on-olive-line"}`}
                  >
                    <h4 className="font-display text-[1.75rem] font-medium leading-[1.1] text-on-olive">
                      {column.name}
                    </h4>
                    <dl className="mt-6 space-y-5">
                      {fabric.compare.rows.map((row, r) => (
                        <div key={row}>
                          <dt className="label-caps text-on-olive-muted">{row}</dt>
                          <dd className="mt-1.5 text-body text-on-olive">{column.values[r]}</dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        }
      >
        <h2 id="fabric-heading" className={`${HEADING} ${OLIVE.heading}`}>
          {fabric.heading}
        </h2>
        <p className={`mt-6 max-w-[30em] text-lead ${OLIVE.body}`}>{fabric.intro}</p>
        <ul className="mt-8 max-w-[30em]">
          {fabric.feels.map((line) => (
            <li
              key={line}
              className="border-t border-olive-deep py-4 font-display text-[1.625rem] font-medium leading-[1.2] text-on-olive last:border-b sm:text-[1.875rem]"
            >
              {line}
            </li>
          ))}
        </ul>
        <Link
          href="/help/fabric-care"
          className={`link-caps mt-6 inline-flex min-h-11 items-center ${OLIVE.link} ${OLIVE.ring}`}
        >
          {fabric.careLink}
        </Link>
      </Band>

      <Band id="collar" tone={LINEN} photo="detailCollar" imageFirst>
        <h2 id="collar-heading" className={`${HEADING} ${LINEN.heading}`}>
          {collar.heading}
        </h2>
        <ul className="mt-8 max-w-[30em]">
          {collar.items.map((item) => (
            <li key={item.label} className="border-t border-line-strong py-5 last:border-b">
              <p className="label-caps">{item.label}</p>
              <p className="mt-2 font-display text-[1.625rem] font-medium leading-[1.2] text-olive sm:text-[1.875rem]">
                {item.text}
              </p>
            </li>
          ))}
        </ul>
      </Band>

      <Band id="romper" tone={WARM_WHITE} photo="detailRomper" imageFirst={false}>
        <h2 id="romper-heading" className={`${HEADING} ${WARM_WHITE.heading}`}>
          {romper.heading}
        </h2>
        <p className={`mt-6 max-w-[30em] text-lead ${WARM_WHITE.body}`}>{romper.text}</p>
        <p className={`mt-4 max-w-[30em] text-body ${WARM_WHITE.muted}`}>
          {romper.fit}{" "}
          <Link href="/help/size-guide" className="link-inline">
            {romper.fitLink}
          </Link>
        </p>
        <p className={`mt-2 max-w-[30em] text-body ${WARM_WHITE.muted}`}>{romper.kids}</p>
      </Band>

      {/* Morning: the last line and one button. */}
      <section aria-labelledby="details-close-heading" className="border-t border-line bg-warm-white py-16 sm:py-28">
        <div className="container-page flex flex-col items-start gap-8 sm:items-center sm:text-center">
          <h2
            id="details-close-heading"
            className="heading-serif text-[clamp(2.5rem,1rem+5.6vw,5.5rem)] leading-[1.02] sm:max-w-[14em]"
          >
            {close.heading}
          </h2>
          <Link href="/collections/all" className="btn-primary btn-xl">
            {close.button}
          </Link>
        </div>
      </section>
    </>
  );
}
