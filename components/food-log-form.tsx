"use client";

import { useState } from "react";

interface FoodLogFormProps {
  onSubmit: (text: string) => void;
  disabled?: boolean;
}

export function FoodLogForm({ onSubmit, disabled }: FoodLogFormProps) {
  const [text, setText] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (text.trim()) {
      onSubmit(text.trim());
      setText("");
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Describe your meal... e.g., '2 idlis with sambar and coconut chutney'"
        className="w-full border border-border rounded-lg p-3 text-sm bg-white resize-none focus:outline-none focus:ring-1 focus:ring-text-primary"
        rows={3}
        disabled={disabled}
      />
      <button
        type="submit"
        disabled={disabled || !text.trim()}
        className="w-full py-3 bg-text-primary text-white rounded-lg font-medium disabled:opacity-50 transition-opacity"
      >
        {disabled ? "Analyzing..." : "Analyze Food"}
      </button>
    </form>
  );
}
