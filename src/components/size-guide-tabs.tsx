"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { SIZE_CHART_LIST, isSizeChartKey, type SizeChartKey } from "@/lib/catalog/size-charts";
import { SizeChart } from "./size-chart";

/** Tabs on wider screens, a select on phones; both drive the same chart. */
export function SizeGuideTabs() {
  const [active, setActive] = useState<SizeChartKey>("women");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Open the tab named in the URL hash (#men) after load.
  useEffect(() => {
    const fromHash = window.location.hash.slice(1);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the URL, which the server can't see
    if (isSizeChartKey(fromHash)) setActive(fromHash);
  }, []);

  function choose(key: SizeChartKey) {
    setActive(key);
    window.history.replaceState(null, "", `#${key}`);
  }

  function onKeyDown(e: KeyboardEvent, index: number) {
    const last = SIZE_CHART_LIST.length - 1;
    let next: number;
    if (e.key === "ArrowRight") next = index === last ? 0 : index + 1;
    else if (e.key === "ArrowLeft") next = index === 0 ? last : index - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = last;
    else return;
    e.preventDefault();
    choose(SIZE_CHART_LIST[next].key);
    tabRefs.current[next]?.focus();
  }

  const chart = SIZE_CHART_LIST.find((c) => c.key === active) ?? SIZE_CHART_LIST[0];

  return (
    <div>
      <div className="sm:hidden">
        <label htmlFor="size-guide-select" className="label-caps block">
          Choose a size chart
        </label>
        <select
          id="size-guide-select"
          value={active}
          onChange={(e) => choose(e.target.value as SizeChartKey)}
          className="input mt-3 w-full"
        >
          {SIZE_CHART_LIST.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        </select>
      </div>

      <div role="tablist" aria-label="Size charts" className="hidden gap-2 border-b border-line sm:flex">
        {SIZE_CHART_LIST.map((c, i) => {
          const selected = c.key === active;
          return (
            <button
              key={c.key}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`size-tab-${c.key}`}
              aria-selected={selected}
              aria-controls="size-panel"
              tabIndex={selected ? 0 : -1}
              onClick={() => choose(c.key)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={`-mb-px min-h-11 border-b-2 px-4 text-[13px] uppercase tracking-[0.12em] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-olive ${
                selected ? "border-olive text-olive" : "border-transparent text-stone hover:text-moss"
              }`}
            >
              {c.label}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id="size-panel"
        aria-labelledby={`size-tab-${active}`}
        tabIndex={0}
        className="mt-6 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-olive"
      >
        <SizeChart chart={chart} />
      </div>
    </div>
  );
}
