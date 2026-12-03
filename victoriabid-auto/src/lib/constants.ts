/**
 * Fixed reference data for Greater Victoria (Capital Regional District).
 * Coordinates are municipal hall / town-centre points, good enough for a
 * drive-time estimate from the contractor's yard.
 */

export interface Locality {
  key: string;
  name: string;
  lat: number;
  lng: number;
  /** Names and neighbourhoods that identify this locality in notice text. */
  aliases: string[];
}

export const LOCALITIES: Locality[] = [
  { key: "victoria", name: "Victoria", lat: 48.4284, lng: -123.3656, aliases: ["city of victoria", "downtown victoria", "james bay", "fernwood", "fairfield", "beacon hill park"] },
  { key: "saanich", name: "Saanich", lat: 48.4596, lng: -123.3764, aliases: ["district of saanich", "gordon head", "cadboro bay", "royal oak", "cordova bay", "uptown", "university of victoria", "uvic", "mystic vale", "bowker creek"] },
  { key: "oak-bay", name: "Oak Bay", lat: 48.4265, lng: -123.3170, aliases: ["district of oak bay", "oak bay"] },
  { key: "esquimalt", name: "Esquimalt", lat: 48.4314, lng: -123.4140, aliases: ["township of esquimalt", "esquimalt"] },
  { key: "view-royal", name: "View Royal", lat: 48.4519, lng: -123.4331, aliases: ["town of view royal", "view royal"] },
  { key: "langford", name: "Langford", lat: 48.4474, lng: -123.4956, aliases: ["city of langford", "langford", "westhills"] },
  { key: "colwood", name: "Colwood", lat: 48.4236, lng: -123.4958, aliases: ["city of colwood", "colwood", "royal roads"] },
  { key: "metchosin", name: "Metchosin", lat: 48.3820, lng: -123.5376, aliases: ["district of metchosin", "metchosin"] },
  { key: "highlands", name: "Highlands", lat: 48.5195, lng: -123.5009, aliases: ["district of highlands", "highlands"] },
  { key: "central-saanich", name: "Central Saanich", lat: 48.5936, lng: -123.4106, aliases: ["district of central saanich", "central saanich", "saanichton", "brentwood bay"] },
  { key: "north-saanich", name: "North Saanich", lat: 48.6156, lng: -123.4203, aliases: ["district of north saanich", "north saanich", "deep cove"] },
  { key: "sidney", name: "Sidney", lat: 48.6503, lng: -123.3986, aliases: ["town of sidney", "sidney"] },
  { key: "sooke", name: "Sooke", lat: 48.3746, lng: -123.7275, aliases: ["district of sooke", "sooke"] },
  { key: "juan-de-fuca", name: "Juan de Fuca (rural)", lat: 48.3870, lng: -123.8800, aliases: ["juan de fuca", "otter point", "shirley", "port renfrew", "east sooke"] },
];

export const LOCALITY_BY_KEY = new Map(LOCALITIES.map((l) => [l.key, l]));

/** Service categories this system bids on, with the words that identify them. */
export const CATEGORIES = {
  groundskeeping: { label: "Groundskeeping", words: ["grounds maintenance", "groundskeeping", "grounds keeping", "park maintenance", "parks maintenance", "litter pick", "litter collection", "boulevard maintenance", "landscape maintenance"] },
  turf: { label: "Turf maintenance", words: ["turf", "mowing", "lawn", "grass cutting", "sports field", "aeration", "overseeding", "line trimming"] },
  landscaping: { label: "Landscaping", words: ["landscaping", "landscape", "planting", "shrub bed", "planter", "mulch", "hedge", "garden bed", "horticultur"] },
  arboriculture: { label: "Arboriculture", words: ["arborist", "arboricultur", "tree pruning", "tree removal", "tree maintenance", "stump grinding", "tree planting", "hazard tree"] },
  invasive: { label: "Invasive species removal", words: ["invasive", "scotch broom", "english ivy", "himalayan blackberry", "knotweed", "daphne", "broom removal", "ivy removal", "ecological restoration"] },
  irrigation: { label: "Irrigation", words: ["irrigation", "sprinkler", "backflow", "drip line"] },
  snow: { label: "Snow & salting standby", words: ["snow clearing", "snow removal", "snow and ice", "salting", "de-icing", "deicing", "winter maintenance", "sanding", "snow standby"] },
} as const;

export type CategoryKey = keyof typeof CATEGORIES;
export const CATEGORY_KEYS = Object.keys(CATEGORIES) as CategoryKey[];

/**
 * Classification codes that mark relevant notices. BC Bid and CanadaBuys tag
 * notices with UNSPSC; EU-style feeds with CPV. Either match counts.
 */
export const CLASSIFICATION_CODES: Record<string, CategoryKey> = {
  // CPV
  "77310000": "groundskeeping", "77311000": "landscaping", "77312000": "invasive", "77313000": "groundskeeping",
  "77314000": "groundskeeping", "77320000": "turf", "77340000": "arboriculture", "77211400": "arboriculture",
  "45112710": "landscaping", "45232120": "irrigation", "90620000": "snow", "90630000": "snow",
  // UNSPSC
  "70111700": "groundskeeping", "70111701": "landscaping", "70111703": "turf", "70111706": "arboriculture",
  "70111500": "landscaping", "72102905": "groundskeeping", "70171700": "irrigation", "76111501": "snow", "72154030": "snow",
};

/** Words that mean "not our kind of work" even if a keyword matched. */
export const EXCLUDE_WORDS = ["janitorial", "custodial", "paving", "asphalt", "road reconstruction", "watermain", "sewer", "roofing", "hvac", "software", "consulting services only", "vehicle supply", "playground equipment supply"];

export const CERTIFICATIONS = {
  pesticide: "BC Pesticide Applicator Certificate",
  isa_arborist: "ISA Certified Arborist",
  tree_risk: "Tree Risk Assessment Qualification (TRAQ)",
  utility_arborist: "Utility Arborist (near power lines)",
  irrigation: "Irrigation Industry Association of BC certification",
  cor: "Certificate of Recognition (COR) safety program",
  red_seal: "Red Seal Landscape Horticulturist",
  first_aid: "Occupational First Aid Level 1+",
  traffic_control: "Traffic Control Person (TCP)",
} as const;
export type CertificationKey = keyof typeof CERTIFICATIONS;

export const EQUIPMENT = {
  riding_mowers: "Riding / zero-turn mowers",
  wide_area_mower: "Wide-area mower (11 ft+)",
  tractor: "Compact tractor with attachments",
  dump_truck: "Dump truck",
  bucket_truck: "Bucket truck / aerial lift",
  chipper: "Brush chipper",
  stump_grinder: "Stump grinder",
  plow_truck: "Plow truck",
  salter: "Salt / sand spreader",
  water_truck: "Water truck",
  skid_steer: "Skid steer",
} as const;
export type EquipmentKey = keyof typeof EQUIPMENT;

export const COMPLIANCE_DOC_KINDS = {
  worksafe: "WorkSafeBC clearance letter",
  insurance: "Certificate of insurance (CGL)",
  equipment: "Equipment list",
  references: "References",
  pesticide: "Pesticide applicator certificate",
  other: "Other",
} as const;
export type ComplianceDocKind = keyof typeof COMPLIANCE_DOC_KINDS;

export const ZONE = "America/Vancouver";
