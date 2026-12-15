// These are the CORS headers that will be returned by the Edge Function.
export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  // 讓瀏覽器記住預檢結果，同一頁之後的請求不用再多跑一趟 OPTIONS。
  'Access-Control-Max-Age': '86400',
};
