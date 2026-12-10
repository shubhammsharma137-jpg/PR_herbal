-- Accounting and audit invariants (docs 09, 12): ledger and audit are append-only.
CREATE OR REPLACE FUNCTION crm_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER allocations_append_only BEFORE UPDATE OR DELETE ON allocations
  FOR EACH ROW EXECUTE FUNCTION crm_append_only();
--> statement-breakpoint
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON audit
  FOR EACH ROW EXECUTE FUNCTION crm_append_only();
--> statement-breakpoint
CREATE TRIGGER invoice_lines_append_only BEFORE UPDATE OR DELETE ON invoice_lines
  FOR EACH ROW EXECUTE FUNCTION crm_append_only();
--> statement-breakpoint
-- Issued invoices are immutable financial documents.
CREATE TRIGGER invoices_immutable BEFORE UPDATE OR DELETE ON invoices
  FOR EACH ROW EXECUTE FUNCTION crm_append_only();
--> statement-breakpoint
-- A reversal must exactly negate the original entry.
CREATE OR REPLACE FUNCTION crm_check_reversal() RETURNS trigger AS $$
DECLARE original allocations%ROWTYPE;
BEGIN
  IF NEW.reversal_of IS NOT NULL THEN
    SELECT * INTO original FROM allocations WHERE id = NEW.reversal_of;
    IF NOT FOUND OR original.amount <> -NEW.amount OR original.receipt_id <> NEW.receipt_id
       OR original.invoice_id IS DISTINCT FROM NEW.invoice_id OR original.order_id IS DISTINCT FROM NEW.order_id THEN
      RAISE EXCEPTION 'Invalid ledger reversal' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER allocations_reversal_check BEFORE INSERT ON allocations
  FOR EACH ROW EXECUTE FUNCTION crm_check_reversal();
