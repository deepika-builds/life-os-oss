"use client";

interface ProviderPickerProps {
  lastUsed: "gemini" | "openai" | null;
  onPick: (provider: "gemini" | "openai") => void;
  onCancel: () => void;
}

export function ProviderPicker({ lastUsed, onPick, onCancel }: ProviderPickerProps) {
  return (
    <div className="flex flex-col items-center gap-5 py-4">
      <p className="text-xs text-text-subtle uppercase tracking-widest">Pick a voice</p>

      <div className="flex gap-4 w-full">
        <button
          onClick={() => onPick("gemini")}
          className={`flex-1 flex flex-col items-center gap-3 p-5 rounded-2xl border transition-all active:scale-[0.98] ${
            lastUsed === "gemini" ? "border-text-primary bg-surface" : "border-border bg-white"
          }`}
        >
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center">
            {/* Gemini sparkle */}
            <svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true">
              <defs>
                <linearGradient id="gemini-grad" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#4285F4" />
                  <stop offset="50%" stopColor="#9B72CB" />
                  <stop offset="100%" stopColor="#F9AB00" />
                </linearGradient>
              </defs>
              <path
                fill="url(#gemini-grad)"
                d="M12 2 L13.5 8.5 L20 10 L13.5 11.5 L12 18 L10.5 11.5 L4 10 L10.5 8.5 Z M19 16 L19.7 18.3 L22 19 L19.7 19.7 L19 22 L18.3 19.7 L16 19 L18.3 18.3 Z"
              />
            </svg>
          </div>
          <div className="text-center">
            <p className="text-sm font-medium text-text-primary">Gemini Live</p>
            <p className="text-[10px] text-text-subtle mt-0.5">3.1 Flash · WebSocket</p>
          </div>
          {lastUsed === "gemini" && (
            <span className="text-[10px] text-text-subtle uppercase tracking-wider">Last used</span>
          )}
        </button>

        <button
          onClick={() => onPick("openai")}
          className={`flex-1 flex flex-col items-center gap-3 p-5 rounded-2xl border transition-all active:scale-[0.98] ${
            lastUsed === "openai" ? "border-text-primary bg-surface" : "border-border bg-white"
          }`}
        >
          <div className="w-14 h-14 rounded-2xl flex items-center justify-center">
            {/* OpenAI flower */}
            <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true" fill="#0F0F0F">
              <path d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08L8.704 5.46a.795.795 0 0 0-.393.681zm1.097-2.365 2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5z" />
            </svg>
          </div>
          <div className="text-center">
            <p className="text-sm font-medium text-text-primary">GPT Realtime</p>
            <p className="text-[10px] text-text-subtle mt-0.5">Realtime-2 · WebRTC</p>
          </div>
          {lastUsed === "openai" && (
            <span className="text-[10px] text-text-subtle uppercase tracking-wider">Last used</span>
          )}
        </button>
      </div>

      <button onClick={onCancel} className="mt-2 text-xs text-text-subtle underline">
        Cancel
      </button>
    </div>
  );
}
