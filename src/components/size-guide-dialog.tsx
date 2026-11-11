"use client";

import Link from "next/link";
import { useRef } from "react";
import { SIZE_CHARTS, type SizeChartKey } from "@/lib/catalog/size-charts";
import { SizeChart } from "./size-chart";

/** "Size guide" link that opens the product's chart in a native modal dialog. */
export function SizeGuideDialog({ chartKey }: { chartKey: SizeChartKey }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const chart = SIZE_CHARTS[chartKey];

  return (
    <>
      <button
        type="button"
        onClick={() => dialogRef.current?.showModal()}
        // Lifted onto the legend's line (the legend straddles the top edge of the fieldset).
        className="absolute -top-[30px] right-0 inline-flex min-h-11 items-center text-small text-olive underline underline-offset-4 hover:text-olive-deep"
      >
        Size guide
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="size-guide-title"
        // A click on the backdrop lands on the dialog element itself, not on its content.
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
        className="m-auto w-[min(44rem,calc(100vw-2rem))] max-w-none rounded-lg bg-warm-white p-0 text-moss backdrop:bg-black/40"
      >
        <div className="max-h-[calc(100svh-2rem)] overflow-y-auto p-5 sm:p-8">
          <div className="flex items-start justify-between gap-4">
            <h2 id="size-guide-title" className="heading-serif text-h3">
              Size guide: {chart.label}
            </h2>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="btn-secondary shrink-0"
            >
              Close
            </button>
          </div>
          <div className="mt-6">
            <SizeChart chart={chart} />
          </div>
          <p className="mt-6 text-small">
            <Link href="/help/size-guide" className="text-olive underline underline-offset-4 hover:text-olive-deep">
              See the full size guide
            </Link>
          </p>
        </div>
      </dialog>
    </>
  );
}
