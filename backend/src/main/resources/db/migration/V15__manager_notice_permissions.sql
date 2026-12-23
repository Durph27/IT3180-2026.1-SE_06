-- Bootstrap seeds new roles and permissions only. Transfer existing grants on upgrade.
DELETE FROM role_permission
WHERE role_id = (SELECT id FROM app_role WHERE code = 'ADMIN')
  AND permission_id IN (SELECT id FROM app_permission WHERE code IN ('notice.write', 'notice.delivery.read'));

INSERT INTO role_permission (role_id, permission_id)
SELECT r.id, p.id
FROM app_role r CROSS JOIN app_permission p
WHERE r.code = 'MANAGER'
  AND p.code IN ('notice.write', 'notice.delivery.read')
  AND NOT EXISTS (
      SELECT 1 FROM role_permission rp
      WHERE rp.role_id = r.id AND rp.permission_id = p.id
  );
