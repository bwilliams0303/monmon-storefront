import type { SizeChart as SizeChartData } from "@/lib/catalog/size-charts";

/** One size chart as a table: inches on top, centimeters under them. Scrolls sideways inside its box. */
export function SizeChart({ chart }: { chart: SizeChartData }) {
  return (
    <div>
      <div className="overflow-x-auto rounded border border-line">
        <table className="w-full border-collapse text-left text-small">
          <caption className="sr-only">{chart.label} size chart, garment measurements</caption>
          <thead>
            <tr className="border-b border-line">
              <th scope="col" className="sticky left-0 bg-warm-white px-4 py-3 label-caps font-normal">
                Size
              </th>
              {chart.sizes.map((size) => (
                <th key={size} scope="col" className="whitespace-nowrap px-4 py-3 label-caps font-normal">
                  {size}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {chart.rows.map((row) => (
              <tr key={row.name} className="border-b border-line last:border-b-0">
                <th scope="row" className="sticky left-0 whitespace-nowrap bg-warm-white px-4 py-3 font-medium text-moss">
                  {row.name}
                </th>
                {row.cells.map((cell, i) => (
                  <td key={chart.sizes[i]} className="whitespace-nowrap px-4 py-3 align-top text-moss">
                    <span className="block">{cell.in}</span>
                    <span className="block text-small text-stone">{cell.cm}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-small text-stone sm:hidden">Swipe for more sizes.</p>
      <p className="mt-4 text-small text-stone">{chart.note}</p>
    </div>
  );
}
