// 代墊請款寫入：建一筆 expense_claim 交易，再把選到的代墊標為已請款；標記失敗就刪掉剛建的交易。
import type { SupabaseClient } from '@supabase/supabase-js';
import { insertTransactionWith } from '../fund-insert.ts';
import type { FundStorage } from '../fund.ts';
import type { Refs, UnclaimedExpense } from './api.ts';
import { buildClaimWrites } from './settlement.ts';
import { nextSeq } from './seq.ts';

/** 沒在記帳時指定請款存放的代墊，請款時用主科目的預設存放。 */
export const claimFallbackStorage = (refs: Pick<Refs, 'accounts' | 'storages'>): FundStorage | undefined => {
  const main = refs.accounts.find((a) => a.kind === 'main');
  return refs.storages.find((s) => s.id === main?.default_storage_id && s.active);
};

/** 這筆代墊請款時會從哪個存放出。 */
export const claimStorageOf = (e: UnclaimedExpense, refs: Pick<Refs, 'accounts' | 'storages'>): FundStorage | undefined =>
  (e.claim_storage_id != null ? refs.storages.find((s) => s.id === e.claim_storage_id && s.active) : undefined)
  ?? claimFallbackStorage(refs);

export const claimExpenses = async (
  client: SupabaseClient, selected: UnclaimedExpense[], date: string, refs: Refs,
): Promise<{ id: number } | null> => {
  const fallback = claimFallbackStorage(refs);
  if (!fallback) throw new Error('找不到請款用的存放');
  const { data, error } = await client.from('fund_transactions').select('occurred_on, seq').eq('occurred_on', date);
  if (error) throw error;
  const w = buildClaimWrites(selected, date, fallback, refs, nextSeq((data ?? []) as { occurred_on: string; seq: number }[], date));
  if (!w) return null;
  const { id } = await insertTransactionWith(client, w.tx, w.lines);
  const up = await client.from('fund_expenses')
    .update({ claim_status: 'claimed', claimed_transaction_id: id, claimed_on: date })
    .in('transaction_id', w.claimedExpenseIds).eq('claim_status', 'unclaimed')
    .select('transaction_id');
  if (up.error || (up.data ?? []).length !== w.claimedExpenseIds.length) {
    await client.from('fund_transactions').delete().eq('id', id);
    throw new Error(`代墊狀態更新失敗：${up.error?.message ?? '可能已被請款或放棄，請重新整理'}`);
  }
  return { id };
};
