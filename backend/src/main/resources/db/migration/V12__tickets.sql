-- US17-US19 and US04: resident tickets (incidents and data-correction requests) with evidence files.
-- File bytes live in ticket_attachment_content so listing tickets never reads them; pg_dump backs them up.

CREATE TABLE ticket (
    id UUID PRIMARY KEY,
    household_id UUID NOT NULL REFERENCES household(id),
    created_by UUID NOT NULL REFERENCES app_user(id),
    assigned_to UUID REFERENCES app_user(id),
    category VARCHAR(30) NOT NULL CHECK (category IN ('DATA_CORRECTION','INCIDENT','SERVICE','OTHER')),
    title VARCHAR(160) NOT NULL,
    description TEXT NOT NULL,
    status VARCHAR(20) NOT NULL CHECK (status IN ('OPEN','IN_PROGRESS','RESOLVED','CLOSED','REJECTED')),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE TABLE ticket_update (
    id UUID PRIMARY KEY,
    ticket_id UUID NOT NULL REFERENCES ticket(id),
    updated_by UUID NOT NULL REFERENCES app_user(id),
    new_status VARCHAR(20) NOT NULL CHECK (new_status IN ('OPEN','IN_PROGRESS','RESOLVED','CLOSED','REJECTED')),
    comment TEXT NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE TABLE ticket_attachment (
    id UUID PRIMARY KEY,
    ticket_id UUID NOT NULL REFERENCES ticket(id),
    file_name VARCHAR(255) NOT NULL,
    content_type VARCHAR(100) NOT NULL CHECK (content_type IN ('image/jpeg','image/png','image/webp','application/pdf')),
    size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
    uploaded_by UUID NOT NULL REFERENCES app_user(id),
    created_at TIMESTAMP WITH TIME ZONE NOT NULL
);

CREATE TABLE ticket_attachment_content (
    attachment_id UUID PRIMARY KEY REFERENCES ticket_attachment(id),
    content BYTEA NOT NULL
);

CREATE INDEX ticket_household_created ON ticket(household_id, created_at);
CREATE INDEX ticket_status ON ticket(status);
CREATE INDEX ticket_update_ticket ON ticket_update(ticket_id);
CREATE INDEX ticket_attachment_ticket ON ticket_attachment(ticket_id);
