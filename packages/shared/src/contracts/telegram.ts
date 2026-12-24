import { z } from 'zod';

// Account linking is supported in private chats only.
const privateChatId = z
  .string()
  .regex(/^[1-9]\d{0,15}$/)
  .refine((id) => Number.isSafeInteger(Number(id)));
const username = z.string().min(1).nullable();

export const telegramLinkTokenResponseSchema = z.object({
  url: z.string().regex(/^https:\/\/t\.me\/[A-Za-z0-9_]+\?start=[A-Za-z0-9_-]{43}$/),
});

export const telegramStatusSchema = z.discriminatedUnion('linked', [
  z.object({ linked: z.literal(false) }),
  z.object({ linked: z.literal(true), username }),
]);

export const telegramConfirmSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  chatId: privateChatId,
  username,
});

export const telegramUnlinkSchema = telegramConfirmSchema.pick({ chatId: true });

export type TelegramLinkTokenResponse = z.infer<typeof telegramLinkTokenResponseSchema>;
export type TelegramStatus = z.infer<typeof telegramStatusSchema>;
export type TelegramConfirmRequest = z.infer<typeof telegramConfirmSchema>;
export type TelegramUnlinkRequest = z.infer<typeof telegramUnlinkSchema>;
