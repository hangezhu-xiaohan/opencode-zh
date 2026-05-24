import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify, loadFilters } from '../lib/classify.mjs';

const filters = {
  seeds: ['start opencode tui', 'Lists files in current directory'],
  blocklist: [/^https?:\/\//, /^Matcher error:/, /\$\{/],
  allowlist: [],
};

test('seed-matched string is Tier 1', () => {
  const r = classify('start opencode tui', filters);
  assert.equal(r.tier, 1);
  assert.equal(r.included, true);
});

test('URL is blocked', () => {
  const r = classify('https://example.com/foo', filters);
  assert.equal(r.included, false);
  assert.equal(r.blockedBy, 'blocklist');
});

test('Sentence-like long string is Tier 2', () => {
  const r = classify('Generate a configuration file for this project.', filters);
  assert.equal(r.tier, 2);
  assert.equal(r.included, true);
});

test('All-caps acronym disqualifies Tier 2', () => {
  const r = classify('Read the HTTP request body from socket.', filters);
  assert.equal(r.tier, 3);
});

test('Short non-seed string is Tier 3', () => {
  const r = classify('hello world', filters);
  assert.equal(r.tier, 3);
});

test('Matcher error is blocked', () => {
  const r = classify('Matcher error: snapshot mismatch.', filters);
  assert.equal(r.included, false);
});

test('Template literal interpolation is blocked', () => {
  const r = classify('Welcome ${user.name} to opencode.', filters);
  assert.equal(r.included, false);
});

test('classify assigns category for seed-matched cmd description', () => {
  const r = classify('start opencode tui', filters);
  assert.equal(r.category, 'cli.command_desc');
});

test('classify assigns category for seed-matched tool description', () => {
  const r = classify('Lists files in current directory', filters);
  assert.equal(r.category, 'tool.description');
});
