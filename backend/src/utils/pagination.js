/**
 * utils/pagination.js
 *
 * Generic Mongoose paginator.
 * Returns { data, meta: { total, page, limit, totalPages, hasNext, hasPrev } }
 *
 * Usage:
 *   const { data, meta } = await paginate(Task, { workspaceId }, {
 *     page: 2, limit: 20, sort: { createdAt: -1 },
 *     populate: [{ path: 'assigneeId', select: 'name' }],
 *   });
 */

export async function paginate(Model, filter = {}, options = {}) {
    const {
        page = 1,
        limit = 20,
        sort = { createdAt: -1 },
        populate = [],
        select = null,
    } = options;

    const skip = (page - 1) * limit;

    const [total, data] = await Promise.all([
        Model.countDocuments(filter),
        Model.find(filter)
            .sort(sort)
            .skip(skip)
            .limit(limit)
            .populate(populate)
            .select(select || '')
            .lean(),
    ]);

    const totalPages = Math.ceil(total / limit);

    return {
        data,
        meta: {
            total,
            page,
            limit,
            totalPages,
            hasNext: page < totalPages,
            hasPrev: page > 1,
        },
    };
}