// ── Nutrition ──────────────────────────────────────────────
export interface NutrientValues {
  calories: number; protein: number; carbs: number; fat: number;
  fiber: number; sugar: number; saturatedFat: number;
  iron: number; zinc: number; magnesium: number; calcium: number;
  b12: number; vitaminD: number; folate: number; potassium: number; sodium: number;
}

export interface FoodItem {
  id: string; name: string;
  category: "Breakfast" | "Lunch" | "Dinner" | "Snack" | "Beverage";
  cuisine: "South Indian" | "Andhra" | "North Indian" | "Continental" | "Other";
  servingSize: number; customPortion: string;
  nutrients: NutrientValues;
  frequency: "Daily Staple" | "Regular" | "Occasional";
  source: "Home-cooked" | "Restaurant" | "Packaged";
  brand?: string; notes?: string;
}

export interface MealLogItem {
  id: string; parentLogId: string; foodItemId: string;
  foodItem?: FoodItem; quantity: number; portionDescription: string;
  nutrients: NutrientValues;
}

export interface DailyNutritionLog {
  id: string; date: string; name?: string;
  mealType: "Breakfast" | "Mid Morning Snack" | "Lunch" | "Dinner" | "Evening Snack" | "Snack" | "Supplement";
  inputMethod: "Voice" | "Image" | "Quick Log" | "Manual";
  nutrients: NutrientValues; hungerLevel?: 1 | 2 | 3 | 4 | 5;
  notes?: string; items?: MealLogItem[];
}

export interface DailyTotals {
  date: string; nutrients: NutrientValues; meals: DailyNutritionLog[];
  targets: NutrientValues; remaining: NutrientValues;
}

export interface HealthProfile {
  id: string; weight: number; height: number; age: number;
  bodyFatPercent: number; muscleMass: number; bmr: number; tdee: number;
  calorieTarget: number; proteinTarget: number; satFatLimit: number;
  stepGoal: number; targetWeight: number; targetBodyFatPercent: number;
}

export interface AnalyzedFood {
  name: string; quantity: number; portionDescription: string; servingSize: number;
  nutrients: NutrientValues; confidence: "high" | "medium" | "low";
  matchedFoodId?: string;
}

export interface FoodAnalysisResult {
  items: AnalyzedFood[]; rawInput: string; inputMethod: "Voice" | "Manual" | "Image";
}

export interface LogMealRequest {
  date: string; mealType: DailyNutritionLog["mealType"];
  inputMethod: DailyNutritionLog["inputMethod"];
  items: {
    foodItemId?: string; name: string; quantity: number;
    portionDescription: string; servingSize: number;
    nutrients: NutrientValues; saveToLibrary?: boolean;
  }[];
  hungerLevel?: 1 | 2 | 3 | 4 | 5; notes?: string;
}

export interface AnalyzeFoodRequest { text: string; inputMethod: "Voice" | "Manual"; }
