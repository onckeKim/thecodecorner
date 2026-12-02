-- Phase 10 fix: deleting an admin account that once made an XP adjustment failed, because
-- xp_transactions.created_by is ON DELETE SET NULL but the check constraint required it.
-- The adjustment row keeps its reason; who made it stays in the immutable admin_audit_log.
-- admin_adjust_xp still always records created_by at insert.
alter table public.xp_transactions drop constraint xp_adjustment_has_reason;
alter table public.xp_transactions
  add constraint xp_adjustment_has_reason check (transaction_type <> 'adjustment' or reason is not null);
