import type { CalendarEventRecord } from '../../shared/ics.js';
import type {
  Analysis,
  Application,
  Award,
  Opportunity,
  Profile,
  RegionSettings,
  SourceRecord,
} from '../../shared/schemas.js';
import { automationSchema, profileSchema, type AutomationSettings } from '../../shared/schemas.js';
import { initialSources } from '../mock/sources.js';

/**
 * Realistic Greater Victoria, BC landscaping sample bids, applications,
 * company profile, and calendar events used for:
 *   1. Instant local preview mode when a visitor hasn't signed in yet, and
 *   2. 1-click "Seed Greater Victoria sample bids to Hanzo Base" when a
 *      signed-in user's Hanzo Base collections are empty.
 *
 * Guardrail: Application 201 ships with `priceTotal: null` and editable draft
 * `estimateLines` so the user can experience the Scope & Estimate Pricing
 * Editor and explicitly press "Apply total to bid price".
 */

const HOUR = 3_600_000;
const DAY = 86_400_000;

export interface SeedDataset {
  profile: Profile;
  opportunities: Opportunity[];
  applications: Application[];
  awards: Award[];
  calendarEvents: CalendarEventRecord[];
  sources: SourceRecord[];
  automation: AutomationSettings;
  region: RegionSettings;
}

function makeAnalysis(partial: Partial<Analysis>): Analysis {
  return {
    relevance: 80,
    matchedTerms: ['landscape maintenance'],
    services: ['grounds'],
    area: 'yes',
    areaMatch: 'Saanich',
    reasons: [],
    requirements: [],
    pricing: 'lump_sum',
    alsoListed: [],
    ...partial,
  };
}

function coverLetter(title: string): string {
  return (
    `Dear Purchasing Team,\n\n` +
    `Garry Oak Landscapes Ltd. is pleased to submit our bid for ${title}.\n\n` +
    `Based in Greater Victoria since 2011, our 9-person crew maintains municipal parks, ` +
    `boulevards, school grounds, and strata landscapes across Saanich, Victoria, Esquimalt, ` +
    `Oak Bay, Langford, and the Peninsula.\n\n` +
    `Our pricing, company credentials, insurance, and references are enclosed.\n\n` +
    `Sincerely,\n\nSam Rivera\nOperations Manager\nGarry Oak Landscapes Ltd.\n250-555-0142`
  );
}

export function createGreaterVictoriaSeed(nowMs = Date.now()): SeedDataset {
  const iso = (offsetMs: number) => new Date(nowMs + offsetMs).toISOString();
  const endOfDay = (days: number) => {
    const d = new Date(nowMs + days * DAY);
    d.setHours(23, 59, 59, 0);
    return d.toISOString();
  };

  const profile: Profile = profileSchema.parse({
    legalName: 'Garry Oak Landscapes Ltd.',
    tradeName: 'Garry Oak Landscapes',
    addressLine: '4120 Interurban Road',
    city: 'Victoria',
    province: 'BC',
    postalCode: 'V8Z 6W8',
    phone: '250-555-0142',
    email: 'bids@garryoaklandscapes.example',
    website: 'https://garryoaklandscapes.example',
    contactName: 'Sam Rivera',
    contactTitle: 'Operations Manager',
    signatoryName: 'Sam Rivera',
    signatoryTitle: 'Managing Partner',
    gstNumber: '123456789 RT0001',
    worksafeNumber: 'WSBC-884120',
    businessLicence: 'Inter-Municipal Business Licence #IM-2026-419',
    yearEstablished: 2011,
    crewSize: 9,
    insuranceProvider: 'Pacific Coast Commercial Mutual',
    insurancePolicy: 'CGL-55501-BC',
    insuranceLiability: 5_000_000,
    insuranceExpiry: '2027-06-30',
    bondingAvailable: true,
    bondingLimit: 250_000,
    services: {
      grounds: true,
      lawn: true,
      garden: true,
      tree: false,
      vegetation: true,
      install: true,
      hardscape: false,
      irrigation: true,
      restoration: true,
      snow: false,
      supply: false,
      design: false,
    },
    credentials: {
      isaArborist: true,
      pesticideApplicator: false,
      redSeal: true,
      corSafety: false,
      firstAid: true,
      irrigationCertified: true,
    },
    certifications: ['ISA Certified Arborist PN-4812A', 'Red Seal Landscape Horticulturist', 'OFA Level 1 on all field crews'],
    about: 'Garry Oak Landscapes has maintained municipal parks, boulevards, school grounds, and commercial landscapes across Greater Victoria since 2011.',
    approach: 'Dedicated crew leads assigned per municipality with weekly site logs, photo QA, and zero-emission battery trimmers in noise-sensitive areas.',
    safety: 'Active WorkSafeBC clearance, daily tailgate hazard checks, traffic control plans for roadside boulevards, and certified OFA Level 1 crew leads.',
    environment: 'Organic mulch recycling, drought-tolerant native Garry oak meadow practices, and zero cosmetic pesticide use.',
    equipment: 'Three commercial crew trucks, 60-inch zero-turn mowers, aerators, top-dressers, chipper, and low-noise battery handheld fleet.',
    team: '9 full-time year-round grounds and horticulture specialists led by Red Seal and ISA-certified supervisors.',
    references: [
      {
        client: 'Royal Oak Strata Corporation (140 units)',
        contactName: 'Pat Lee',
        contactInfo: 'pat@royaloakstrata.example · 250-555-0188',
        description: 'Weekly turf care, shrub bed maintenance, irrigation startup/blowout, and seasonal leaf removal.',
        year: '2022–2026',
        value: '$52,000 / year',
      },
      {
        client: 'Peninsula Recreation Commission',
        contactName: 'Dana Brooks',
        contactInfo: 'dbrooks@peninsularec.example · 250-555-0194',
        description: 'Sports field mowing, spring aeration, top dressing, and perimeter brush control across 4 community parks.',
        year: '2023–2026',
        value: '$78,500 / year',
      },
    ],
    rates: [
      { label: 'Landscape labourer', unit: 'hour', rate: 64 },
      { label: 'Foreman with crew truck', unit: 'hour', rate: 98 },
      { label: 'Commercial turf mowing', unit: 'acre', rate: 165 },
      { label: 'Shrub bed weeding & edging', unit: 'visit', rate: 420 },
      { label: 'Bark mulch supply & install', unit: 'cu yd', rate: 118 },
      { label: 'Hedge pruning & cleanup', unit: 'linear m', rate: 14 },
    ],
  });

  const makeOpp = (p: Partial<Opportunity> & Pick<Opportunity, 'id' | 'title' | 'organization'>): Opportunity => ({
    sourceId: 'email-alerts',
    sourceName: 'Bid alert e-mails (BC Bid and Bonfire)',
    externalId: `gv-${p.id}`,
    referenceNumber: '',
    noticeType: 'RFQ',
    description: '',
    url: `https://bids.example/greater-victoria/${p.id}`,
    publishedAt: iso(-5 * DAY),
    closesAt: iso(10 * DAY),
    closesAtPrecision: 'datetime',
    closesAtRaw: '',
    location: 'Greater Victoria, BC',
    categories: ['Grounds Maintenance'],
    contactName: '',
    contactEmail: '',
    contactPhone: '',
    documents: [],
    submissionMethod: 'email',
    submissionEmail: '',
    submissionUrl: '',
    status: 'open',
    suitabilityScore: 72,
    decision: 'suitable',
    userDecision: null,
    analysis: null,
    duplicateOf: null,
    firstSeenAt: iso(-4 * DAY),
    lastSeenAt: iso(-2 * HOUR),
    application: null,
    alertsMuted: false,
    unseenChanges: 0,
    lastChangedAt: null,
    estimatedValue: null,
    scopeItems: [],
    scorecard: null,
    ...p,
  });

  const opportunities: Opportunity[] = [
    makeOpp({
      id: 101,
      title: 'RFQ 26-140 – Boulevard and Median Landscape Maintenance',
      organization: 'District of Saanich',
      referenceNumber: 'RFQ 26-140',
      noticeType: 'RFQ',
      sourceId: 'saanich-rss',
      sourceName: 'District of Saanich — bid opportunities feed',
      closesAt: iso(4 * DAY + 5 * HOUR),
      location: 'Saanich, BC',
      submissionMethod: 'email',
      submissionEmail: 'purchasing@saanich.example',
      contactName: 'Jordan Purchasing',
      contactEmail: 'purchasing@saanich.example',
      contactPhone: '250-555-0100',
      suitabilityScore: 88,
      estimatedValue: 88_000,
      userDecision: 'pursue',
      description:
        'The District of Saanich invites quotations for seasonal landscape maintenance of 14 arterial boulevards and medians (McKenzie Ave, Shelbourne St, Quadra St) from April through November.\n\nWork includes bi-weekly mowing and edging, shrub bed weeding, spring mulch top-up (120 cu yd), litter pick-up, and autumn leaf removal. Crews working beside travel lanes require traffic control signage.\n\nSubmit quotations as a single PDF by e-mail.',
      documents: [
        { name: 'RFQ 26-140 Specifications (PDF)', url: 'https://bids.example/files/rfq-26-140.pdf' },
        { name: 'Boulevard Site Schedule & Map', url: 'https://bids.example/files/rfq-26-140-map.pdf' },
      ],
      scopeItems: [
        { id: 's1', description: 'Boulevard turf mowing & string trimming', site: 'McKenzie & Shelbourne corridors', quantity: 24, unit: 'acre', frequency: 'Bi-weekly (16 cuts)' },
        { id: 's2', description: 'Shrub bed weeding, edging & litter pick-up', site: '14 arterial medians', quantity: 16, unit: 'visit', frequency: 'Bi-weekly Apr–Nov' },
        { id: 's3', description: 'Bark mulch supply & install', site: 'Gateway planter beds', quantity: 120, unit: 'cu yd', frequency: 'Annual spring' },
      ],
      scorecard: {
        fit: 5,
        margin: 4,
        capacity: 4,
        relationship: 4,
        recommendation: 'bid',
        notes: 'Right beside our Interurban yard — minimal mobilization time and strong fit with our boulevard crew.',
        updatedAt: iso(-1 * DAY),
      },
      analysis: makeAnalysis({
        relevance: 92,
        services: ['grounds', 'lawn', 'garden'],
        areaMatch: 'Saanich',
        reasons: [
          { tone: 'good', text: 'Asks for boulevard grounds maintenance, mowing, and shrub bed care, which you offer.' },
          { tone: 'good', text: 'Work is in Saanich, inside your service area.' },
          { tone: 'good', text: 'General liability requirement ($5,000,000) is met by your policy.' },
          { tone: 'good', text: 'Submitted by e-mail so you can send directly once reviewed.' },
        ],
        requirements: [
          { key: 'insurance', label: 'General liability insurance', detail: '$5,000,000', met: true },
          { key: 'worksafe', label: 'WorkSafeBC clearance letter', detail: 'Current account in good standing', met: true },
          { key: 'certification', label: 'Traffic control certification', detail: 'Roadside median crews', met: null },
          { key: 'pricing', label: 'Price form', detail: 'Annual lump sum + unit breakdown', met: null },
        ],
      }),
    }),
    makeOpp({
      id: 102,
      title: 'ITT PRK-26-07 – Sports Field Mowing and Turf Maintenance',
      organization: 'City of Langford',
      referenceNumber: 'PRK-26-07',
      noticeType: 'ITT',
      sourceId: 'email-alerts',
      sourceName: 'Bid alert e-mails (BC Bid and Bonfire)',
      closesAt: endOfDay(11),
      closesAtPrecision: 'date',
      closesAtRaw: 'End of day Pacific',
      unseenChanges: 1,
      lastChangedAt: iso(-3 * HOUR),
      submissionMethod: 'bcbid',
      submissionUrl: 'https://bcbid.example/opportunity/PRK-26-07',
      location: 'Langford, BC',
      suitabilityScore: 81,
      estimatedValue: 115_000,
      userDecision: 'pursue',
      description:
        'Weekly sports field mowing, deep-tine aeration, sand top dressing, and turf maintenance across eight municipal fields (Westhills, City Centre Park, Centennial Park).\n\nMandatory site walkthrough at Westhills Stadium parking lot.',
      scopeItems: [
        { id: 's4', description: 'Commercial turf mowing (8 fields, 18 acres total)', site: 'Westhills & Centennial', quantity: 26, unit: 'visit', frequency: 'Weekly Apr–Oct' },
        { id: 's5', description: 'Spring & fall deep-tine aeration and top dressing', site: 'All 8 fields', quantity: 16, unit: 'acre', frequency: 'Twice per season' },
      ],
      scorecard: {
        fit: 5,
        margin: 4,
        capacity: 4,
        relationship: 3,
        recommendation: 'bid',
        notes: 'High recurring value; verify aerator schedule before final bid submission.',
        updatedAt: iso(-2 * DAY),
      },
      analysis: makeAnalysis({
        relevance: 85,
        services: ['lawn', 'grounds'],
        areaMatch: 'Langford',
        reasons: [
          { tone: 'good', text: 'Sports field mowing and turf maintenance match your services.' },
          { tone: 'good', text: 'Work is in Langford, inside Greater Victoria.' },
          { tone: 'warn', text: 'Mandatory site meeting — confirm attendance on your calendar.' },
          { tone: 'warn', text: 'Submitted on BC Bid; prepare package and upload there.' },
        ],
        requirements: [
          { key: 'site_meeting', label: 'Mandatory site meeting', detail: 'Westhills Stadium parking lot', met: null },
          { key: 'bid_bond', label: 'Bid bond', detail: '10% of bid price', met: true },
          { key: 'insurance', label: 'General liability insurance', detail: '$5,000,000', met: true },
        ],
      }),
    }),
    makeOpp({
      id: 103,
      title: 'RFP 26-214 – Inner Harbour & Beacon Hill Floral Bed Care',
      organization: 'City of Victoria',
      referenceNumber: 'RFP 26-214',
      noticeType: 'RFP',
      sourceId: 'email-alerts',
      sourceName: 'Bid alert e-mails (BC Bid and Bonfire)',
      closesAt: iso(9 * DAY + 2 * HOUR),
      location: 'Victoria, BC',
      submissionMethod: 'bonfire',
      submissionUrl: 'https://victoria.bonfirehub.example/opportunities/26214',
      contactName: 'Avery Chen, Parks Procurement',
      contactEmail: 'parks-rfp@victoria.example',
      suitabilityScore: 84,
      estimatedValue: 64_000,
      description:
        'Seasonal planting, deadheading, irrigation checks, organic fertilizing, and shrub pruning for 22 high-visibility perennial and annual beds bordering Beacon Hill Park and the Inner Harbour causeway.',
      scopeItems: [
        { id: 's6', description: 'Perennial & annual bed maintenance visits', site: 'Inner Harbour & Beacon Hill', quantity: 28, unit: 'visit', frequency: 'Weekly May–Oct' },
        { id: 's7', description: 'Hedge pruning & ornamental grass cutback', site: 'Douglas St & Dallas Rd borders', quantity: 350, unit: 'linear m', frequency: 'Twice per season' },
      ],
      analysis: makeAnalysis({
        relevance: 88,
        services: ['garden', 'irrigation', 'grounds'],
        areaMatch: 'Victoria',
        reasons: [
          { tone: 'good', text: 'Horticulture, garden bed care, and irrigation checks fit your Red Seal crew.' },
          { tone: 'good', text: 'Downtown Victoria — central to your service area.' },
        ],
        requirements: [
          { key: 'certification', label: 'Red Seal Horticulturist lead', detail: 'On-site supervision', met: true },
          { key: 'insurance', label: 'General liability insurance', detail: '$5,000,000', met: true },
        ],
      }),
    }),
    makeOpp({
      id: 104,
      title: 'RFQ 26-09 – Municipal Hall & Cemetery Grounds Maintenance',
      organization: 'District of Metchosin',
      referenceNumber: 'RFQ 26-09',
      noticeType: 'RFQ',
      closesAt: iso(30 * HOUR),
      location: 'Metchosin, BC',
      submissionMethod: 'email',
      submissionEmail: 'admin@metchosin.example',
      suitabilityScore: 76,
      estimatedValue: 28_500,
      description: 'Bi-weekly mowing, trimming, and pathway clearing at Metchosin Municipal Hall, Fire Hall, and Pioneer Cemetery.',
      analysis: makeAnalysis({
        services: ['grounds', 'lawn'],
        areaMatch: 'Metchosin',
        reasons: [
          { tone: 'good', text: 'Grounds maintenance in Metchosin.' },
          { tone: 'warn', text: 'Closes within 2 days — review quickly.' },
        ],
      }),
    }),
    makeOpp({
      id: 105,
      title: 'RFQ 26-312 – Hartland Invasive Scotch Broom & Knotweed Control',
      organization: 'Capital Regional District',
      referenceNumber: 'RFQ 26-312',
      noticeType: 'RFQ',
      decision: 'review',
      suitabilityScore: 61,
      estimatedValue: 36_000,
      closesAt: iso(7 * DAY),
      location: 'Saanich / Highlands, BC',
      submissionMethod: 'bonfire',
      submissionUrl: 'https://crd.bonfirehub.example/opportunities/312',
      description: 'Mechanical removal of Scotch broom and Himalayan blackberry plus native Garry oak understory restoration along buffer slopes.',
      analysis: makeAnalysis({
        services: ['vegetation', 'restoration'],
        areaMatch: 'Capital Regional District',
        reasons: [
          { tone: 'good', text: 'Invasive plant control and restoration, which you offer.' },
          { tone: 'warn', text: 'Check whether chemical knotweed treatment requires a BC pesticide applicator certificate.' },
        ],
      }),
    }),
    makeOpp({
      id: 106,
      title: 'TS-26-31 – Fire Hall & Public Works Yard Grass Cutting',
      organization: 'Town of Sidney',
      referenceNumber: 'TS-26-31',
      noticeType: 'RFQ',
      closesAt: endOfDay(15),
      closesAtPrecision: 'date',
      location: 'Sidney, BC',
      submissionMethod: 'email',
      submissionEmail: 'tenders@sidney.example',
      suitabilityScore: 74,
      estimatedValue: 19_500,
      description: 'Weekly grass cutting, edging, and perimeter brush trimming at Sidney Fire Hall and Public Works Yard (April to October).',
      analysis: makeAnalysis({
        services: ['lawn'],
        areaMatch: 'Sidney',
        reasons: [
          { tone: 'good', text: 'Lawn mowing in Sidney, inside your service area.' },
          { tone: 'good', text: 'Submitted directly by e-mail.' },
        ],
      }),
    }),
    makeOpp({
      id: 107,
      title: 'RFP 26-055 – Parks and Trails Master Plan Consulting',
      organization: 'Town of View Royal',
      referenceNumber: 'RFP 26-055',
      noticeType: 'RFP',
      decision: 'review',
      suitabilityScore: 48,
      estimatedValue: 45_000,
      closesAt: iso(14 * DAY),
      location: 'View Royal, BC',
      submissionMethod: 'bonfire',
      description: 'Long-term parks master plan and community consultation study. Landscape architecture and policy planning.',
      analysis: makeAnalysis({
        services: ['design'],
        areaMatch: 'View Royal',
        reasons: [
          { tone: 'warn', text: 'Mostly consulting and master planning; you do not offer design services.' },
          { tone: 'good', text: 'Buyer is local (View Royal).' },
        ],
      }),
    }),
    makeOpp({
      id: 108,
      title: 'Memorial Park Garden Maintenance',
      organization: 'Township of Esquimalt',
      referenceNumber: 'ESQ-26-14',
      noticeType: 'RFQ',
      closesAt: iso(-18 * DAY),
      status: 'closed',
      location: 'Esquimalt, BC',
      suitabilityScore: 82,
      estimatedValue: 24_000,
      userDecision: 'pursue',
      description: 'Seasonal ornamental garden bed care and turf edging at Memorial Park.',
      analysis: makeAnalysis({
        services: ['garden', 'grounds'],
        areaMatch: 'Esquimalt',
        reasons: [{ tone: 'good', text: 'Garden maintenance in Esquimalt.' }],
      }),
    }),
    makeOpp({
      id: 109,
      title: 'RFP 2026-18 – School Grounds Maintenance and Landscaping Services',
      organization: 'School District No. 61 (Greater Victoria)',
      referenceNumber: 'SD61-26-18',
      noticeType: 'RFP',
      closesAt: iso(-42 * DAY),
      status: 'awarded',
      location: 'Greater Victoria, BC',
      submissionMethod: 'bcbid',
      suitabilityScore: 90,
      estimatedValue: 135_000,
      userDecision: 'pursue',
      description: 'Multi-site school grounds maintenance across 12 elementary and middle schools in Greater Victoria.',
      analysis: makeAnalysis({
        services: ['grounds', 'lawn'],
        areaMatch: 'Victoria',
        reasons: [{ tone: 'good', text: 'School grounds maintenance across Greater Victoria.' }],
      }),
    }),
    makeOpp({
      id: 110,
      title: 'ITT OB-26-04 – Municipal Boulevard Turf & Hedge Maintenance',
      organization: 'District of Oak Bay',
      referenceNumber: 'OB-26-04',
      noticeType: 'ITT',
      closesAt: iso(-29 * DAY),
      status: 'awarded',
      location: 'Oak Bay, BC',
      submissionMethod: 'portal',
      suitabilityScore: 80,
      estimatedValue: 55_000,
      userDecision: 'pursue',
      description: 'Turf care and formal cedar hedge pruning along Oak Bay Avenue and Beach Drive boulevards.',
      analysis: makeAnalysis({
        services: ['grounds', 'garden'],
        areaMatch: 'Oak Bay',
        reasons: [{ tone: 'good', text: 'Boulevard turf and hedge care in Oak Bay.' }],
      }),
    }),
    makeOpp({
      id: 111,
      title: 'Landscape Maintenance Services – Kelowna Courthouse',
      organization: 'Province of BC (Real Property)',
      referenceNumber: 'BC-26-991',
      noticeType: 'RFQ',
      decision: 'unsuitable',
      suitabilityScore: 16,
      estimatedValue: 42_000,
      location: 'Kelowna, BC',
      analysis: makeAnalysis({
        area: 'no',
        areaMatch: 'Kelowna',
        services: ['grounds'],
        reasons: [
          { tone: 'block', text: 'The work is in Kelowna, outside your Greater Victoria service area.' },
          { tone: 'good', text: 'Landscape maintenance matches your services.' },
        ],
      }),
    }),
  ];

  const makeApp = (p: Partial<Application> & Pick<Application, 'id' | 'opportunityId' | 'status'>): Application => ({
    channel: 'email',
    toEmail: '',
    ccEmail: '',
    subject: '',
    body: '',
    priceTotal: null,
    priceNotes: '',
    includeRates: true,
    checklist: [],
    documentIds: [],
    files: [],
    missing: [],
    autoGenerated: false,
    editedByUser: false,
    submittedAt: null,
    submittedVia: '',
    submissionRef: '',
    error: '',
    notes: '',
    remindedAt: null,
    createdAt: iso(-3 * DAY),
    updatedAt: iso(-1 * DAY),
    estimateLines: [],
    ...p,
  });

  const applications: Application[] = [
    // Guardrail demo: working estimateLines are populated, but priceTotal stays NULL until user explicitly applies!
    makeApp({
      id: 201,
      opportunityId: 101,
      status: 'needs_input',
      channel: 'email',
      toEmail: 'purchasing@saanich.example',
      subject: 'Quotation – RFQ 26-140 Boulevard and Median Landscape Maintenance',
      body: coverLetter('RFQ 26-140 – Boulevard and Median Landscape Maintenance'),
      priceTotal: null,
      priceNotes: 'Pricing valid for 60 days. Excludes GST.',
      checklist: [
        { key: 'pricing', label: 'Price entered and checked', detail: 'Confirm total lump sum after reviewing working estimate', done: false, required: true },
        { key: 'forms', label: 'Complete the buyer’s price form (Appendix B)', detail: 'Attach signed Appendix B', done: false, required: true },
        { key: 'certification', label: 'Confirm roadside traffic control signage', detail: 'Required on McKenzie & Shelbourne medians', done: true, required: false },
      ],
      missing: ['Enter your total price.', 'Tick “Price entered and checked” once it is done.', 'Tick “Complete the buyer’s price form (Appendix B)” once it is done.'],
      estimateLines: [
        { id: 'est-1', item: 'Boulevard turf mowing & trimming (16 bi-weekly cuts × 24 acres)', unit: 'acre-cut', qty: 384, rate: 145, notes: '2-person zero-turn crew' },
        { id: 'est-2', item: 'Shrub bed weeding, edging & litter pick-up (14 medians)', unit: 'visit', qty: 16, rate: 840, notes: '' },
        { id: 'est-3', item: 'Bark mulch supply & install (gateway beds)', unit: 'cu yd', qty: 120, rate: 118, notes: 'Includes delivery from Saanich depot' },
        { id: 'est-4', item: 'Traffic control signage & supervisor QA', unit: 'hour', qty: 48, rate: 98, notes: '' },
      ],
      notes: 'Review mulch hauling quote before pressing Apply to copy total into bid price.',
    }),
    makeApp({
      id: 202,
      opportunityId: 102,
      status: 'ready',
      channel: 'portal',
      subject: 'Tender – ITT PRK-26-07 Sports Field Mowing and Turf Maintenance',
      body: coverLetter('ITT PRK-26-07 – Sports Field Mowing and Turf Maintenance'),
      priceTotal: 112_400,
      priceNotes: 'Includes weekly mowing (26 weeks), spring & fall deep-tine aeration, and sand top dressing. Plus GST.',
      checklist: [
        { key: 'site_meeting', label: 'Attend mandatory site walkthrough', detail: 'Westhills Stadium parking lot', done: true, required: true },
        { key: 'bid_bond', label: 'Include 10% bid bond letter', detail: 'Pacific Coast Commercial Mutual', done: true, required: true },
      ],
      missing: [],
      estimateLines: [
        { id: 'est-5', item: 'Weekly sports field mowing (8 fields × 26 weeks)', unit: 'visit', qty: 26, rate: 2800, notes: '' },
        { id: 'est-6', item: 'Deep-tine aeration & sand top dressing (spring & fall)', unit: 'acre', qty: 32, rate: 1237.5, notes: '' },
      ],
    }),
    makeApp({
      id: 203,
      opportunityId: 108,
      status: 'submitted',
      channel: 'email',
      toEmail: 'parks@esquimalt.example',
      subject: 'Quotation – ESQ-26-14 Memorial Park Garden Maintenance',
      body: coverLetter('ESQ-26-14 – Memorial Park Garden Maintenance'),
      priceTotal: 22_800,
      submittedAt: iso(-19 * DAY),
      submittedVia: 'E-mail to parks@esquimalt.example',
      submissionRef: 'ESQ-2026-814',
      notes: 'Follow up with Esquimalt Parks if no notice of award by Friday.',
    }),
    makeApp({
      id: 204,
      opportunityId: 109,
      status: 'won',
      channel: 'portal',
      subject: 'Proposal – SD61-26-18 School Grounds Maintenance',
      body: coverLetter('SD61-26-18 – School Grounds Maintenance and Landscaping Services'),
      priceTotal: 132_000,
      submittedAt: iso(-44 * DAY),
      submittedVia: 'BC Bid',
      submissionRef: 'BCB-778812',
      notes: 'Awarded 2-year term starting April 1.',
    }),
    makeApp({
      id: 205,
      opportunityId: 110,
      status: 'lost',
      channel: 'portal',
      subject: 'Tender – OB-26-04 Municipal Boulevard Turf & Hedge Maintenance',
      body: coverLetter('OB-26-04 – Municipal Boulevard Turf & Hedge Maintenance'),
      priceTotal: 54_200,
      submittedAt: iso(-31 * DAY),
      submittedVia: 'Online portal',
      submissionRef: 'OB-26-04-009',
      notes: 'Came in second by 8.8% — debrief noted strong technical score.',
    }),
  ];

  // Link application summaries back onto opportunities
  for (const opp of opportunities) {
    const app = applications.find((a) => a.opportunityId === opp.id);
    opp.application = app ? { id: app.id, status: app.status } : null;
  }

  const awards: Award[] = [
    {
      id: 301,
      opportunityId: 109,
      noticeOpportunityId: null,
      orgKey: 'school district no 61',
      refKey: 'sd61-26-18',
      title: 'RFP 2026-18 – School Grounds Maintenance and Landscaping Services',
      winner: 'Garry Oak Landscapes Ltd.',
      amount: 132_000,
      amountText: '$132,000',
      awardedOn: iso(-30 * DAY).slice(0, 10),
      url: '',
      excerpt: 'Awarded to Garry Oak Landscapes Ltd. for $132,000.',
      origin: 'manual',
      status: 'confirmed',
      notes: 'Two-year maintenance contract.',
      updatedAt: iso(-30 * DAY),
    },
    {
      id: 302,
      opportunityId: 110,
      noticeOpportunityId: null,
      orgKey: 'district of oak bay',
      refKey: 'ob-26-04',
      title: 'ITT OB-26-04 – Municipal Boulevard Turf & Hedge Maintenance',
      winner: 'Island Turf & Grounds Inc.',
      amount: 49_800,
      amountText: '$49,800',
      awardedOn: iso(-20 * DAY).slice(0, 10),
      url: '',
      excerpt: 'Contract awarded to Island Turf & Grounds Inc. at $49,800.',
      origin: 'manual',
      status: 'confirmed',
      notes: 'Our bid was $54,200 (+8.8%).',
      updatedAt: iso(-20 * DAY),
    },
  ];

  const calendarEvents: CalendarEventRecord[] = [
    {
      id: 401,
      opportunityId: 101,
      opportunityTitle: opportunities[0]!.title,
      title: 'Saanich RFQ 26-140 Questions Deadline',
      kind: 'questions_deadline',
      startsAt: iso(2 * DAY + 3 * HOUR),
      location: 'purchasing@saanich.example',
      notes: 'Confirm whether bark mulch staging area is provided at Saanich Public Works Yard.',
      completed: false,
    },
    {
      id: 402,
      opportunityId: 102,
      opportunityTitle: opportunities[1]!.title,
      title: 'Mandatory Site Walkthrough – Langford Sports Fields',
      kind: 'site_meeting',
      startsAt: iso(5 * DAY + 1 * HOUR),
      location: 'Westhills Stadium Parking Lot, 1089 Langford Pkwy, Langford, BC',
      notes: 'Bring field measurement wheel and sign attendance sheet with City of Langford Parks.',
      completed: false,
    },
    {
      id: 403,
      opportunityId: 103,
      opportunityTitle: opportunities[2]!.title,
      title: 'Beacon Hill & Inner Harbour Bed Inspection',
      kind: 'site_meeting',
      startsAt: iso(6 * DAY + 2 * HOUR),
      location: 'Beacon Hill Park Maintenance Yard, Victoria, BC',
      notes: 'Optional site walk to review irrigation controller zones and bed square footage.',
      completed: false,
    },
    {
      id: 404,
      opportunityId: 108,
      opportunityTitle: opportunities[7]!.title,
      title: 'Esquimalt Memorial Park Pre-Bid Walkthrough',
      kind: 'site_meeting',
      startsAt: iso(-24 * DAY),
      location: 'Memorial Park, Esquimalt Rd, Esquimalt, BC',
      notes: 'Attended by Sam Rivera; site photos archived.',
      completed: true,
    },
  ];

  const automation: AutomationSettings = automationSchema.parse({
    mode: 'prepare',
    notifyEmail: 'bids@garryoaklandscapes.example',
  });

  const region: RegionSettings = {
    places: [
      'Victoria',
      'Saanich',
      'Oak Bay',
      'Esquimalt',
      'View Royal',
      'Langford',
      'Colwood',
      'Metchosin',
      'Sooke',
      'Sidney',
      'North Saanich',
      'Central Saanich',
      'Highlands',
    ],
    excludePlaces: ['Salt Spring Island', 'Port Renfrew', 'Kelowna', 'Kamloops'],
    organizations: ['Capital Regional District', 'School District No. 61', 'University of Victoria', 'Royal Roads University'],
  };

  return {
    profile,
    opportunities,
    applications,
    awards,
    calendarEvents,
    sources: initialSources(),
    automation,
    region,
  };
}
