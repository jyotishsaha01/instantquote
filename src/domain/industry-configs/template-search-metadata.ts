export type TemplateSearchMetadata = {
  version: 1;
  normalizedName: string;
  aliases: readonly string[];
  services: readonly string[];
  related: readonly string[];
};

const industryAliases: Readonly<Record<string, readonly string[]>> = {
  CLN: ["housekeeping", "domestic cleaning", "maid service", "house clean", "house cleaning"],
  AUT: ["auto detailing", "valeting", "vehicle detailing", "interior detailing"],
  PW: ["power washing", "jet washing", "driveway wash", "surface cleaning"],
  COM: ["janitorial", "office cleaners", "facility cleaning", "commercial janitors"],
  CRP: ["rug cleaning", "upholstery cleaning", "carpet shampoo"],
  WIN: ["glass cleaning", "window washing", "upper storey glass"],
  MOVC: ["bond clean", "vacate clean", "end of lease cleaning", "rental handover"],
  WASH: ["car wash", "vehicle washing", "fleet washing", "mobile wash"],
  CER: ["paint protection", "car coating", "ceramic protection"],
  LAND: ["garden design", "landscape gardeners", "garden care", "planting"],
  LAWN: ["grass cutting", "mowing", "yard maintenance"],
  PEST: ["exterminator", "pest inspection", "rodent control"],
  PAINT: ["painter", "interior painting", "repaint", "decorating"],
  FLOOR: ["floor fitting", "floor installer", "laminate", "engineered wood"],
  FENCE: ["fence installer", "boundary fence", "gate fitting"],
  HAND: ["handyperson", "odd jobs", "home repairs", "furniture assembly"],
  EVT: ["photographer", "portraits", "event photography"],
  VID: ["videographer", "filming", "video production"],
  CAT: ["event catering", "caterer", "buffet", "plated meal"],
  EVENT: ["party planner", "event coordinator", "event organisation"],
  WEB: ["website builder", "website development", "web designer"],
  GRAPH: ["designer", "branding", "graphic designer", "brand design"],
  MKT: ["advertising agency", "digital ads", "paid search", "social media marketing"],
  CONS: ["business consultant", "advisory services", "strategy consultant"],
  EQ: ["equipment hire", "plant hire", "tool hire", "machine rental"],
  FURN: ["chair hire", "event furniture", "party hire", "furniture hire"],
  MOVE: ["packers and movers", "removals", "moving company", "relocation"],
  DEL: ["logistics", "courier", "parcel delivery", "last mile"],
  PRINT: ["print shop", "print production", "commercial printing"],
  PET: ["dog grooming", "pet salon", "dog groomer", "nail trim"],
};

const templateAliases: Readonly<Record<string, readonly string[]>> = {
  "TPL-EVT-002": ["marriage", "wedding photographer", "bridal photography"],
  "TPL-CAT-002": ["marriage catering", "marriage reception", "wedding food"],
  "TPL-EVENT-002": ["marriage planning", "wedding planning", "wedding coordination"],
  "TPL-WEB-002": ["online shop", "e commerce", "storefront development"],
};

export function templateSearchMetadata(id: string, industry: string, title: string, services: readonly string[]): TemplateSearchMetadata {
  return {
    version: 1,
    normalizedName: title.toLowerCase(),
    aliases: [...(industryAliases[industry] ?? []), ...(templateAliases[id] ?? [])],
    services,
    related: [],
  };
}
