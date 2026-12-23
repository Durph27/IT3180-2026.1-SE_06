-- Invoice pages calculate totals and retrieve only the selected invoices' lines.
-- PostgreSQL does not automatically index the referencing side of a foreign key.
CREATE INDEX IF NOT EXISTS invoice_line_invoice ON invoice_line(invoice_id);
