// Express error middleware: register it after every route, or their errors won't reach it
export function handleError(err, req, res, next) {
    const isClientError = err.status >= 400 && err.status < 500;

    if (isClientError) {
        console.warn(`${req.method} ${req.originalUrl} refused: ${err.status} ${err.message}`);
    } else {
        console.error(`${req.method} ${req.originalUrl} failed:`, err);
    }

    // Too late to send a different response, so let Express close the connection
    if (res.headersSent) return next(err);

    // Messages on server errors can hold internal details, so they are only logged
    const status = err.status >= 400 && err.status < 600 ? err.status : 500;
    res.status(status).json({ error: isClientError ? err.message : 'Internal Server Error' });
}
