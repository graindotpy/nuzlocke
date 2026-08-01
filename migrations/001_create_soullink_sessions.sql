CREATE TABLE IF NOT EXISTS soullink_sessions (
  code VARCHAR(8) PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  game VARCHAR(80) NOT NULL,
  state JSONB NOT NULL,
  member_a_token_hash CHAR(64) NOT NULL,
  member_b_token_hash CHAR(64),
  revision BIGINT NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT soullink_code_format
    CHECK (code ~ '^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$'),
  CONSTRAINT soullink_state_shape
    CHECK (
      (jsonb_typeof(state) = 'object') IS TRUE
      AND (jsonb_typeof(state -> 'players') = 'object') IS TRUE
      AND (jsonb_typeof(state -> 'party') = 'array') IS TRUE
      AND ((state ->> 'version')::INTEGER = 1) IS TRUE
    )
);

CREATE INDEX IF NOT EXISTS soullink_sessions_updated_at_idx
  ON soullink_sessions (updated_at);
