import type { CSSProperties } from "react";
import {
  Armchair, BrushCleaning, Bug, Building2, CalendarDays, Camera, CarFront, DoorOpen,
  Drill, Droplets, Fence, Grid2X2, Hammer, Layers, LayoutTemplate, Megaphone,
  Monitor, PackageCheck, PaintRoller, PanelsTopLeft, PawPrint, PenTool, Presentation,
  Printer, ShieldCheck, Shovel, Sprout, Truck, Utensils, Video, Waves, Wind, Zap,
  type LucideIcon,
} from "lucide-react";

const industryMarks: Record<string, [LucideIcon, ink: string, surface: string]> = {
  CLN: [BrushCleaning, "#0c594a", "#c6f6e4"],
  AUT: [CarFront, "#203b93", "#d4e2ff"],
  PW: [Waves, "#075891", "#c5f2ff"],
  COM: [Building2, "#3a328e", "#e5deff"],
  CRP: [Layers, "#87332b", "#ffddd0"],
  WIN: [PanelsTopLeft, "#125173", "#d6efff"],
  MOVC: [DoorOpen, "#6a397b", "#f4d8ff"],
  WASH: [Droplets, "#055e92", "#c8effc"],
  CER: [ShieldCheck, "#763e05", "#ffe4a6"],
  LAND: [Shovel, "#355b25", "#d8edbb"],
  LAWN: [Sprout, "#40590e", "#e8f4b1"],
  PEST: [Bug, "#8a271a", "#ffdac6"],
  PAINT: [PaintRoller, "#a02356", "#ffdaea"],
  FLOOR: [Grid2X2, "#774622", "#f5dfc8"],
  FENCE: [Fence, "#704410", "#ffe6bf"],
  HAND: [Hammer, "#344761", "#dce6f6"],
  EVT: [Camera, "#764021", "#f6dfc4"],
  VID: [Video, "#582aa4", "#e9d9ff"],
  CAT: [Utensils, "#9b3716", "#ffdfb9"],
  EVENT: [CalendarDays, "#932a50", "#ffdae3"],
  WEB: [Monitor, "#4036a5", "#dfe4ff"],
  GRAPH: [PenTool, "#812b87", "#f7d9fa"],
  MKT: [Megaphone, "#9c4706", "#ffe0b6"],
  CONS: [Presentation, "#145e62", "#c9f2ed"],
  EQ: [Drill, "#744b06", "#fbe6a6"],
  FURN: [Armchair, "#803c67", "#f4ddee"],
  MOVE: [Truck, "#164b99", "#cfe5ff"],
  DEL: [PackageCheck, "#0b5b4b", "#c6f0da"],
  PRINT: [Printer, "#53419c", "#e7deff"],
  PET: [PawPrint, "#a02f43", "#ffdacd"],
  JUNK: [Truck, "#315a46", "#e1eee2"],
  HVAC: [Wind, "#255781", "#dbeaf6"],
  PLUMB: [Droplets, "#22696e", "#dbefed"],
  ELEC: [Zap, "#3452a0", "#e1e9ff"],
  ROOF: [Layers, "#6c4a40", "#f2e0d6"],
};

export function IndustryMark({ industryId }: { industryId: string }) {
  const stem = industryId.split("-")[1];
  const [Icon, ink, surface] = industryMarks[stem] ?? [LayoutTemplate, "#374458", "#e0e8fb"];
  return <span className="industry-mark" data-industry={stem} aria-hidden="true"
    style={{ "--industry-ink": ink, "--industry-surface": surface } as CSSProperties}>
    <Icon size={24} strokeWidth={1.7} />
  </span>;
}
