#!/bin/sh
set -eu

DB_CONTAINER="${HERMES_DB_CONTAINER:-ac-postgres}"

exec docker exec "$DB_CONTAINER" sh -lc 'exec psql -X -qAt \
  -U "$POSTGRES_USER" \
  -d "$POSTGRES_DB" \
  -c "
SELECT COALESCE(json_agg(row_to_json(mapping)), '\''[]'\''::json)
FROM (
  SELECT
    k.newapi_token_id,
    COALESCE(i.id::text, '\'''\'') AS instance_id,
    COALESCE(i.name, k.assigned_to, '\'''\'') AS instance_name,
    COALESCE(i.status, '\'''\'') AS instance_status,
    COALESCE(u.id::text, '\'''\'') AS user_id,
    COALESCE(u.username, '\'''\'') AS username,
    COALESCE(u.username, i.name, k.assigned_to, '\'''\'') AS usage_name,
    COALESCE(i.container_name, k.assigned_to, '\'''\'') AS container_name
  FROM key_libraries k
  LEFT JOIN instances i
    ON i.key_library_id = k.id
    OR i.container_name = k.assigned_to
  LEFT JOIN users u ON u.id = i.creator_id
  WHERE k.assigned_to IS NOT NULL
    AND k.newapi_token_id IS NOT NULL
  ORDER BY k.newapi_token_id, i.name
) AS mapping;
"'
