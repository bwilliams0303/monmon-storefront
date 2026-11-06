import { FamilyIcon, LeafIcon, MoonIcon, ShirtIcon } from "@/components/icons";

const BENEFITS = [
  { Icon: LeafIcon, label: "Silky-soft viscose from bamboo" },
  { Icon: FamilyIcon, label: "Made to match, baby to adult" },
  { Icon: ShirtIcon, label: "Quiet prints, small batches" },
  { Icon: MoonIcon, label: "Breathable for all-night comfort" },
] as const;

export function Benefits() {
  return (
    <section aria-label="Why Mon Mon" className="border-b border-line bg-linen">
      <ul className="container-page grid grid-cols-2 gap-x-4 gap-y-5 py-7 lg:grid-cols-4 lg:gap-x-8">
        {BENEFITS.map(({ Icon, label }) => (
          <li key={label} className="flex items-center gap-3 text-small text-moss">
            <Icon size={22} className="shrink-0 text-sage" />
            <span>{label}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
