import { defineRpc } from '@getpaseo/plugin';
import { z } from 'zod';

const warmChatRequest = z.object({ hostId: z.string().min(1), projectId: z.string().min(1), provider: z.enum(['pi-chat', 'pi']) });
const warmChatResult = z.object({ workspaceId: z.string() }).nullable();
export type WarmChatRequest = z.infer<typeof warmChatRequest>;
export type WarmChatResult = z.infer<typeof warmChatResult>;

export const openWarmChat = defineRpc({
  name: 'new-chat.open-warm',
  input: warmChatRequest,
  output: warmChatResult,
});
