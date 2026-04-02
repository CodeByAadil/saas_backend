/**
 * middleware/authorize.js — Role-Based Access Control (RBAC)
 *
 * Role hierarchy:  Owner (3) > Admin (2) > Member (1)
 *
 * Usage:
 *   // Only Admins and Owners may invite members
 *   router.post('/invite', authenticate, authorize('admin'), handler);
 *
 *   // Only the workspace Owner may delete it
 *   router.delete('/:id', authenticate, authorize('owner'), handler);
 *
 * `authenticate` must run before `authorize` — it populates `req.user.role`.
 */

const ROLE_RANK = { member: 1, admin: 2, owner: 3 };

/**
 * Returns middleware that allows access only if `req.user.role`
 * meets or exceeds `minimumRole`.
 *
 * @param {'member' | 'admin' | 'owner'} minimumRole
 */
export const authorize = (minimumRole) => (req, res, next) => {
    const userRole = req.user?.role?.toLowerCase();

    if (!userRole) {
        return res.status(403).json({ error: 'No role assigned for this workspace' });
    }

    const userRank = ROLE_RANK[userRole] ?? 0;
    const requiredRank = ROLE_RANK[minimumRole] ?? 99;

    if (userRank < requiredRank) {
        return res.status(403).json({
            error: `Requires role '${minimumRole}' or higher. Your role: '${userRole}'`,
        });
    }

    return next();
};

/**
 * middleware/workspaceScope.js — Multi-tenant guard
 *
 * Ensures the `workspaceId` in the URL param matches the one in the JWT.
 * This prevents a user from hitting `/workspaces/OTHER_ID/tasks` even with
 * a valid JWT — their token was issued for a different workspace.
 *
 * Must run AFTER `authenticate`.
 *
 * Additionally injects `req.workspaceId` so controllers don't repeat the lookup.
 */
export const workspaceScope = (req, res, next) => {
    const paramId = req.params.workspaceId;
    const tokenId = req.user?.workspaceId;

    if (!paramId || !tokenId) {
        return res.status(400).json({ error: 'Workspace ID missing' });
    }

    if (paramId !== tokenId) {
        // Intentionally vague — don't confirm whether the workspace exists
        return res.status(403).json({ error: 'Access denied to this workspace' });
    }

    req.workspaceId = paramId;
    return next();
};