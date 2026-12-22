import { DateTime } from 'luxon';

// Express middleware: puts the time to treat as "now" in res.locals.now
export function readNow(req, res, next) {
    const nowParam = req.query.now;
    const now = nowParam === undefined ? DateTime.now() : DateTime.fromISO(nowParam);

    if (!now.isValid) {
        return res.status(400).json({
            error: "Invalid 'now' parameter",
            message: `The 'now' query parameter must be a valid ISO 8601 date-time string, e.g. 2025-04-03T19:15:00. Current value: '${nowParam}'`
        });
    }

    res.locals.now = now;
    next();
}
