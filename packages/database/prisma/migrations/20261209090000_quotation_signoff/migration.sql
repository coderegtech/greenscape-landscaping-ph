-- Quotations can wait for an internal sign-off before the quote goes to the customer.
ALTER TYPE "QuotationStatus" ADD VALUE 'AWAITING_SIGNOFF' BEFORE 'QUOTED';
ALTER TABLE "Quotation" ADD COLUMN "signoffById" UUID;
