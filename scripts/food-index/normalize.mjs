// Pure INDB-row → index-entry normalization. Shared by the build script and tests.
// INDB has no B12 column (B1–B9 only): b12 is set to 0. The curated staples overlay
// (milk, yogurt, egg — with real B12 values) compensates for key dietary sources.

const n = (v) => {
  const x = typeof v === "string" ? parseFloat(v) : v;
  return Number.isFinite(x) ? x : 0;
};

export function deriveServingGrams(per100Kcal, servingKcal) {
  if (per100Kcal < 0.01 || !(servingKcal > 0)) return 100;
  return Math.round((servingKcal / per100Kcal) * 100);
}

/** @returns normalized entry or null when the row is unusable */
export function normalizeIndbRow(row) {
  if (!row || !row.food_code || !row.food_name) return null;
  const per100g = {
    calories: n(row.energy_kcal),
    protein: n(row.protein_g),
    carbs: n(row.carb_g),
    fat: n(row.fat_g),
    fiber: n(row.fibre_g),
    sugar: n(row.freesugar_g),
    saturatedFat: n(row.sfa_mg) / 1000,
    iron: n(row.iron_mg),
    zinc: n(row.zinc_mg),
    magnesium: n(row.magnesium_mg),
    calcium: n(row.calcium_mg),
    b12: 0, // absent from INDB — see header note
    vitaminD: (n(row.vitd2_ug) + n(row.vitd3_ug)) * 40, // µg → IU
    folate: n(row.folate_ug),
    potassium: n(row.potassium_mg),
    sodium: n(row.sodium_mg),
  };
  const servings = [];
  const unit = typeof row.servings_unit === "string" ? row.servings_unit.trim() : "";
  if (unit) {
    servings.push({
      unit,
      label: `1 ${unit}`,
      grams: deriveServingGrams(per100g.calories, n(row.unit_serving_energy_kcal)),
    });
  }
  return {
    id: `indb:${row.food_code}`,
    name: String(row.food_name).trim(),
    aliases: [],
    source: "INDB 2024.11 (Vijayakumar et al. 2024)",
    per100g,
    servings,
  };
}
