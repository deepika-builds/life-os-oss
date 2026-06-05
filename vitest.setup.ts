import { afterEach, vi } from "vitest";

// Restore real timers after every test that used fake timers
afterEach(() => {
  vi.useRealTimers();
});
