-- 012：交易來源新增 'ai'（AI 記帳助理寫入）。可重複執行。
alter table fund_transactions drop constraint if exists fund_transactions_source_check;
alter table fund_transactions add constraint fund_transactions_source_check
  check (source = any (array['form','admin','import','ai']));
