import test from 'node:test';
import assert from 'node:assert/strict';

// Just enough of Knockout for the view model
globalThis.ko = {
    observable: (value) => () => value,
    computed: (read) => () => read()
};

const { default: EventViewModel } = await import('../public/EventViewModel.js');

const when = (details) => new EventViewModel({
    date: '10/07/2026', endDate: '10/07/2026', startTime: '18:00:00', endTime: '20:00:00', ...details
}).when();

test('an event on one day shows its date once', () => {
    assert.equal(when({}), '10/07/2026 18:00 - 20:00');
});

test('an event over several days shows both dates', () => {
    assert.equal(when({ endDate: '12/07/2026', endTime: '14:00:00' }), '10/07/2026 18:00 - 12/07/2026 14:00');
});

test('leaves out a missing start time', () => {
    assert.equal(when({ startTime: null }), '10/07/2026 - 20:00');
});

test('leaves out a missing end time', () => {
    assert.equal(when({ endTime: null }), '10/07/2026 18:00');
});

test('shows only the date without either time', () => {
    assert.equal(when({ startTime: null, endTime: null }), '10/07/2026');
});

test('shows only the date without either time or an end date', () => {
    assert.equal(when({ endDate: undefined, startTime: null, endTime: '' }), '10/07/2026');
});
