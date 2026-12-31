/** Employer-operated public job boards. Load through the jobs snapshot, outside the news ranking. */
import { canonicalUrl, fetchJson, stripHtml } from "./util.js";

const PER_BOARD = 45;
const MAX_AGE = 90 * 86400000;

function openings(board, listings) {
  const now = Date.now();
  const seen = new Set();
  const result = [];
  for (const job of listings.sort((a, b) => Date.parse(b.published) - Date.parse(a.published))) {
    const published = Date.parse(job.published);
    if (!job.id || !job.title || !job.url || !Number.isFinite(published) || published > now || published < now - MAX_AGE) continue;
    if (job.deadline) {
      const close = /^\d{4}-\d{2}-\d{2}$/.test(job.deadline) ? job.deadline + "T23:59:59Z" : job.deadline;
      if (!(Date.parse(close) > now)) continue;
    }
    const url = canonicalUrl(job.url);
    if (!url.startsWith("https://") || seen.has(url)) continue;
    seen.add(url);
    const employer = job.employer || board;
    result.push({
      key: String(job.id), url, timestamp: job.published,
      title: stripHtml(job.title) + " · " + employer,
      summary: [job.location, job.workplace, job.type, job.pay, job.deadline && "Apply by " + job.deadline].filter(Boolean).join(" · ") || employer,
      tags: [employer, job.team, job.workplace, job.type].filter(Boolean),
      geo: job.country ? { country: job.country.toUpperCase() } : null,
      metrics: {
        employer, posting_id: String(job.id), location: job.location,
        employment_type: job.type, workplace: job.workplace, department: job.team,
        compensation: job.pay, deadline: job.deadline || undefined, experience: job.level,
      },
    });
    if (result.length === PER_BOARD) break;
  }
  return result;
}

function board(platform, slug, employer, url, parse) {
  return {
    id: "jobs_" + platform + "_" + slug.toLowerCase().replace(/[^a-z0-9]+/g, "_"),
    name: employer + " careers", url, providerFamily: employer,
    categoryId: "jobs", categoryLabel: "Jobs", kind: "job", priority: 2,
    delivery: "snapshot_json", ttlMinutes: 360,
    async collect() {
      return openings(employer, parse(await fetchJson(url)));
    },
  };
}

function greenhouse([slug, name]) {
  return board("greenhouse", slug, name, "https://boards-api.greenhouse.io/v1/boards/" + slug + "/jobs",
    data => data.jobs.map(row => ({
      id: row.id, title: row.title, employer: row.company_name, location: row.location?.name,
      published: row.first_published, deadline: row.application_deadline, url: row.absolute_url,
      type: row.metadata?.find(field => field.name === "Employment Type")?.value,
    })));
}

function ashby([slug, name]) {
  return board("ashby", slug, name, "https://api.ashbyhq.com/posting-api/job-board/" + slug + "?includeCompensation=true",
    data => data.jobs.filter(row => row.isListed === true).map(row => ({
      id: row.id, title: row.title, url: row.jobUrl, published: row.publishedAt,
      location: row.location, team: row.department, workplace: row.workplaceType,
      type: row.employmentType?.replace(/([a-z])([A-Z])/g, "$1 $2"),
      pay: row.compensation?.compensationTierSummary || undefined,
    })));
}

function smartRecruiters([slug, name]) {
  return board("smartrecruiters", slug, name, "https://api.smartrecruiters.com/v1/companies/" + slug + "/postings?limit=100",
    data => data.content.filter(row => row.visibility === "PUBLIC").map(row => ({
      id: row.id, title: row.name, employer: row.company?.name, published: row.releasedDate,
      url: "https://jobs.smartrecruiters.com/" + slug + "/" + row.id,
      location: row.location?.fullLocation, country: row.location?.country,
      workplace: row.location?.hybrid ? "Hybrid" : row.location?.remote ? "Remote" : undefined,
      type: row.typeOfEmployment?.label, team: row.department?.label, level: row.experienceLevel?.label,
    })));
}

const employers = {
  smartRecruiters: [
    ["BoschGroup", "Bosch Group"],
    ["AccorHotel", "Accor"],
    ["AECOM2", "AECOM"],
    ["SikaAG", "Sika"],
    ["Sgs", "SGS"],
    ["Eurofins", "Eurofins"],
    ["Dominos", "Domino's"],
    ["KIPP", "KIPP Public Schools"],
    ["NorthwesternMedicine", "Northwestern Medicine"],
    ["CityAndCountyOfSanFrancisco1", "City and County of San Francisco"],
    ["CityofPhiladelphia", "City of Philadelphia"],
    ["Deloitte6", "Deloitte"],
    ["Ubisoft2", "Ubisoft"],
    ["Wise", "Wise"],
    ["WesternDigital", "Western Digital"],
    ["ServiceNow", "ServiceNow"],
    ["TurnerTownsend", "Turner & Townsend"],
    ["Ramboll3", "Ramboll"],
    ["Vattenfall", "Vattenfall"],
    ["EgisGroup", "Egis"],
    ["SIXT", "Sixt"],
    ["Talan", "Talan"],
    ["TheWarehouseGroup1", "The Warehouse Group"],
    ["DeliveryHero", "Delivery Hero"],
    ["Grab", "Grab"],
    ["AveryDennison", "Avery Dennison"],
    ["LGCGroup", "LGC Group"],
    ["CERN", "CERN"],
    ["OECD", "OECD"],
    ["UniversityHealthNetwork", "University Health Network"],
    ["Sportradar", "Sportradar"],
    ["Continental", "Continental"],
    ["Santen", "Santen"],
    ["DrReddysLaboratoriesLimited", "Dr. Reddy's Laboratories"],
  ],
  greenhouse: [
    ["spacex", "SpaceX"],
    ["gitlab", "GitLab"],
    ["reddit", "Reddit"],
    ["duolingo", "Duolingo"],
    ["lyft", "Lyft"],
    ["airtable", "Airtable"],
    ["doordashusa", "DoorDash"],
    ["robinhood", "Robinhood"],
    ["twilio", "Twilio"],
    ["mongodb", "MongoDB"],
    ["okta", "Okta"],
    ["elastic", "Elastic"],
    ["grafanalabs", "Grafana Labs"],
    ["dropbox", "Dropbox"],
    ["datadog", "Datadog"],
    ["pinterest", "Pinterest"],
    ["brex", "Brex"],
    ["sofi", "SoFi"],
    ["affirm", "Affirm"],
    ["gusto", "Gusto"],
    ["toast", "Toast"],
    ["oscar", "Oscar Health"],
    ["andurilindustries", "Anduril"],
    ["rocketlab", "Rocket Lab"],
    ["lucidmotors", "Lucid Motors"],
    ["waymo", "Waymo"],
    ["coreweave", "CoreWeave"],
    ["samsara", "Samsara"],
    ["canonical", "Canonical"],
    ["cockroachlabs", "Cockroach Labs"],
    ["wikimedia", "Wikimedia Foundation"],
    ["mozilla", "Mozilla"],
    ["givewell", "GiveWell"],
    ["khanacademy", "Khan Academy"],
    ["greenhouse", "Greenhouse"],
    ["peloton", "Peloton"],
    ["hellofresh", "HelloFresh"],
    ["chime", "Chime"],
    ["monzo", "Monzo"],
    ["adyen", "Adyen"],
    ["contentful", "Contentful"],
    ["wolt", "Wolt"],
    ["wizinc", "Wiz"],
    ["rubrik", "Rubrik"],
    ["roblox", "Roblox"],
    ["epicgames", "Epic Games"],
    ["riotgames", "Riot Games"],
    ["flexport", "Flexport"],
    ["scaleai", "Scale AI"],
    ["carta", "Carta"],
    ["instacart", "Instacart"],
  ],
  ashby: [
    ["notion", "Notion"],
    ["ramp", "Ramp"],
    ["linear", "Linear"],
    ["replit", "Replit"],
    ["elevenlabs", "ElevenLabs"],
    ["cohere", "Cohere"],
    ["harvey", "Harvey"],
    ["supabase", "Supabase"],
    ["posthog", "PostHog"],
    ["synthesia", "Synthesia"],
    ["vanta", "Vanta"],
    ["clerk", "Clerk"],
    ["langchain", "LangChain"],
    ["quora", "Quora"],
    ["zip", "Zip"],
    ["watershed", "Watershed"],
    ["plane", "Plane"],
    ["1password", "1Password"],
    ["kraken.com", "Kraken"],
    ["snowflake", "Snowflake"],
    ["saronic", "Saronic"],
    ["lovable", "Lovable"],
    ["openrouter", "OpenRouter"],
    ["lemonade", "Lemonade"],
    ["decagon", "Decagon"],
    ["sentry", "Sentry"],
    ["warp", "Warp"],
  ],
};

export const OPENING_ADAPTERS = [
  ...employers.smartRecruiters.map(smartRecruiters),
  ...employers.greenhouse.map(greenhouse),
  ...employers.ashby.map(ashby),
];
