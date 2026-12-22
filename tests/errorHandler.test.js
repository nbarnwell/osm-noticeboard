import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { handleError } from '../errorHandler.js';

// Serves one failing route at / with the handler after it, and returns the base URL
async function serve(t, route) {
    const errorLog = t.mock.method(console, 'error', () => {});
    const warnLog = t.mock.method(console, 'warn', () => {});

    const app = express();
    app.get('/', route);
    app.use(handleError);

    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    t.after(() => {
        server.closeAllConnections();
        server.close();
    });

    return { url: `http://127.0.0.1:${server.address().port}/`, errorLog, warnLog };
}

test('an error with no status is a 500 that hides its message', async (t) => {
    const error = new Error('secret detail');
    const { url, errorLog } = await serve(t, (req, res, next) => next(error));

    const response = await fetch(url);

    assert.equal(response.status, 500);
    assert.match(response.headers.get('content-type'), /^application\/json/);
    assert.deepEqual(await response.json(), { error: 'Internal Server Error' });
    assert.equal(errorLog.mock.callCount(), 1);
    assert.ok(errorLog.mock.calls[0].arguments.includes(error));
});

test('a client error keeps its status and message', async (t) => {
    const { url, errorLog, warnLog } = await serve(t, (req, res, next) =>
        next({ status: 404, message: 'Section 1 not found' }));

    const response = await fetch(url);

    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: 'Section 1 not found' });
    assert.equal(errorLog.mock.callCount(), 0);
    assert.deepEqual(warnLog.mock.calls[0].arguments, ['GET / refused: 404 Section 1 not found']);
});

test('a server error status is kept but its message is hidden', async (t) => {
    const { url } = await serve(t, (req, res, next) =>
        next({ status: 503, message: 'secret detail' }));

    const response = await fetch(url);

    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'Internal Server Error' });
});

test('a status that is not an error code is a 500', async (t) => {
    const { url } = await serve(t, (req, res, next) =>
        next({ status: 200, message: 'secret detail' }));

    const response = await fetch(url);

    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: 'Internal Server Error' });
});

test('an error after the response has started closes the connection', async (t) => {
    let failures = 0;
    const { url } = await serve(t, (req, res, next) => {
        if (failures++ > 0) return res.send('still here');
        res.write('partial');
        next(new Error('too late'));
    });

    await assert.rejects(async () => (await fetch(url)).text());

    const later = await fetch(url);
    assert.equal(await later.text(), 'still here');
});
