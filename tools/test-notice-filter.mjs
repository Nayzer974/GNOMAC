// Tests for lib/noticeFilter.js: which notifications become a card in the island.

import assert from 'node:assert/strict';
import {shouldShowNotice} from '../extension/gnomac@nayzer974.github.io/lib/noticeFilter.js';

// An ordinary notification shows.
assert.equal(shouldShowNotice({urgency: 1}), true);
assert.equal(shouldShowNotice({}), true);
assert.equal(shouldShowNotice({urgency: 2, sourceBanners: true}), true);

// Do Not Disturb silences everything but the urgent ones.
assert.equal(shouldShowNotice({urgency: 1, doNotDisturb: true}), false);
assert.equal(shouldShowNotice({urgency: 2, doNotDisturb: true}), false);
assert.equal(shouldShowNotice({urgency: 3, doNotDisturb: true}), true);

// An application set to "no banners" is silent, unless it is urgent.
assert.equal(shouldShowNotice({urgency: 1, sourceBanners: false}), false);
assert.equal(shouldShowNotice({urgency: 3, sourceBanners: false}), true);
// An unknown application policy is not a reason to hide it.
assert.equal(shouldShowNotice({urgency: 1, sourceBanners: undefined}), true);

// A low-priority message does not take the island.
assert.equal(shouldShowNotice({urgency: 0}), false);
assert.equal(shouldShowNotice({urgency: 3}), true);

console.log('notice-filter: ok');
