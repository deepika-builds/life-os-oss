import { z } from "zod";

// POST /api/push/subscribe — body is PushSubscription.toJSON()'s shape
// (endpoint + the p256dh/auth encryption keys). `keys` isn't optional: a
// subscription with no keys can't be used to encrypt a push payload, so
// there's no useful partial-save case.
export const pushSubscribeSchema = z
  .object({
    endpoint: z.string().min(1),
    keys: z.object({
      p256dh: z.string().min(1),
      auth: z.string().min(1),
    }),
  })
  .passthrough();

// DELETE /api/push/subscribe — endpoint is the natural key (see
// lib/storage/index.ts's PushSubscriptionRecord doc comment).
export const pushUnsubscribeSchema = z
  .object({
    endpoint: z.string().min(1),
  })
  .passthrough();
