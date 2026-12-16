// 庫存 AI — 一輪對話：組 system 與 user message，交給共用的 tool loop。
import type Anthropic from '@anthropic-ai/sdk';
import { runToolLoop } from '../ai/tool-loop.ts';
import type { MessageParam } from '../ai/tool-loop.ts';
import { buildInventoryPrompt } from './prompt.ts';
import { TOOL_DEFS, runTool } from './tools.ts';
import type { ToolCtx } from './tools.ts';
import type { InvItem, Move } from './moves.ts';

export interface InventoryTurnInput {
  history: MessageParam[]; text: string; images: { mediaType: 'image/jpeg'; data: string }[];
  today: string; weekday: string; moves: Move[]; closedIds: string[];
}
export interface InventoryTurnResult { messages: MessageParam[]; text: string; moves: Move[]; notice: string | null }

function userMessage(input: InventoryTurnInput): MessageParam {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (input.moves.length) {
    content.push({ type: 'text', text: `目前尚未寫入的草稿（修改時用同一個 id 重新提交 propose_moves）：\n${JSON.stringify(input.moves)}` });
  }
  for (const img of input.images) content.push({ type: 'image', source: { type: 'base64', media_type: img.mediaType, data: img.data } });
  content.push({ type: 'text', text: `（今天：${input.today} ${input.weekday}，台北時間）\n${input.text}` });
  return { role: 'user', content };
}

export async function runInventoryTurn(
  anthropic: Pick<Anthropic, 'beta'>, ctx: { items: InvItem[] }, input: InventoryTurnInput,
): Promise<InventoryTurnResult> {
  const moves = new Map<string, Move>(input.moves.map((m) => [m.id, m]));
  const toolCtx: ToolCtx = { items: ctx.items, moves, closedIds: new Set(input.closedIds) };
  const r = await runToolLoop(anthropic, {
    system: [{ type: 'text', text: buildInventoryPrompt(ctx.items) }],
    tools: TOOL_DEFS,
    messages: [...input.history, userMessage(input)],
    runTool: (name, inp) => runTool(name, inp, toolCtx),
  });
  return { ...r, moves: [...moves.values()] };
}
