ALTER TABLE surveys DROP CONSTRAINT surveys_topic_check;
ALTER TABLE surveys ADD CONSTRAINT surveys_topic_check CHECK (topic IN ('day', 'light', 'calm', 'route'));

ALTER TABLE walks DROP CONSTRAINT walks_topic_check;
ALTER TABLE walks ADD CONSTRAINT walks_topic_check CHECK (topic IN ('day', 'light', 'calm', 'route'));
