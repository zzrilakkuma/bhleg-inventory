// 記帳 AI 助理 — 一輪對話：組 system 與 user message，交給共用的 tool loop。
import type Anthropic from '@anthropic-ai/sdk';
import type { Draft } from './draft.ts';
import { buildSystemPrompt } from './prompt.ts';
import { TOOL_DEFS, runTool } from './tools.ts';
import type { ToolCtx } from './tools.ts';
import { runToolLoop } from '../ai/tool-loop.ts';
import type { MessageParam, TurnUsage } from '../ai/tool-loop.ts';

export type { TurnUsage } from '../ai/tool-loop.ts';

export interface TurnInput {
  history: MessageParam[]; text: string; images: { mediaType: 'image/jpeg'; data: string }[];
  today: string; weekday: string; drafts: Draft[]; closedIds: string[];
}
export interface TurnResult { messages: MessageParam[]; text: string; drafts: Draft[]; notice: string | null }

function userMessage(input: TurnInput): MessageParam {
  const content: Anthropic.Beta.BetaContentBlockParam[] = [];
  if (input.drafts.length) {
    content.push({ type: 'text', text: `目前尚未寫入的草稿（修改時用同一個 id 重新提交 propose_entries）：\n${JSON.stringify(input.drafts)}` });
  }
  for (const img of input.images) content.push({ type: 'image', source: { type: 'base64', media_type: img.mediaType, data: img.data } });
  content.push({ type: 'text', text: `（今天：${input.today} ${input.weekday}，台北時間）\n${input.text}` });
  return { role: 'user', content };
}

export async function runTurn(
  anthropic: Pick<Anthropic, 'beta'>, ctx: Omit<ToolCtx, 'drafts' | 'closedIds'>, input: TurnInput, opts: { usage?: TurnUsage } = {},
): Promise<TurnResult> {
  const drafts = new Map<string, Draft>(input.drafts.map((d) => [d.id, d]));
  const toolCtx: ToolCtx = { ...ctx, drafts, closedIds: new Set(input.closedIds) };
  const r = await runToolLoop(anthropic, {
    system: [{ type: 'text', text: buildSystemPrompt(ctx.refs) }],
    tools: TOOL_DEFS,
    messages: [...input.history, userMessage(input)],
    runTool: (name, inp) => runTool(name, inp, toolCtx),
    usage: opts.usage,
  });
  return { ...r, drafts: [...drafts.values()] };
}
