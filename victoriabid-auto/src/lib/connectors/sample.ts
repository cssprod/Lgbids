import { DateTime } from "luxon";
import { ZONE } from "../constants";
import type { RawTender } from "../types";
import type { Connector } from "./types";

/**
 * Sample tenders for Greater Victoria buyers, so the whole pipeline can be
 * seen working on day one. The buyers are real public bodies; the notices,
 * reference numbers, contacts and documents are invented (e-mail addresses
 * use the reserved .example domain). Every sample is labelled "Sample" in
 * the app. Turn the "Sample tenders" source off once live sources are set up.
 */

function at(base: DateTime, days: number, hour: number, minute = 0): DateTime {
  return base.plus({ days }).set({ hour, minute, second: 0, millisecond: 0 });
}
const say = (d: DateTime) => d.toFormat("LLLL d, yyyy 'at' h:mm a");
const sayDate = (d: DateTime) => d.toFormat("LLLL d, yyyy");

export function sampleTenders(now: Date): RawTender[] {
  const base = DateTime.fromJSDate(now).setZone(ZONE).startOf("day");
  const year = base.year + (base.month >= 10 ? 1 : 0);
  const t: RawTender[] = [];

  {
    const close = at(base, 21, 14);
    const visit = at(base, 8, 10);
    t.push({
      externalId: "sample-saanich-turf",
      title: "Parks Turf and Grounds Maintenance — Gordon Head and Cadboro Bay Parks",
      buyer: "District of Saanich",
      referenceNo: `RFP-${year}-0412`,
      url: "https://www.saanich.ca/",
      description: "The District of Saanich invites proposals for turf and grounds maintenance at eleven parks in Gordon Head and Cadboro Bay for a three-year term.",
      publishedAt: base.minus({ days: 3 }).toJSDate(),
      closingAt: close.toJSDate(),
      classificationCodes: ["77314000"],
      isSample: true,
      documents: [{
        kind: "rfp",
        fileName: `RFP-${year}-0412 Parks Turf Maintenance.pdf`,
        text: `DISTRICT OF SAANICH
REQUEST FOR PROPOSALS No. RFP-${year}-0412
PARKS TURF AND GROUNDS MAINTENANCE — GORDON HEAD AND CADBORO BAY PARKS

1. INTRODUCTION
The District of Saanich (the "District") invites proposals from qualified contractors for turf and grounds maintenance at eleven neighbourhood parks, including Gyro Park, Konukson Park, Haliburton Park and Hyacinth Park.

2. CLOSING
Proposals must be received no later than ${say(close)} Pacific Time. Submit one PDF proposal by e-mail to purchasing@saanich-sample.example with the RFP number in the subject line. Late proposals will not be accepted.

3. OPTIONAL SITE MEETING
An optional site meeting will be held on ${say(visit)} at Gyro Park parking lot, 2401 Sinclair Road.

4. TERM
The contract term is three (3) years starting April 1, ${year}, with an option to renew for two (2) additional one-year terms at the District's discretion.

5. SCOPE OF WORK
The work includes:
- Mowing of 42 acres of park turf weekly from April through October.
- Line trimming and edging around fixtures, fences and paths, every two weeks.
- Litter collection and emptying of 64 waste receptacles weekly, year-round.
- Fall leaf collection at all sites, 4 rounds between November and January.
- Shrub bed weeding and mulching, 3.5 acres, monthly from April to October.
Estimated annual contract value: $165,000.

6. ENVIRONMENTAL REQUIREMENTS
The District follows Integrated Pest Management. No pesticides may be applied without written approval of the Parks Manager.

7. INSURANCE AND SAFETY
The successful proponent must maintain Commercial General Liability insurance of not less than $5,000,000 per occurrence, naming the District as additional insured, and provide a WorkSafeBC clearance letter before contract award.`,
      }],
    });
  }

  {
    const close = at(base, 15, 14);
    const visit = at(base, 5, 9, 30);
    const add1 = at(base, -1, 12);
    t.push({
      externalId: "sample-victoria-boulevards",
      title: "Boulevard and Planting Bed Maintenance — James Bay and Fairfield",
      buyer: "City of Victoria",
      referenceNo: `ITT-${year}-07`,
      url: "https://victoria.bonfirehub.ca/",
      description: "Two-year contract for boulevard planting bed maintenance, hedge pruning and invasive plant control in James Bay and Fairfield.",
      publishedAt: base.minus({ days: 6 }).toJSDate(),
      closingAt: close.toJSDate(),
      classificationCodes: ["70111700"],
      isSample: true,
      documents: [
        {
          kind: "rfp",
          fileName: `ITT-${year}-07 Boulevard Bed Maintenance.pdf`,
          text: `CITY OF VICTORIA
INVITATION TO TENDER ITT No. ITT-${year}-07
BOULEVARD AND PLANTING BED MAINTENANCE — JAMES BAY AND FAIRFIELD

Closing Date: ${say(close)} Pacific Time.
Tenders must be submitted electronically through the City's Bonfire portal (victoria.bonfirehub.ca). Paper or e-mailed tenders will not be accepted.

MANDATORY SITE MEETING
A mandatory site meeting will be held on ${say(visit)} at Beacon Hill Park, Douglas Street entrance. Tenders from bidders who did not attend will be rejected.

TERM: The contract will be for a term of two years, with an option to extend for one additional year.

SCOPE OF SERVICES
• Planting bed maintenance (weeding, edging, mulch top-up) on 6.2 acres of boulevard beds, twice a month April to October.
• Hedge pruning along Dallas Road and Fairfield Road, 2 times per year.
• Removal of English ivy and Scotch broom from boulevard slopes, 1.5 acres, 3 visits per year.
• Litter pick-up on boulevards weekly.

The City is pesticide-free for cosmetic use. Integrated Pest Management applies to all work.
Insurance: Commercial General Liability of $5,000,000. WorkSafeBC registration in good standing is required.
An ISA Certified Arborist on staff is an asset.`,
        },
        {
          kind: "addendum",
          fileName: `ITT-${year}-07 Addendum No. 1.pdf`,
          text: `ADDENDUM No. 1 — issued ${say(add1)}
ITT-${year}-07 Boulevard and Planting Bed Maintenance.
The bed area in Schedule A is corrected to 6.2 acres. Bidders must acknowledge Addendum No. 1 on the Tender Form.`,
        },
      ],
    });
  }

  {
    const close = at(base, 17, 11);
    t.push({
      externalId: "sample-sd61-grounds-snow",
      title: "Grounds Maintenance and Snow & Ice Standby — Twelve School Sites",
      buyer: "Greater Victoria School District No. 61",
      referenceNo: `SD61-${year}-GM3`,
      url: "https://bcbid.gov.bc.ca/",
      description: "Grounds maintenance and winter snow and ice standby at twelve elementary and middle schools.",
      publishedAt: base.minus({ days: 2 }).toJSDate(),
      closingAt: close.toJSDate(),
      classificationCodes: ["70111700", "76111501"],
      isSample: true,
      documents: [{
        kind: "rfp",
        fileName: `SD61-${year}-GM3 Request for Proposals.pdf`,
        text: `GREATER VICTORIA SCHOOL DISTRICT No. 61
REQUEST FOR PROPOSALS — Reference No. SD61-${year}-GM3
GROUNDS MAINTENANCE AND SNOW & ICE STANDBY

Proposals will be received electronically on BC Bid. Submission deadline: ${say(close)}.

The contract is for a three (3) year term.

SCOPE OF WORK
1. Mowing of school fields and lawns, 28 acres in total, weekly from April to October.
2. Trimming around portables, fences and play areas every two weeks.
3. Fall clean-up and leaf removal at 12 sites, 3 rounds per year.
4. Snow and ice standby from November 15 to March 15: contractor on call within 2 hours.
5. Snow clearing and salting of walkways and entrances at 12 sites, estimated 5 call-outs per winter.

EQUIPMENT: The contractor must provide a truck-mounted plow and a salt spreader.
INSURANCE: Commercial General Liability of $5 million.
SAFETY: Current WorkSafeBC clearance letter. Criminal record checks are required for all staff working on school grounds.`,
      }],
    });
  }

  {
    const close = at(base, 12, 14);
    t.push({
      externalId: "sample-sd62-sportsfields",
      title: "Sports Field Turf Maintenance — Belmont and Royal Bay Secondary",
      buyer: "Sooke School District No. 62",
      referenceNo: `SD62-RFQ-${year}-11`,
      url: "https://bcbid.gov.bc.ca/",
      description: "Sports field mowing, aeration and overseeding at two secondary schools in Langford and Colwood.",
      publishedAt: base.minus({ days: 1 }).toJSDate(),
      closingAt: close.toJSDate(),
      classificationCodes: ["77320000"],
      isSample: true,
      documents: [{
        kind: "rfp",
        fileName: `SD62-RFQ-${year}-11.pdf`,
        text: `SOOKE SCHOOL DISTRICT No. 62 — REQUEST FOR QUOTATION SD62-RFQ-${year}-11
SPORTS FIELD TURF MAINTENANCE — BELMONT SECONDARY (LANGFORD) AND ROYAL BAY SECONDARY (COLWOOD)

Quotations must be received by ${say(close)} through BC Bid.
Contract term: two years.

Scope of work:
- Mowing of 7.5 hectares of sports fields twice per week from April to October.
- Core aeration and overseeding, 2 times per year (spring and fall).
- Line trimming at fences and bleachers every two weeks.
Equipment: a wide-area mower (minimum 11 ft cutting width) is required.
Insurance: Commercial General Liability $5,000,000. WorkSafeBC clearance required.`,
      }],
    });
  }

  {
    const close = at(base, 10, 14);
    t.push({
      externalId: "sample-sd63-hazard-trees",
      title: "Hazard Tree Assessment and Removal — Various Saanich Peninsula Schools",
      buyer: "Saanich School District No. 63",
      referenceNo: `SD63-${year}-HT`,
      url: "https://bcbid.gov.bc.ca/",
      description: "Assessment and removal of hazard trees, some near overhead power lines.",
      publishedAt: base.minus({ days: 4 }).toJSDate(),
      closingAt: close.toJSDate(),
      classificationCodes: ["77211400"],
      isSample: true,
      documents: [{
        kind: "rfp",
        fileName: `SD63-${year}-HT Invitation to Quote.pdf`,
        text: `SAANICH SCHOOL DISTRICT No. 63 — INVITATION TO QUOTE SD63-${year}-HT
HAZARD TREE ASSESSMENT AND REMOVAL

Closing: ${say(close)}. Submit through BC Bid.

Scope of work:
- Tree risk assessment of 40 trees at six school sites in Central Saanich and North Saanich.
- Removal of 14 hazard trees, including stump grinding.
Work must be carried out by an ISA Certified Arborist holding a Tree Risk Assessment Qualification (TRAQ). Several trees are near energized overhead lines; a utility arborist is required for those trees.
A bucket truck or aerial lift is required.
Commercial General Liability: $5,000,000. WorkSafeBC clearance letter required.`,
      }],
    });
  }

  {
    const close = at(base, 25, 14);
    const visit = at(base, 9, 13);
    t.push({
      externalId: "sample-uvic-invasives",
      title: "Invasive Species Removal — Mystic Vale and Bowker Creek Riparian Areas",
      buyer: "University of Victoria",
      referenceNo: `UVIC-RFP-${year}-118`,
      url: "https://uvic.bonfirehub.ca/",
      description: "Two-year program to remove Scotch broom, English ivy and Himalayan blackberry from campus natural areas.",
      publishedAt: base.minus({ days: 2 }).toJSDate(),
      closingAt: close.toJSDate(),
      classificationCodes: ["77312000"],
      isSample: true,
      documents: [{
        kind: "rfp",
        fileName: `UVIC-RFP-${year}-118.pdf`,
        text: `UNIVERSITY OF VICTORIA — REQUEST FOR PROPOSALS UVIC-RFP-${year}-118
INVASIVE SPECIES REMOVAL — MYSTIC VALE AND BOWKER CREEK

Deadline for proposals: ${say(close)}, through the University's Bonfire portal.
An optional site walk-through will be held on ${say(visit)} starting at the Finnerty Gardens entrance.
Term: two (2) years with an option to renew for one additional year.

Scope of Services:
- Manual removal of Scotch broom and English ivy from 9 acres of riparian forest, 3 visits per year (spring, early summer, fall).
- Cutting and root removal of Himalayan blackberry along Bowker Creek, 2 acres, 2 visits per year.
- Planting of native shrubs in cleared areas, 400 plants in year one.
All removed invasive material must be disposed of off-site. No herbicides may be used.
Budget: approximately $68,000 per year.
Insurance: Commercial General Liability of not less than $5,000,000. Proponents must provide a WorkSafeBC clearance letter.`,
      }],
    });
  }

  {
    const close = at(base, 19, 14);
    t.push({
      externalId: "sample-islandhealth-campuses",
      title: "Landscape Maintenance — Royal Jubilee and Victoria General Hospital Campuses",
      buyer: "Island Health",
      referenceNo: `IH-${year}-0789`,
      url: "https://bcbid.gov.bc.ca/",
      description: "Three-year landscape and irrigation maintenance at two Victoria hospital campuses.",
      publishedAt: base.minus({ days: 5 }).toJSDate(),
      closingAt: close.toJSDate(),
      classificationCodes: ["70111700", "70171700"],
      isSample: true,
      documents: [{
        kind: "rfp",
        fileName: `IH-${year}-0789 RFP Landscape Maintenance.pdf`,
        text: `ISLAND HEALTH — REQUEST FOR PROPOSALS IH-${year}-0789
LANDSCAPE MAINTENANCE — ROYAL JUBILEE HOSPITAL (VICTORIA) AND VICTORIA GENERAL HOSPITAL (VIEW ROYAL)

Closing date: ${say(close)} Pacific Time. Electronic submission through BC Bid only.
Term of contract: three years, with an option to extend for two additional one-year terms.

Scope of work includes:
- Mowing of 22 acres of turf weekly April to October.
- Shrub bed and planter maintenance, 5 acres, every two weeks April to October.
- Irrigation system start-up, monthly inspection and winterization of 18 controllers.
- Snow clearing and salting of priority walkways, estimated 4 events per winter.
The proponent must hold a valid BC Pesticide Applicator Certificate for weed control in hardscape areas.
Commercial General Liability insurance of $5,000,000 is required. WorkSafeBC clearance letter required.
Estimated contract value: $240,000 per year.`,
      }],
    });
  }

  {
    const close = base.plus({ hours: 34 }).set({ minute: 0 });
    t.push({
      externalId: "sample-esquimalt-irrigation",
      title: "Irrigation Repairs and Spring Start-up — Esquimalt Parks",
      buyer: "Township of Esquimalt",
      referenceNo: `ESQ-${year}-IRR`,
      url: "https://www.esquimalt.ca/business-development/bids-tenders",
      description: "Spring start-up and repairs of irrigation systems at Esquimalt parks.",
      publishedAt: base.minus({ days: 12 }).toJSDate(),
      closingAt: close.toJSDate(),
      isSample: true,
      documents: [{
        kind: "rfp",
        fileName: `ESQ-${year}-IRR Request for Quotation.pdf`,
        text: `TOWNSHIP OF ESQUIMALT — REQUEST FOR QUOTATION ESQ-${year}-IRR
IRRIGATION REPAIRS AND SPRING START-UP

Quotations must be received by ${say(close)} by e-mail to tenders@esquimalt-sample.example.
Scope: spring start-up, repairs and backflow testing at 14 controllers in Esquimalt parks, 2 visits.
Certified irrigation technician preferred. Commercial General Liability $2,000,000.`,
      }],
    });
  }

  {
    const close = at(base, 14, 14);
    const visit = at(base, -2, 10);
    t.push({
      externalId: "sample-oakbay-windsor",
      title: "Windsor Park Turf Renovation and Overseeding",
      buyer: "District of Oak Bay",
      referenceNo: `OB-${year}-PK-03`,
      url: "https://www.oakbay.ca/",
      description: "Turf renovation of Windsor Park sports field.",
      publishedAt: base.minus({ days: 10 }).toJSDate(),
      closingAt: close.toJSDate(),
      isSample: true,
      documents: [{
        kind: "rfp",
        fileName: `OB-${year}-PK-03.pdf`,
        text: `DISTRICT OF OAK BAY — TENDER OB-${year}-PK-03
WINDSOR PARK TURF RENOVATION AND OVERSEEDING

Tenders close ${say(close)}. Deliver sealed tenders to Oak Bay Municipal Hall, 2167 Oak Bay Avenue.
MANDATORY site meeting: ${say(visit)} at Windsor Park pavilion. Tenders from bidders who did not attend will be rejected.
Scope: core aeration, topdressing and overseeding of 4 acres of sports turf, 2 times in spring.
Commercial General Liability $5,000,000. WorkSafeBC clearance letter required.`,
      }],
    });
  }

  {
    const close = at(base, 20, 14);
    t.push({
      externalId: "sample-sooke-roadside",
      title: "Roadside Mowing and Brush Cutting — Sooke Road Corridors",
      buyer: "District of Sooke",
      referenceNo: `SOOKE-${year}-RM`,
      url: "https://www.civicinfo.bc.ca/bids",
      description: "Roadside mowing and brush cutting along municipal road corridors in Sooke.",
      publishedAt: base.minus({ days: 3 }).toJSDate(),
      closingAt: close.toJSDate(),
      isSample: true,
      documents: [{
        kind: "rfp",
        fileName: `SOOKE-${year}-RM.pdf`,
        text: `DISTRICT OF SOOKE — REQUEST FOR QUOTATION SOOKE-${year}-RM
ROADSIDE MOWING AND BRUSH CUTTING

Closing date: ${say(close)}. Submit by e-mail to bids@sooke-sample.example.
Contract term: one year.
Scope of work:
- Roadside mowing of 16 acres of shoulders and ditches, 4 cuts per season.
- Brush trimming along sightlines, 2 times per year.
Traffic control persons are required for all roadside work.
Commercial General Liability $5,000,000. WorkSafeBC clearance required.`,
      }],
    });
  }

  {
    const close = at(base, 9, 14);
    t.push({
      externalId: "sample-langford-snow",
      title: "Snow Clearing and Sanding Standby — Westhills Trails and Park Paths",
      buyer: "City of Langford",
      referenceNo: `LANG-${year}-SNW`,
      url: "https://www.civicinfo.bc.ca/bids",
      description: "Winter standby and snow clearing for trail and park path network.",
      publishedAt: base.minus({ days: 2 }).toJSDate(),
      closingAt: close.toJSDate(),
      classificationCodes: ["90620000"],
      isSample: true,
      documents: [{
        kind: "rfp",
        fileName: `LANG-${year}-SNW.pdf`,
        text: `CITY OF LANGFORD — REQUEST FOR PROPOSALS LANG-${year}-SNW
SNOW CLEARING AND SANDING STANDBY — WESTHILLS TRAILS AND PARK PATHS

Proposals must be received by ${say(close)} by e-mail to procurement@langford-sample.example.
Term: one year, with an option to renew for two additional years.
Scope of work:
- Snow standby from December 1 to March 15, on call within 90 minutes.
- Snow clearing and sanding of 9 km of paths at 6 sites, estimated 6 call-outs per winter.
A salt or sand spreader is required. Commercial General Liability $5,000,000.
WorkSafeBC clearance letter required.`,
      }],
    });
  }

  {
    const close = at(base, 18, 14);
    t.push({
      externalId: "sample-colwood-janitorial",
      title: "Janitorial Services — Colwood City Hall",
      buyer: "City of Colwood",
      referenceNo: `COL-${year}-JAN`,
      url: "https://www.civicinfo.bc.ca/bids",
      description: "Nightly janitorial services for City Hall.",
      closingAt: close.toJSDate(),
      isSample: true,
      documents: [{ kind: "rfp", fileName: `COL-${year}-JAN.pdf`, text: `Janitorial services for Colwood City Hall. Closing ${sayDate(close)}.` }],
    });
  }

  return t;
}

export const sampleConnector: Connector = async (_source, now) => {
  const items = sampleTenders(now);
  return { items, status: "ok", message: `${items.length} sample notices (invented documents from real Greater Victoria buyers).` };
};
