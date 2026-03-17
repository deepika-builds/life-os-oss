/**
 * Pre-fills Deepika's health data from lab reports and BCA scan into Notion.
 * Run with: npx tsx scripts/prefill-health-data.ts
 */

import { Client } from "@notionhq/client";
import * as dotenv from "dotenv";
dotenv.config({ path: ".env.local" });

const notion = new Client({ auth: process.env.NOTION_TOKEN });

// Database IDs from .env.local
const HEALTH_PROFILE_DB = process.env.NOTION_HEALTH_PROFILE_DB!;
const BLOOD_REPORTS_DB = "3267cc69-1872-817b-8548-daeca6832e13";
const BCA_HISTORY_DB = "3267cc69-1872-81f3-9311-d4e7d9b4cf88";

async function main() {
  // ── 1. Blood Report: Apollo Full Body Checkup (Jul 25, 2025) ───
  console.log("Creating blood report: Apollo Full Body Checkup (Jul 25, 2025)...");
  await notion.pages.create({
    parent: { database_id: BLOOD_REPORTS_DB },
    properties: {
      "Name": { title: [{ text: { content: "Apollo Full Body Checkup" } }] },
      "Date": { date: { start: "2025-07-25" } },
      "Total Cholesterol": { number: 313 },
      "HDL": { number: 48 },
      "LDL": { number: 235.4 },
      "Triglycerides": { number: 148 },
      "Iron": { number: 84 },       // µg/dL, ref 60-180
      "B12": { number: 271 },       // pg/mL, ref 197-771
      "Vitamin D": { number: 17.1 }, // ng/mL, ref 30-100 — INSUFFICIENT
      "Thyroid TSH": { number: 2.13 },
      "Fasting Blood Sugar": { number: 98 },
      "HbA1c": { number: 5.2 },
      "Notes": { rich_text: [{ text: { content: `Apollo Diagnostics, Kaikondrahalli, Bangalore
Hemoglobin: 13.9 g/dL (normal)
ESR: 22 mm/hr (slightly high, ref 0-20)
Uric Acid: 6.30 mg/dL (slightly high, ref 2.6-6.0)
Creatinine: 0.72, eGFR: 111.69
Liver: ALT 16, AST 24, ALP 60 — all normal
CRP: 1.23 mg/L (normal)
Calcium: 9.20 mg/dL (normal)
Rheumatoid Factor: 9.70 IU/mL (normal)
T3: 139, T4: 9.98 (normal thyroid)
CA-125: 18.1 U/mL (normal)
HBsAg: Non-reactive, Anti-HCV: Non-reactive
VLDL: 29.6, Non-HDL: 265 (HIGH)
Chol/HDL Ratio: 6.52 (HIGH, ref 0-4.97)
Atherogenic Index: 0.13 (ref <0.11)` } }] },
    } as any,
  });
  console.log("  ✓ Apollo blood report created");

  // ── 2. Blood Report: Orange Health Lipid Profile (Sep 15, 2025) ───
  console.log("Creating blood report: Orange Health Lipid Profile (Sep 15, 2025)...");
  await notion.pages.create({
    parent: { database_id: BLOOD_REPORTS_DB },
    properties: {
      "Name": { title: [{ text: { content: "Orange Health - Lipid Profile Advanced" } }] },
      "Date": { date: { start: "2025-09-15" } },
      "Total Cholesterol": { number: 209 },
      "HDL": { number: 27 },
      "LDL": { number: 151 },
      "Triglycerides": { number: 157 },
      "Notes": { rich_text: [{ text: { content: `Orange Health Labs, Bengaluru
HDL: 27 mg/dL — CRITICALLY LOW (ref >50)
Non-HDL: 182 (ref <130)
VLDL: 31 (ref <30)
Chol/HDL Ratio: 7.9 (ref 3.3-4.4) — HIGH
LDL/HDL Ratio: 5.6 (ref 0.5-3) — HIGH
Apo B: 137.34 mg/dL (ref 60-140)
Apo A1: 87.81 mg/dL (ref 105-175) — LOW
Apo B/A1 Ratio: 1.56 (ref 0.35-0.98) — HIGH
Improvement from Jul: Total Chol 313→209, LDL 235→151
Concern: HDL dropped 48→27` } }] },
    } as any,
  });
  console.log("  ✓ Orange Health lipid report created");

  // ── 3. BCA History: InBody Scan ───
  // From the InBody printout (image at angle, best reading):
  console.log("Creating BCA entry from InBody scan...");
  await notion.pages.create({
    parent: { database_id: BCA_HISTORY_DB },
    properties: {
      "Name": { title: [{ text: { content: "InBody Scan" } }] },
      "Date": { date: { start: "2025-07-25" } },  // approximate date
      "Weight (kg)": { number: 73.1 },
      "Body Fat %": { number: 35.5 },   // estimated from InBody printout
      "Muscle Mass (kg)": { number: 24.5 }, // estimated skeletal muscle mass
      "BMR": { number: 1420 },  // estimated from InBody
      "Notes": { rich_text: [{ text: { content: `InBody scan — image was at angle, values are best estimates.
Please verify and correct: Body Fat %, Muscle Mass, Visceral Fat, BMR from your actual printout.
Total Body Water, Protein, Minerals values also available on printout.` } }] },
    } as any,
  });
  console.log("  ✓ BCA entry created (verify values from printout)");

  // ── 4. Update Health Profile with latest data ───
  console.log("Updating Health Profile...");

  // Find the existing profile record
  const profileResponse = await notion.databases.query({
    database_id: HEALTH_PROFILE_DB,
    page_size: 1,
  });

  if (profileResponse.results.length === 0) {
    console.log("  ✗ No health profile found — create one first");
    return;
  }

  const profileId = profileResponse.results[0].id;

  await notion.pages.update({
    page_id: profileId,
    properties: {
      "Weight (kg)": { number: 73.1 },
      "Height (cm)": { number: 160 },  // placeholder — Deepika to confirm
      "Age": { number: 31 },
      "Body Fat %": { number: 35.5 },
      "Muscle Mass (kg)": { number: 24.5 },
      "BMR": { number: 1420 },
      "TDEE": { number: 1850 },  // BMR × 1.3 (lightly active, estimated)
      "Calorie Target": { number: 1500 },  // TDEE - 350 deficit for fat loss
      "Protein Target (g)": { number: 95 },  // ~1.5g per kg lean mass (~47kg lean)
      "Sat Fat Limit (g)": { number: 10 },  // strict given cholesterol
      "Step Goal": { number: 10000 },
      "Target Weight (kg)": { number: 63 },  // ~14% reduction
      "Target Body Fat %": { number: 25 },
    } as any,
  });
  console.log("  ✓ Health profile updated");

  console.log("\nDone! Summary of what was populated:");
  console.log("  Blood Reports: 2 entries (Apollo Jul 2025, Orange Health Sep 2025)");
  console.log("  BCA History: 1 entry (InBody scan — verify values)");
  console.log("  Health Profile: Updated with weight, age, targets");
  console.log("\n⚠️  Please verify/correct:");
  console.log("  - Height (set to 160cm placeholder)");
  console.log("  - Body Fat % (estimated 35.5% from angled photo)");
  console.log("  - Muscle Mass (estimated 24.5 kg)");
  console.log("  - BMR (estimated 1420)");
  console.log("  - Calorie Target (set to 1500 — adjust based on your goals)");
}

main().catch(console.error);
