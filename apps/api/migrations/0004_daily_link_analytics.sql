ALTER TABLE moduqr.dynamic_links
  ADD CONSTRAINT dynamic_links_tenant_link_unique UNIQUE (tenant_id, id);

CREATE TABLE IF NOT EXISTS moduqr.link_clicks_daily (
  tenant_id uuid NOT NULL,
  link_id uuid NOT NULL,
  day date NOT NULL,
  click_count bigint NOT NULL DEFAULT 0 CHECK (click_count >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, link_id, day),
  FOREIGN KEY (tenant_id, link_id)
    REFERENCES moduqr.dynamic_links (tenant_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS link_clicks_daily_retention_idx
  ON moduqr.link_clicks_daily (day);

UPDATE moduqr.instance_metadata
SET schema_version = 4,
    updated_at = now()
WHERE singleton = true
  AND schema_version < 4;
