// AI 助理 — 一輪對話：手寫 tool loop（非串流），最多 8 次模型呼叫。
// 助理回應的 content 原樣接回 messages（含 thinking 區塊，不可修改，否則 API 會拒絕）。
import type Anthropic from '@anthropic-ai/sdk';
import type { Draft } from './draft.ts';
import { buildSystemPrompt } from './prompt.ts';
import { TOOL_DEFS, runTool } from './tools.ts';
import type { ToolCtx } from './tools.ts';

type MessageParam = Anthropic.Beta.BetaMessageParam;

export interface TurnInput {
  history: MessageParam[]; text: string; images: { mediaType: 'image/jpeg'; data: string }[];
  today: string; weekday: string; drafts: Draft[]; closedIds: string[];
}
export interface TurnResult { messages: MessageParam[]; text: string; drafts: Draft[]; notice: string | null }
/** 呼叫端提供的用量累加器（例如品質樣本腳本算成本）；runTurn 只加總，不放進回傳結果。 */
export interface TurnUsage {
  input_tokens: number; output_tokens: number; cache_creation_input_tokens: number; cache_read_input_tokens: number; calls: number;
}

const MODEL = 'claude-sonnet-5-5';
const MAX_CALLS = 8;

const NOTICE_TOO_MANY = '請把問題拆小一點';
const NOTICE_REFUSAL = '這則訊息無法處理，請換個說法';
const NOTICE_TRUNCATED = '回覆太長被截斷，請把問題拆小一點';
const NOTICE_OTHER = '回覆意外中斷，請再試一次';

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
  const system: Anthropic.Beta.BetaTextBlockParam[] = [{ type: 'text', text: buildSystemPrompt(ctx.refs) }];
  const messages: MessageParam[] = [...input.history, userMessage(input)];
  let text = '';
  let notice: string | null = null;

  for (let call = 1; ; call++) {
    const res = await anthropic.beta.messages.create({
      model: MODEL,
      max_tokens: 8000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium' },
      cache_control: { type: 'ephemeral' },
      system,
      tools: TOOL_DEFS,
      messages,
    });
    if (opts.usage) {
      const u = res.usage;
      opts.usage.input_tokens += u?.input_tokens ?? 0;
      opts.usage.output_tokens += u?.output_tokens ?? 0;
      opts.usage.cache_creation_input_tokens += u?.cache_creation_input_tokens ?? 0;
      opts.usage.cache_read_input_tokens += u?.cache_read_input_tokens ?? 0;
      opts.usage.calls += 1;
    }
    // 空的 assistant 訊息在下一輪會被 API 拒絕，不放進 history。
    if (res.content.length) messages.push({ role: 'assistant', content: res.content });
    text = res.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === 'text').map((b) => b.text).join('');
    const uses = res.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use');

    if (res.stop_reason !== 'tool_use' || !uses.length) {
      notice = res.stop_reason === 'end_turn' ? null
        : res.stop_reason === 'refusal' ? NOTICE_REFUSAL
        : res.stop_reason === 'max_tokens' ? NOTICE_TRUNCATED
        : NOTICE_OTHER;
      // 未執行的 tool_use 也要配對 tool_result，否則下一輪 history 會被 API 拒絕。
      if (uses.length) {
        messages.push({ role: 'user', content: uses.map((b): Anthropic.Beta.BetaToolResultBlockParam =>
          ({ type: 'tool_result', tool_use_id: b.id, content: '未執行', is_error: true })) });
      }
      break;
    }

    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const b of uses) {
      const r = await runTool(b.name, b.input, toolCtx);
      results.push({ type: 'tool_result', tool_use_id: b.id, content: r.content, is_error: r.isError });
    }
    messages.push({ role: 'user', content: results });
    if (call >= MAX_CALLS) { notice = NOTICE_TOO_MANY; text = ''; break; }
  }

  return { messages, text, drafts: [...drafts.values()], notice };
}
