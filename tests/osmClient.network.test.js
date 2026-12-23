// Uses the built-in fetch against a local server, to check how real network failures are reported
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'http';
import { OsmRequestError } from '../OsmClient.js';
import { setup } from './support/osmFakes.js';

async function startServer(t, handler) {
    const server = http.createServer(handler);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const close = () => new Promise(resolve => {
        server.close(resolve);
        server.closeAllConnections();
    });
    t.after(close);
    return { url: `http://127.0.0.1:${server.address().port}`, close };
}

function setupClient(t, url, options) {
    const context = setup(t, { fetch: undefined, ...options });
    context.client.osmRoot = url;
    return context;
}

const isRetryable = (error) => error instanceof OsmRequestError && error.retryable;

test('a JSON response is returned, and the token is sent', async (t) => {
    let authorization;
    const { url } = await startServer(t, (req, res) => {
        authorization = req.headers.authorization;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"a":1}');
    });
    const { client } = setupClient(t, url);

    assert.deepEqual(await client.getTerms(), { a: 1 });
    assert.equal(authorization, 'Bearer token-1');
});

test('a server that never answers gives a retryable error', async (t) => {
    const { url } = await startServer(t, () => {});
    const { client } = setupClient(t, url, { requestTimeoutMs: 100 });

    await assert.rejects(client.getTerms(), isRetryable);
});

test('a body that stalls part-way gives a retryable error', async (t) => {
    const { url } = await startServer(t, (req, res) => {
        res.writeHead(200, { 'Content-Length': '100' });
        res.write('{"a":');
    });
    const { client } = setupClient(t, url, { requestTimeoutMs: 100 });

    await assert.rejects(client.getTerms(), isRetryable);
});

test('a connection cut part-way through the body gives a retryable error', async (t) => {
    const { url } = await startServer(t, (req, res) => {
        res.writeHead(200, { 'Content-Length': '100' });
        res.write('{"a":', () => res.socket.destroy());
    });
    const { client } = setupClient(t, url);

    await assert.rejects(client.getTerms(), isRetryable);
});

test('a refused connection gives a retryable error that says why', async (t) => {
    const { url, close } = await startServer(t, () => {});
    await close();
    const { client } = setupClient(t, url);

    await assert.rejects(client.getTerms(), (error) =>
        isRetryable(error) && error.message.includes('ECONNREFUSED'));
});

test('a large error body is saved shortened', async (t) => {
    const { url } = await startServer(t, (req, res) => {
        res.writeHead(500);
        res.end('x'.repeat(500_000));
    });
    const { client, state } = setupClient(t, url);

    await assert.rejects(client.getTerms(), isRetryable);
    assert.equal(state.apiState.LastResponseBody, 'x'.repeat(5000) + '... (truncated)');
});
