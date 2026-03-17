"use client";

import { useState, useEffect } from "react";
import { VoiceInput } from "@/components/voice-input";
import { FoodLogForm } from "@/components/food-log-form";
import { QuickLogGrid } from "@/components/quick-log-grid";
import { ImageInput } from "@/components/image-input";
import { NutritionBreakdown } from "@/components/nutrition-breakdown";
import type { AnalyzedFood, FoodItem, FoodAnalysisResult } from "@/lib/types";

type Tab = "manual" | "voice" | "quick" | "photo";
type MealType = "Breakfast" | "Lunch" | "Dinner" | "Snack" | "Whey";

export default function LogFoodPage() {
  const [tab, setTab] = useState<Tab>("manual");
  const [mealType, setMealType] = useState<MealType>("Lunch");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isLogging, setIsLogging] = useState(false);
  const [analyzed, setAnalyzed] = useState<AnalyzedFood[] | null>(null);
  const [saveFlags, setSaveFlags] = useState<boolean[]>([]);
  const [savedFoods, setSavedFoods] = useState<FoodItem[]>([]);
  const [success, setSuccess] = useState(false);

  // Load saved foods for quick log
  useEffect(() => {
    fetch("/api/foods")
      .then((r) => r.json())
      .then(setSavedFoods)
      .catch(console.error);
  }, []);

  // Auto-detect meal type from time of day
  useEffect(() => {
    const hour = new Date().getHours();
    if (hour < 10) setMealType("Breakfast");
    else if (hour < 14) setMealType("Lunch");
    else if (hour < 17) setMealType("Snack");
    else setMealType("Dinner");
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
      console.error("Analysis failed:", error);
      alert("Failed to analyze food. Please try again.");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleImageResult = (items: AnalyzedFood[]) => {
    setAnalyzed(items);
    setSaveFlags(items.map(() => false));
  };

  const handleQuickLog = (food: FoodItem) => {
    setAnalyzed([
      {
        name: food.name,
        quantity: 1,
        portionDescription: food.customPortion,
        servingSize: food.servingSize,
        nutrients: food.nutrients,
        confidence: "high" as const,
        matchedFoodId: food.id,
      },
    ]);
    setSaveFlags([false]);
  };

  const confirmLog = async () => {
    if (!analyzed) return;
    setIsLogging(true);
    try {
      const today = new Date().toISOString().split("T")[0];
      const res = await fetch("/api/nutrition/log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: today,
          mealType,
          inputMethod: tab === "voice" ? "Voice" : tab === "quick" ? "Quick Log" : tab === "photo" ? "Image" : "Manual",
          items: analyzed.map((item, idx) => ({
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
      console.error("Logging failed:", error);
      alert("Failed to log meal. Please try again.");
    } finally {
      setIsLogging(false);
    }
  };

  const MEAL_TYPES: MealType[] = ["Breakfast", "Lunch", "Dinner", "Snack", "Whey"];
  const TABS: { key: Tab; label: string }[] = [
    { key: "manual", label: "Type" },
    { key: "voice", label: "Voice" },
    { key: "quick", label: "Quick" },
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
            <QuickLogGrid foods={savedFoods} onSelect={handleQuickLog} />
          )}
          {tab === "photo" && (
            <ImageInput onResult={handleImageResult} disabled={isAnalyzing} />
          )}
        </>
      )}
    </main>
  );
}
