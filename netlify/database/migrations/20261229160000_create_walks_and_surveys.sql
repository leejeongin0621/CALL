CREATE TABLE surveys (
    id uuid PRIMARY KEY,
    participant uuid NOT NULL,
    timestamp timestamptz NOT NULL DEFAULT now(),
    mode text NOT NULL CHECK (mode IN ('demo', 'live')),
    topic text NOT NULL CHECK (topic IN ('day', 'light', 'calm')),
    duration integer NOT NULL CHECK (duration BETWEEN 0 AND 7200),
    habit text NOT NULL CHECK (habit IN ('', 'call', 'media', 'route', 'other', 'none')),
    before integer NOT NULL CHECK (before BETWEEN 1 AND 5),
    after integer NOT NULL CHECK (after BETWEEN 1 AND 5),
    togetherness integer NOT NULL CHECK (togetherness BETWEEN 1 AND 5),
    empathy integer NOT NULL CHECK (empathy BETWEEN 1 AND 5),
    satisfaction integer NOT NULL CHECK (satisfaction BETWEEN 1 AND 5),
    reuse integer NOT NULL CHECK (reuse BETWEEN 1 AND 5),
    substitution integer NOT NULL CHECK (substitution BETWEEN 1 AND 5)
);

CREATE INDEX surveys_participant_timestamp ON surveys (participant, timestamp DESC);

CREATE TABLE walks (
    id uuid PRIMARY KEY,
    participant uuid NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    last_seen timestamptz NOT NULL DEFAULT now(),
    status text NOT NULL CHECK (status IN ('open', 'arrived', 'interrupted')),
    mode text NOT NULL CHECK (mode IN ('demo', 'live')),
    topic text NOT NULL CHECK (topic IN ('day', 'light', 'calm')),
    before integer NOT NULL CHECK (before BETWEEN 1 AND 5),
    habit text NOT NULL CHECK (habit IN ('', 'call', 'media', 'route', 'other', 'none')),
    planned_minutes integer NOT NULL CHECK (planned_minutes BETWEEN 1 AND 60)
);
