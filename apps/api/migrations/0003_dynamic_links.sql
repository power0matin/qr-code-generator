CREATE TABLE IF NOT EXISTS moduqr.dynamic_links (
  id uuid PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES moduqr.tenants(id) ON DELETE CASCADE,
  code varchar(22) NOT NULL UNIQUE CHECK (code ~ '^[A-Za-z0-9_-]{22}$'),
  destination_url varchar(2048) NOT NULL,
  label varchar(120),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at IS NULL OR expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS dynamic_links_tenant_created_idx
  ON moduqr.dynamic_links (tenant_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS dynamic_links_active_expiry_idx
  ON moduqr.dynamic_links (code, expires_at)
  WHERE status = 'active';

UPDATE moduqr.instance_metadata
SET schema_version = 3,
    updated_at = now()
WHERE singleton = true
  AND schema_version < 3;
