CREATE TABLE payment_event (
    id UUID PRIMARY KEY,
    intent_id UUID NOT NULL REFERENCES payment_intent(id),
    provider_code VARCHAR(30) NOT NULL,
    event_id VARCHAR(120) NOT NULL,
    provider_transaction_id VARCHAR(120),
    received_at TIMESTAMP WITH TIME ZONE NOT NULL,
    signature_valid BOOLEAN NOT NULL,
    processing_status VARCHAR(20) NOT NULL CHECK (processing_status IN ('RECEIVED','PROCESSED','DUPLICATE','REJECTED','REVIEW_REQUIRED')),
    payload_hash VARCHAR(64) NOT NULL,
    UNIQUE(provider_code, event_id)
);

CREATE INDEX idx_payment_event_intent_id ON payment_event(intent_id);
CREATE INDEX idx_payment_intent_household_status ON payment_intent(household_id, status);
