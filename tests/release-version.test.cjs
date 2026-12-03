'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { nextVersion } = require('../scripts/release-version.cjs');
test('cada publicación nueva recibe una versión superior a la anterior', () => {
  assert.equal(nextVersion('0.38.0', 'v0.37.0'), '0.38.0');
  assert.equal(nextVersion('0.38.0', 'v0.38.0'), '0.38.1');
  assert.equal(nextVersion('0.38.0', 'v0.38.12'), '0.38.13');
  assert.equal(nextVersion('0.39.0', 'v0.38.12'), '0.39.0');
  assert.throws(() => nextVersion('0.38.0', 'invalid'));
});
