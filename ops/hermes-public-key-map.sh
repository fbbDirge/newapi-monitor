#!/bin/sh
set -eu

DB_PATH=/www/wwwroot/hermes-d/Hermes-D/web/prisma/prisma/hermes-platform.db

exec sqlite3 -json "$DB_PATH" '
SELECT
  k.newapiTokenId AS newapi_token_id,
  COALESCE(i.id, direct.id, "") AS instance_id,
  COALESCE(i.name, direct.name, p.runtimeName, k.assignedTo, "") AS instance_name,
  COALESCE(i.status, direct.status, p.status, "") AS instance_status,
  COALESCE(u.id, direct_user.id, "") AS user_id,
  COALESCE(u.name, direct_user.name, "") AS username,
  COALESCE(u.name, direct_user.name, i.name, direct.name, "实例池预备") AS usage_name,
  COALESCE(
    CASE WHEN i.runtimeName IS NOT NULL THEN "hermes-" || i.runtimeName END,
    CASE WHEN direct.runtimeName IS NOT NULL THEN "hermes-" || direct.runtimeName END,
    CASE WHEN p.runtimeName IS NOT NULL THEN "hermes-" || p.runtimeName END,
    k.assignedTo
  ) AS container_name,
  COALESCE(p.status, "") AS pool_status
FROM KeyLibrary k
LEFT JOIN InstancePool p ON p.id = k.assignedTo
LEFT JOIN Instance i ON i.poolId = p.id
LEFT JOIN User u ON u.id = i.userId
LEFT JOIN Instance direct
  ON direct.runtimeName = k.assignedTo
  OR "hermes-" || direct.runtimeName = k.assignedTo
  OR "agent-hermes-" || substr(direct.id, 1, 8) = k.assignedTo
LEFT JOIN User direct_user ON direct_user.id = direct.userId
WHERE k.assignedTo IS NOT NULL
ORDER BY k.newapiTokenId;
'
