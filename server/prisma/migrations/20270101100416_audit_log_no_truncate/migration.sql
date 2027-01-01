-- Hand-written: the audit table also refuses TRUNCATE (the row trigger does not fire for it).
CREATE TRIGGER "AuditLog_no_truncate"
BEFORE TRUNCATE ON "AuditLog"
FOR EACH STATEMENT EXECUTE FUNCTION audit_log_is_append_only();
