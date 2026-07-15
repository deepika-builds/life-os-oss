"use client";

import { useState } from "react";
import { PLANS } from "@/lib/billing/plans";

const FREE = PLANS.free;
const PRO = PLANS.pro;

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;

export default function PricingPage() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upgrade() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/billing/create-subscription", {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not start checkout");
      if (data.shortUrl) {
        window.location.href = data.shortUrl;
      } else {
        throw new Error("No checkout URL returned");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-bg px-5 py-16">
      <div className="mx-auto max-w-3xl">
        <header className="mb-10 text-center">
          <h1 className="font-display text-4xl font-bold text-text-primary">
            Simple pricing
          </h1>
          <p className="mt-3 text-text-secondary">
            Track meals, cycle, and wellness by voice or photo. Start free,
            upgrade when you need more.
          </p>
        </header>

        <div className="grid gap-5 sm:grid-cols-2">
          {/* Free */}
          <section className="rounded-3xl border border-border bg-surface p-7">
            <h2 className="font-display text-2xl font-semibold text-text-primary">
              {FREE.name}
            </h2>
            <p className="mt-1 text-3xl font-bold text-text-primary">₹0</p>
            <p className="text-sm text-text-subtle">forever</p>
            <ul className="mt-6 space-y-2 text-sm text-text-secondary">
              <li>• {FREE.quota.voiceMinutes} voice minutes / month</li>
              <li>• {FREE.quota.aiCalls} photo &amp; AI logs / month</li>
              <li>• Full tracking: nutrition, cycle, wellness, skincare, fitness</li>
              <li>• Your data, exportable</li>
            </ul>
          </section>

          {/* Pro */}
          <section className="rounded-3xl border-2 border-accent bg-bg p-7">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-2xl font-semibold text-text-primary">
                {PRO.name}
              </h2>
              <span className="rounded-full bg-accent px-2.5 py-1 text-xs font-medium text-accent-ink">
                Most features
              </span>
            </div>
            <p className="mt-1 text-3xl font-bold text-text-primary">
              {rupees(PRO.pricePaise)}
              <span className="text-base font-normal text-text-subtle">
                {" "}
                / month
              </span>
            </p>
            <ul className="mt-6 space-y-2 text-sm text-text-secondary">
              <li>• {PRO.quota.voiceMinutes} voice minutes / month</li>
              <li>• {PRO.quota.aiCalls} photo &amp; AI logs / month</li>
              <li>• Priority voice (lower latency)</li>
              <li>• Everything in Free</li>
            </ul>
            <button
              onClick={upgrade}
              disabled={loading}
              className="mt-7 w-full rounded-2xl bg-accent py-3 font-semibold text-accent-ink transition hover:opacity-90 disabled:bg-surface disabled:text-text-subtle disabled:cursor-not-allowed"
            >
              {loading ? "Starting checkout…" : "Upgrade to Pro"}
            </button>
            {error && (
              <p className="mt-3 text-center text-xs text-status-red">{error}</p>
            )}
          </section>
        </div>

        <p className="mt-8 text-center text-xs text-text-subtle">
          Payments are processed securely by Razorpay. Cancel anytime. Prices in
          INR, inclusive of applicable taxes.
        </p>
      </div>
    </main>
  );
}
