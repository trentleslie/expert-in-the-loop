-- Forward migration for BioMapper ingestion, cognitive-forcing reveals,
-- adjudication/deprecation metadata, and campaign templates.
-- Safe to run on an existing PostgreSQL database via psql or alongside drizzle-kit push.

ALTER TABLE pairs ALTER COLUMN target_text DROP NOT NULL;
ALTER TABLE pairs ALTER COLUMN target_dataset DROP NOT NULL;
ALTER TABLE pairs ALTER COLUMN target_id DROP NOT NULL;

ALTER TABLE pairs ADD COLUMN IF NOT EXISTS item_shape text NOT NULL DEFAULT 'pair';
ALTER TABLE pairs ADD COLUMN IF NOT EXISTS candidates jsonb;
ALTER TABLE pairs ADD COLUMN IF NOT EXISTS resolution_certificate jsonb;
ALTER TABLE pairs ADD COLUMN IF NOT EXISTS is_sentinel boolean NOT NULL DEFAULT false;
ALTER TABLE pairs ADD COLUMN IF NOT EXISTS sentinel_expected jsonb;
ALTER TABLE pairs ADD COLUMN IF NOT EXISTS is_warmup boolean NOT NULL DEFAULT false;
ALTER TABLE pairs ADD COLUMN IF NOT EXISTS warmup_explanation text;
ALTER TABLE pairs ADD COLUMN IF NOT EXISTS adjudication_status text;
ALTER TABLE pairs ADD COLUMN IF NOT EXISTS adjudication_payload jsonb;
ALTER TABLE pairs ADD COLUMN IF NOT EXISTS adjudicated_by varchar(255) REFERENCES users(id) ON UPDATE CASCADE;
ALTER TABLE pairs ADD COLUMN IF NOT EXISTS adjudicated_at timestamp;
ALTER TABLE pairs ADD COLUMN IF NOT EXISTS adjudication_reason text;
ALTER TABLE pairs ADD COLUMN IF NOT EXISTS deprecated_reason text;
ALTER TABLE pairs ADD COLUMN IF NOT EXISTS replaced_by_pair_id uuid REFERENCES pairs(id);

ALTER TABLE votes ALTER COLUMN scoring_mode TYPE text USING scoring_mode::text;
ALTER TABLE votes ADD COLUMN IF NOT EXISTS score_candidate jsonb;
ALTER TABLE votes ADD COLUMN IF NOT EXISTS score_sssom text;
ALTER TABLE votes ADD COLUMN IF NOT EXISTS score_certificate jsonb;
ALTER TABLE votes ADD COLUMN IF NOT EXISTS reason_codes jsonb;
ALTER TABLE votes ADD COLUMN IF NOT EXISTS initial_vote jsonb;
ALTER TABLE votes ADD COLUMN IF NOT EXISTS revealed_ai_at timestamp;
ALTER TABLE votes ADD COLUMN IF NOT EXISTS is_warmup boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS vote_reveals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pair_id uuid NOT NULL REFERENCES pairs(id),
  user_id varchar(255) NOT NULL REFERENCES users(id) ON UPDATE CASCADE,
  initial_vote jsonb NOT NULL,
  revealed_at timestamp NOT NULL DEFAULT now(),
  UNIQUE (pair_id, user_id)
);

CREATE TABLE IF NOT EXISTS campaign_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  description text,
  config jsonb NOT NULL,
  created_by varchar(255) REFERENCES users(id) ON UPDATE CASCADE,
  created_at timestamp NOT NULL DEFAULT now()
);
