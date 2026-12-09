-- 代墊記帳時記下「之後請款要從哪個存放出」；請款時每筆依此出款，null 則用結算時選的存放
alter table fund_expenses add column if not exists claim_storage_id integer references fund_storages(id);
