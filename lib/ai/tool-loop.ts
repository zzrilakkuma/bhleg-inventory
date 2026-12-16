// 兩個 AI 助理共用的 tool loop：手寫（非串流），最多 8 次模型呼叫。
// 助理回應的 content 原樣接回 messages（含 thinking 區塊，不可修改，否則 API 會拒絕）。
import type Anthropic from '@anthropic-ai/sdk';

export type MessageParam = Anthropic.Beta.BetaMessageParam;

/** 呼叫端提供的用量累加器（例如品質樣本腳本算成本）；只加總，不放進回傳結果。 */
export interface TurnUsage {
  input_tokens: number; output_tokens: number; cache_creation_input_tokens: number; cache_read_input_tokens: number; calls: number;
}

export interface ToolLoopOpts {
  system: Anthropic.Beta.BetaTextBlockParam[];
  tools: Anthropic.Beta.BetaTool[];
  messages: MessageParam[];
  runTool: (name: string, input: unknown) => Promise<{ content: string; isError: boolean }>;
  usage?: TurnUsage;
}

const MODEL = 'claude-sonnet-5-5';
const MAX_CALLS = 8;

const NOTICE_TOO_MANY = '請把問題拆小一點';
const NOTICE_REFUSAL = '這則訊息無法處理，請換個說法';
const NOTICE_TRUNCATED = '回覆太長被截斷，請把問題拆小一點';
const NOTICE_OTHER = '回覆意外中斷，請再試一次';

export async function runToolLoop(
  anthropic: Pick<Anthropic, 'beta'>, opts: ToolLoopOpts,
): Promise<{ messages: MessageParam[]; text: string; notice: string | null }> {
  const messages = [...opts.messages];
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
      system: opts.system,
      tools: opts.tools,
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
      const r = await opts.runTool(b.name, b.input);
      results.push({ type: 'tool_result', tool_use_id: b.id, content: r.content, is_error: r.isError });
    }
    messages.push({ role: 'user', content: results });
    if (call >= MAX_CALLS) { notice = NOTICE_TOO_MANY; text = ''; break; }
  }

  return { messages, text, notice };
}
