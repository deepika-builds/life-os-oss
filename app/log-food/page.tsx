"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { VoiceInput } from "@/components/voice-input";
import { FoodLogForm } from "@/components/food-log-form";
import { QuickLogGrid } from "@/components/quick-log-grid";
import { ImageInput } from "@/components/image-input";
import { NutritionBreakdown } from "@/components/nutrition-breakdown";
import type { AnalyzedFood, FoodItem, FoodAnalysisResult } from "@/lib/types";
import { localDateString } from "@/lib/date";

// Gate client-side error logging behind dev so production builds don't ship
// console noise. lib/ is off-limits, so this lives inline.
function logError(...args: unknown[]) {
  if (process.env.NODE_ENV !== "production") {
    console.error(...args);
  }
}

type Tab = "manual" | "voice" | "quick" | "photo" | "search";
type MealType = "Breakfast" | "Mid Morning Snack" | "Lunch" | "Dinner" | "Evening Snack" | "Snack" | "Supplement";

export default function LogFoodPage() {
  const [tab, setTab] = useState<Tab>(() => {
    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const t = params.get("tab");
      if (t && ["manual", "voice", "quick", "photo", "search"].includes(t)) {
        return t as Tab;
      }
    }
    return "manual";
  });
  const [mealType, setMealType] = useState<MealType>("Lunch");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isLogging, setIsLogging] = useState(false);
  const [analyzed, setAnalyzed] = useState<AnalyzedFood[] | null>(null);
  const [saveFlags, setSaveFlags] = useState<boolean[]>([]);
  const [savedFoods, setSavedFoods] = useState<FoodItem[]>([]);
  const [success, setSuccess] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<AnalyzedFood[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const searchTimeout = useRef<NodeJS.Timeout | null>(null);

  // Load saved foods for quick log
  useEffect(() => {
    fetch("/api/foods")
      .then((r) => r.json())
      .then(setSavedFoods)
      .catch((error) => logError("Failed to load foods:", error));
  }, []);

  // Auto-detect meal type from time of day
  useEffect(() => {
    const hour = new Date().getHours();
    if (hour < 10) setMealType("Breakfast");
    else if (hour < 12) setMealType("Mid Morning Snack");
    else if (hour < 14) setMealType("Lunch");
    else if (hour < 17) setMealType("Evening Snack");
    else if (hour < 20) setMealType("Dinner");
    else setMealType("Snack");
  }, []);

  const analyzeText = async (text: string) => {
    setIsAnalyzing(true);
    try {
      const res = await fetch("/api/nutrition/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, inputMethod: tab === "voice" ? "Voice" : "Manual" }),
      });
      const data: FoodAnalysisResult = await res.json();
      setAnalyzed(data.items);
      setSaveFlags(data.items.map(() => false));
    } catch (error) {
      logError("Analysis failed:", error);
      alert("Failed to analyze food. Please try again.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleImageResult = (items: AnalyzedFood[]) => {
    setAnalyzed(items);
    setSaveFlags(items.map(() => false));
  };

  const debouncedSearch = useCallback((query: string) => {
    if (searchTimeout.current) clearTimeout(searchTimeout.current);
    if (!query.trim()) {
      setSearchResults([]);
      setIsSearching(false);
      return;
    }
    setIsSearching(true);
    searchTimeout.current = setTimeout(async () => {
      try {
        const res = await fetch(`/api/foods/search?q=${encodeURIComponent(query.trim())}`);
        const data: AnalyzedFood[] = await res.json();
        setSearchResults(data);
      } catch {
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 500);
  }, []);

  const handleSearchInput = (value: string) => {
    setSearchQuery(value);
    debouncedSearch(value);
  };

  const handleSearchSelect = (item: AnalyzedFood) => {
    setAnalyzed([item]);
    setSaveFlags([!item.matchedFoodId]);
  };

  const handleQuickLogMultiple = (foods: FoodItem[]) => {
    const items: AnalyzedFood[] = foods.map((food) => ({
      name: food.name,
      quantity: 1,
      portionDescription: food.customPortion,
      servingSize: food.servingSize,
      nutrients: food.nutrients,
      confidence: "high" as const,
      matchedFoodId: food.id,
    }));
    setAnalyzed(items);
    setSaveFlags(items.map(() => false));
  };

  const confirmLog = async (adjustedItems?: AnalyzedFood[]) => {
    const itemsToLog = adjustedItems || analyzed;
    if (!itemsToLog) return;
    setIsLogging(true);
    try {
      const urlParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
      const today = urlParams?.get("date") ?? localDateString();
      const res = await fetch("/api/nutrition/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: today,
          mealType,
          inputMethod: tab === "voice" ? "Voice" : tab === "quick" || tab === "search" ? "Quick Log" : tab === "photo" ? "Image" : "Manual",
          items: itemsToLog.map((item, idx) => ({
            foodItemId: item.matchedFoodId,
            name: item.name,
            quantity: item.quantity,
            portionDescription: item.portionDescription,
            servingSize: item.servingSize,
            nutrients: item.nutrients,
            saveToLibrary: saveFlags[idx],
          })),
        }),
      });

      if (res.ok) {
        setSuccess(true);
        setAnalyzed(null);
        // Refresh saved foods
        fetch("/api/foods").then((r) => r.json()).then(setSavedFoods);
        setTimeout(() => setSuccess(false), 2000);
      }
    } catch (error) {
      logError("Logging failed:", error);
      alert("Failed to log meal. Please try again.");
    } finally {
      setIsLogging(false);
    }
  };

  const MEAL_TYPES: MealType[] = ["Breakfast", "Mid Morning Snack", "Lunch", "Dinner", "Evening Snack", "Snack", "Supplement"];
  const TABS: { key: Tab; label: string }[] = [
    { key: "manual", label: "Type" },
    { key: "voice", label: "Voice" },
    { key: "quick", label: "Quick" },
    { key: "search", label: "Search" },
    { key: "photo", label: "Photo" },
  ];

  return (
    <main className="px-6 pt-12 pb-24">
      <h1 className="text-2xl font-semibold mb-6">Log Food</h1>

      {success && (
        <div className="bg-status-green/10 text-status-green border border-status-green/20 rounded-lg p-3 mb-4 text-sm font-medium text-center">
          Meal logged successfully
        </div>
      )}

      {/* Meal type selector */}
      <div className="flex gap-2 mb-6 overflow-x-auto">
        {MEAL_TYPES.map((type) => (
          <button
            key={type}
            onClick={() => setMealType(type)}
            className={`px-4 py-2 rounded-full text-sm whitespace-nowrap transition-colors ${
              mealType === type
                ? "bg-text-primary text-white"
                : "bg-gray-100 text-text-subtle"
            }`}
          >
            {type}
          </button>
        ))}
      </div>

      {/* Show breakdown if analysis complete */}
      {analyzed ? (
        <NutritionBreakdown
          items={analyzed}
          onConfirm={confirmLog}
          onCancel={() => setAnalyzed(null)}
          onToggleSave={(idx) => {
            const next = [...saveFlags];
            next[idx] = !next[idx];
            setSaveFlags(next);
          }}
          saveFlags={saveFlags}
        />
      ) : (
        <>
          {/* Input mode tabs */}
          <div className="flex border-b border-border mb-6">
            {TABS.map(({ key, label }) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`flex-1 pb-3 text-sm font-medium transition-colors ${
                  tab === key
                    ? "text-text-primary border-b-2 border-text-primary"
                    : "text-text-subtle"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Tab content */}
          {tab === "manual" && (
            <FoodLogForm onSubmit={analyzeText} disabled={isAnalyzing} />
          )}
          {tab === "voice" && (
            <VoiceInput onResult={analyzeText} disabled={isAnalyzing} />
          )}
          {tab === "quick" && (
            <QuickLogGrid foods={savedFoods} onSelectMultiple={handleQuickLogMultiple} />
          )}
          {tab === "search" && (
            <div className="space-y-4">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => handleSearchInput(e.target.value)}
                placeholder="Search any food (e.g. paneer tikka, masala dosa)..."
                className="w-full bg-surface rounded-2xl px-4 py-3 text-sm focus:outline-none focus:ring-1 focus:ring-text-primary placeholder:text-text-subtle"
                autoFocus
              />
              {isSearching && (
                <div className="flex items-center justify-center py-8">
                  <div className="w-5 h-5 border-2 border-text-primary border-t-transparent rounded-full animate-spin" />
                  <span className="ml-2 text-sm text-text-subtle">Searching...</span>
                </div>
              )}
              {!isSearching && searchResults.length > 0 && (
                <div className="space-y-2">
                  {searchResults.map((item, i) => (
                    <button
                      key={`${item.name}-${i}`}
                      onClick={() => handleSearchSelect(item)}
                      className="w-full bg-surface rounded-2xl p-4 text-left transition-all active:scale-[0.98]"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-sm font-semibold flex items-center gap-1.5">
                            {item.name}
                            {item.matchedFoodId && (
                              <span className="text-status-green text-xs" title="Saved in your library">
                                &#10003;
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-text-subtle mt-0.5">
                            {item.portionDescription} &middot; {item.servingSize}g
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-sm font-bold">{item.nutrients.calories}</p>
                          <p className="text-[10px] text-text-subtle">kcal</p>
                        </div>
                      </div>
                      <div className="flex gap-3 mt-2 text-[10px] text-text-subtle">
                        <span>P: {item.nutrients.protein}g</span>
                        <span>C: {item.nutrients.carbs}g</span>
                        <span>F: {item.nutrients.fat}g</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
              {!isSearching && searchQuery.trim() && searchResults.length === 0 && (
                <p className="text-sm text-text-subtle text-center py-8">
                  No results found. Try a different search term.
                </p>
              )}
              {!searchQuery.trim() && (
                <p className="text-sm text-text-subtle text-center py-8">
                  Search for any food to get nutrition estimates powered by AI.
                </p>
              )}
            </div>
          )}
          {tab === "photo" && (
            <ImageInput onResult={handleImageResult} disabled={isAnalyzing} />
          )}
        </>
      )}
    </main>
  );
}
