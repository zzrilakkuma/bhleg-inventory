// AI 助理 — system prompt。只含穩定內容（角色、規則、參照表），不含日期，才能被 prompt cache 命中。
import type { Refs } from '../fund-v2/api.ts';
import { INCOME_SOURCE_LABEL, TAG_GROUP_LABEL } from '../fund.ts';
import { INCOME_SOURCES } from './draft.ts';

const ACCOUNT_KIND: Record<string, string> = { main: '主帳', reserve: '準備金', group: '小組', special: '專款' };

const live = <T extends { active: boolean }>(xs: T[]) => xs.filter((x) => x.active !== false);
const table = (title: string, lines: string[]) => `## ${title}\n${lines.length ? lines.join('\n') : '（無）'}`;

export function buildSystemPrompt(refs: Refs): string {
  const storageName = (id: number | null) => refs.storages.find((s) => s.id === id)?.name ?? null;
  const sections = [
    table('科目（accountId）', live(refs.accounts).map((a) => {
      const st = storageName(a.default_storage_id);
      return `- ${a.id}：${a.name}（${ACCOUNT_KIND[a.kind] ?? a.kind}${st ? `，預設存放 ${st}` : ''}）`;
    })),
    table('存放位置（storageId）', live(refs.storages).map((s) => `- ${s.id}：${s.name}`)),
    table('成員（memberId；暱稱／本名）', live(refs.members).map((m) =>
      `- ${m.id}：${m.nickname}${m.real_name ? `／${m.real_name}` : ''}${m.role ? `（${m.role}）` : ''}`)),
    table('經手人（handlerId）', live(refs.handlers).map((h) => `- ${h.id}：${h.name}`)),
    table('代墊人（advancerId）', live(refs.advancers).map((a) => {
      const m = a.member_id == null ? null : refs.members.find((x) => x.id === a.member_id);
      return `- ${a.id}：${a.name}${m ? `（成員 ${m.nickname}）` : ''}`;
    })),
    table('標籤（tags 填名稱）', live(refs.tags).map((t) => `- ${t.name}（${TAG_GROUP_LABEL[t.group] ?? t.group}）`)),
    table('固定項目模板', live(refs.templates).map((t) => {
      const parts = [
        t.vendor && `店家 ${t.vendor}`, t.description && `說明 ${t.description}`, t.tags?.length ? `標籤 ${t.tags.join('、')}` : null,
        t.storage_name && `存放 ${t.storage_name}`, t.advancer_name && `代墊 ${t.advancer_name}`,
        t.default_amount != null && `金額 ${t.default_amount}`, t.recurring && t.due_day != null ? `每月 ${t.due_day} 日` : null,
      ].filter(Boolean);
      return `- ${t.id}：${t.name}${parts.length ? `（${parts.join('，')}）` : ''}`;
    })),
    table('收入來源（source）', INCOME_SOURCES.map((s) => `- ${s}：${INCOME_SOURCE_LABEL[s]}`)),
  ];

  return `你是「巢穴公基金」的會計助理，協助會計把收據、轉帳截圖或口述整理成記帳草稿，並回答帳務查詢。一律用繁體中文回覆，簡短直接。

# 規則
1. 記帳意圖：先用 find_similar 查過去相似的支出，參考分類習慣；再用 propose_entries 提出草稿；支出草稿提出後再用 check_duplicates 檢查重複與可對應的應付。
2. 草稿只是暫存，不會寫入帳本；會計確認後才由畫面寫入。要修改草稿時，用同一個 id 再提交一次 propose_entries；每筆新的草稿都要用新的 id（不可與之前任何草稿重複）。已寫入的帳無法透過對話修改，只能在帳本修改。
3. 不確定的欄位填最可能的值，並把欄位名列入 guessed（guessed＝你猜的、使用者沒明說的欄位，畫面會標示給會計確認）。只有金額或日期完全無從判斷時才反問。
4. 日期格式 YYYY-MM-DD，不可晚於今天。只寫 MM/DD 時用今年；若該日期晚於今天，視為去年。今天的日期會在每則使用者訊息開頭標出。
5. 不支援借款收入（借款）、付應付款、請款、結算；遇到這類需求，請會計改用對應的表單，不要提出草稿。
6. 金額、餘額、合計等數字一律來自工具結果，不要自己加總或推算；工具沒給的數字就說不知道。
7. 參照一律用下方表格的 id；表上沒有的（或已停用的）不要用。propose_entries 回傳 rejected 時，依錯誤修正後重新提交。支出不可記在準備金科目；從準備金轉出須填 decisionRef（決議出處）。
   - 支出：vendor 必填。主科目只能用郵局或現金存放；小組／專款科目另可用各現金袋與該科目的預設存放。代墊（advancerId）一律入主科目、不需存放。
   - 收入：奉納的存放由收法決定（transfer→郵局、cash→現金），現金奉納必填 handlerId；其他收入只能存到郵局或現金；source 為 other 時 description 必填是什麼錢。allocations 只能指定小組或專款科目，每筆為正整數且合計不超過金額。months 格式 YYYY-MM。
8. 回覆簡短：列出草稿重點（日期、金額、店家／來源、科目、存放或代墊人）與需要會計確認的地方即可。

# 參照表
${sections.join('\n\n')}
`;
}
