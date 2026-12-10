import type { LandingThemeConfig } from "@/lib/landing/types";
import { templateChannel } from "@/lib/landing/channels";

type PixelFlag = "sendViewContentPixel" | "sendContactPixel";

export function LandingPixelSwitches({ config, onChange }: {
  config: LandingThemeConfig;
  onChange: (flag: PixelFlag, checked: boolean) => void;
}) {
  const isAtrio = templateChannel(config.template) === "atrio";
  const switches: Array<{ flag: PixelFlag; label: string; checked: boolean }> = [
    { flag: "sendViewContentPixel", label: "Enviar ViewContent por Pixel", checked: config.sendViewContentPixel === true },
    {
      flag: "sendContactPixel",
      label: isAtrio ? "Enviar evento del CTA por Pixel" : "Enviar Contact por Pixel al tocar el CTA",
      checked: config.sendContactPixel,
    },
  ];

  return switches.map(({ flag, label, checked }) => (
    <label key={flag} className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950/30 px-3 py-2">
      <span className="text-xs font-medium text-zinc-300">{label}</span>
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        onClick={() => onChange(flag, !checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition ${
          checked ? "border-emerald-500/60 bg-emerald-500/30" : "border-zinc-700 bg-zinc-800"
        }`}
      >
        <span className={`inline-block h-5 w-5 transform rounded-full bg-white transition ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
      </button>
    </label>
  ));
}
