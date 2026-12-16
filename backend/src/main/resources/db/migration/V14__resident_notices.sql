-- US15/US16. The in-app inbox captures resident membership at send time.
CREATE TABLE notice (
    id UUID PRIMARY KEY,
    created_by UUID NOT NULL REFERENCES app_user(id),
    title VARCHAR(160) NOT NULL,
    body TEXT NOT NULL,
    notice_type VARCHAR(20) NOT NULL CHECK (notice_type IN ('GENERAL', 'POWER', 'WATER', 'URGENT')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    updated_at TIMESTAMP WITH TIME ZONE
);

CREATE TABLE notice_recipient (
    id UUID PRIMARY KEY,
    notice_id UUID NOT NULL REFERENCES notice(id),
    user_id UUID NOT NULL REFERENCES app_user(id),
    sent_at TIMESTAMP WITH TIME ZONE NOT NULL,
    read_at TIMESTAMP WITH TIME ZONE,
    UNIQUE (notice_id, user_id)
);

CREATE INDEX notice_history ON notice(created_at, id);
CREATE INDEX notice_inbox ON notice_recipient(user_id, sent_at, id);
CREATE INDEX notice_unread ON notice_recipient(user_id, read_at);
