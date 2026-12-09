// AI 助理 — 預覽卡狀態與寫入流程（純函式；資料庫存取由呼叫端注入）。
import type { NewTransaction, NewLine } from '../fund-db.ts';
import type { Refs, Snapshot } from '../fund-v2/api.ts';
import { nextSeq } from '../fund-v2/seq.ts';
import { draftToWrite, validateDraft } from './draft.ts';
import type { Draft } from './draft.ts';

export type CardState =
  | { status: 'draft' } | { status: 'writing' }
  | { status: 'written'; txId: number; warning: string | null }
  | { status: 'failed'; error: string } | { status: 'skipped' };

/** 已寫入／已略過是終點；寫入中只接受 ok／fail（防連點）。 */
export function nextCardState(
  s: CardState, ev: 'write' | 'ok' | 'fail' | 'skip', payload?: { txId?: number; error?: string; warning?: string | null },
): CardState {
  switch (s.status) {
    case 'draft':
    case 'failed':
      if (ev === 'write') return { status: 'writing' };
      if (ev === 'skip') return { status: 'skipped' };
      return s;
    case 'writing':
      if (ev === 'ok') return { status: 'written', txId: payload?.txId ?? 0, warning: payload?.warning ?? null };
      if (ev === 'fail') return { status: 'failed', error: payload?.error ?? '寫入失敗' };
      return s;
    default:
      return s;
  }
}

/** 逐筆依序寫入（不並行）；某筆失敗不影響其他筆。 */
export async function writeDrafts(
  ids: string[],
  deps: { getDraft(id: string): Draft; write(d: Draft): Promise<{ txId: number; warning: string | null }> },
  onState: (id: string, s: CardState) => void,
): Promise<void> {
  for (const id of ids) {
    let s = nextCardState({ status: 'draft' }, 'write');
    onState(id, s);
    try {
      const r = await deps.write(deps.getDraft(id));
      s = nextCardState(s, 'ok', { txId: r.txId, warning: r.warning });
    } catch (e) {
      s = nextCardState(s, 'fail', { error: e instanceof Error ? e.message : String(e) });
    }
    onState(id, s);
  }
}

export interface WriteDeps {
  refs: Refs;
  today: string;
  snapshot(): Promise<Snapshot | null>;
  seqRows(date: string): Promise<{ occurred_on: string; seq: number }[]>;
  insert(w: { tx: NewTransaction; lines: NewLine[]; sub?: { table: string; row: Record<string, unknown> } }): Promise<{ id: number }>;
  payableOpen(id: number): Promise<boolean>;
  markPaid(id: number, txId: number): Promise<{ ok: true } | { ok: false; reason: string }>;
}

export const WARN_PAYABLE_GONE = '應付已被處理，未標記';

/** 一筆草稿：驗證 → 同日 seq → draftToWrite → insert（來源 ai 由 insert 負責）→ 標記應付。 */
export async function writeOneDraft(d: Draft, deps: WriteDeps): Promise<{ txId: number; warning: string | null }> {
  const snap = await deps.snapshot();
  const errs = validateDraft(d, deps.refs, deps.today, snap);
  if (errs.length) throw new Error(errs.join('；'));
  let payableId = d.kind === 'expense' ? d.payableId : null;
  let warning: string | null = null;
  if (payableId != null && !(await deps.payableOpen(payableId))) {
    payableId = null;
    warning = WARN_PAYABLE_GONE;
  }
  const seq = nextSeq(await deps.seqRows(d.date), d.date);
  const saved = await deps.insert(draftToWrite(d, deps.refs, snap, seq));
  if (payableId != null) {
    const r = await deps.markPaid(payableId, saved.id);
    if (!r.ok) warning = `支出已寫入，但應付未標記：${r.reason}`;
  }
  return { txId: saved.id, warning };
}
