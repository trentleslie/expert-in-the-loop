/**
 * Idempotent DDL initializer for local dev-only PGlite instances.
 * Keeps every table, enum, constraint, and column synchronized with shared/schema.ts
 * without shelling out to drizzle-kit during fast test/harness resets.
 */
export async function initPgliteSchema(client: {
  exec: (sql: string) => Promise<unknown>;
}): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("initPgliteSchema is forbidden in production");
  }

  await client.exec(`
    DO $$ BEGIN
      CREATE TYPE user_role AS ENUM ('reviewer', 'admin');
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;

    DO $$ BEGIN
      CREATE TYPE campaign_status AS ENUM ('draft', 'active', 'completed', 'archived');
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;

    DO $$ BEGIN
      CREATE TYPE binary_score AS ENUM ('match', 'no_match', 'unsure');
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;

    DO $$ BEGIN
      CREATE TYPE membership_role AS ENUM ('owner', 'participant');
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;

    CREATE TABLE IF NOT EXISTS users (
      id varchar(255) PRIMARY KEY,
      email text NOT NULL UNIQUE,
      display_name text NOT NULL,
      role user_role NOT NULL DEFAULT 'reviewer',
      created_at timestamp NOT NULL DEFAULT now(),
      last_active timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS campaigns (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      description text,
      campaign_type text NOT NULL,
      instructions text,
      config jsonb,
      recompute_status text NOT NULL DEFAULT 'idle',
      created_by varchar(255) NOT NULL REFERENCES users(id) ON UPDATE CASCADE,
      created_at timestamp NOT NULL DEFAULT now(),
      status campaign_status NOT NULL DEFAULT 'draft'
    );

    CREATE TABLE IF NOT EXISTS pairs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      campaign_id uuid NOT NULL REFERENCES campaigns(id),
      pair_type text NOT NULL,
      evidence_status text NOT NULL DEFAULT 'unreviewed',
      resolution_layer text NOT NULL DEFAULT 'unspecified',
      source_text text NOT NULL,
      source_dataset text NOT NULL,
      source_id text NOT NULL,
      source_metadata jsonb,
      target_text text,
      target_dataset text,
      target_id text,
      target_metadata jsonb,
      item_shape text NOT NULL DEFAULT 'pair',
      candidates jsonb,
      resolution_certificate jsonb,
      is_sentinel boolean NOT NULL DEFAULT false,
      sentinel_expected jsonb,
      is_warmup boolean NOT NULL DEFAULT false,
      warmup_explanation text,
      adjudication_status text,
      adjudication_payload jsonb,
      adjudicated_by varchar(255) REFERENCES users(id) ON UPDATE CASCADE,
      adjudicated_at timestamp,
      adjudication_reason text,
      deprecated_reason text,
      replaced_by_pair_id uuid REFERENCES pairs(id),
      llm_confidence real,
      llm_model text,
      llm_reasoning text,
      created_at timestamp NOT NULL DEFAULT now()
    );

    CREATE TABLE IF NOT EXISTS votes (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      pair_id uuid NOT NULL REFERENCES pairs(id),
      user_id varchar(255) NOT NULL REFERENCES users(id) ON UPDATE CASCADE,
      score_binary binary_score,
      score_numeric integer,
      score_partition jsonb,
      score_exclusion jsonb,
      score_candidate jsonb,
      score_sssom text,
      score_certificate jsonb,
      reason_codes jsonb,
      initial_vote jsonb,
      revealed_ai_at timestamp,
      is_warmup boolean NOT NULL DEFAULT false,
      scoring_mode text NOT NULL,
      expert_selected_code text,
      reviewer_notes text,
      superseded_by uuid REFERENCES votes(id),
      is_active boolean NOT NULL DEFAULT true,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp
    );

    CREATE TABLE IF NOT EXISTS allowed_domains (
      domain text PRIMARY KEY,
      added_at timestamp NOT NULL DEFAULT now(),
      added_by varchar(255) REFERENCES users(id) ON UPDATE CASCADE
    );

    CREATE TABLE IF NOT EXISTS skipped_pairs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      pair_id uuid NOT NULL REFERENCES pairs(id),
      user_id varchar(255) NOT NULL REFERENCES users(id) ON UPDATE CASCADE,
      created_at timestamp NOT NULL DEFAULT now(),
      UNIQUE (pair_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS import_templates (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      description text,
      created_by varchar(255) NOT NULL REFERENCES users(id) ON UPDATE CASCADE,
      created_at timestamp NOT NULL DEFAULT now(),
      column_mappings jsonb NOT NULL
    );

    CREATE TABLE IF NOT EXISTS campaign_memberships (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      campaign_id uuid NOT NULL REFERENCES campaigns(id),
      user_id varchar(255) NOT NULL REFERENCES users(id) ON UPDATE CASCADE,
      role membership_role NOT NULL DEFAULT 'participant',
      joined_at timestamp NOT NULL DEFAULT now(),
      UNIQUE (campaign_id, user_id)
    );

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
  `);
}
