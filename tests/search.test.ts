import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inferBrowseMode, normalizeUrlInput, inPaneResultsUrl } from '../src/data/presets';

test('Google query uses its embeddable result page', () => {
  const url = new URL(normalizeUrlInput('rust programming'));
  assert.equal(url.hostname, 'www.google.com');
  assert.equal(url.searchParams.get('q'), 'rust programming');
  assert.equal(url.searchParams.get('igu'), '1');
  assert.equal(inferBrowseMode(url.href), 'direct');
});

test('DuckDuckGo HTML and Bing honor the engine and encode search text', () => {
  for (const engine of ['duckduckgo', 'bing'] as const) {
    const query = 'नमस्ते & Rust + C++ #?';
    const url = new URL(normalizeUrlInput(query, engine));
    assert.equal(url.hostname, engine === 'duckduckgo' ? 'html.duckduckgo.com' : 'www.bing.com');
    assert.equal(url.searchParams.get('q'), query);
    assert.equal(inferBrowseMode(url.href), 'proxy');
  }
});

test('bare domains, queries, fragments and HTTPS URL inputs remain URLs', () => {
  for (const [input, expected] of [
    ['example.com', 'https://example.com/'],
    ['example.com/path?q=one#two', 'https://example.com/path?q=one#two'],
    ['example.com?x=1', 'https://example.com/?x=1'],
    ['example.com:8443/path', 'https://example.com:8443/path'],
    ['https://example.org/foo', 'https://example.org/foo'],
  ]) assert.equal(normalizeUrlInput(input), expected);
});

test('explicit Google search gets correct embedding mode without losing its query', () => {
  const url = new URL(normalizeUrlInput('https://www.google.com/search?q=C%2B%2B&hl=en'));
  assert.equal(url.searchParams.get('q'), 'C++');
  assert.equal(url.searchParams.get('hl'), 'en');
  assert.equal(url.searchParams.get('igu'), '1');
});

test('blank input, ordinary terms, Unicode and unsafe schemes never cause errors', () => {
  assert.equal(normalizeUrlInput('  '), '');
  for (const query of ['hello world', 'C++ & Rust', 'こんにちは', 'javascript:alert(1)', '\uD800']) {
    const result = new URL(normalizeUrlInput(query));
    assert.equal(result.protocol, 'https:');
    assert.equal(result.hostname, 'www.google.com');
  }
});

test('YouTube shortcuts use the existing YouTube-specific navigation route', () => {
  for (const value of ['YouTube','yt','youtube.com']) {
    const url = normalizeUrlInput(value);
    assert.equal(new URL(url).hostname.replace(/^www\./, ''), 'youtube.com');
    assert.equal(inferBrowseMode(url), 'proxy');
  }
  const url = new URL(normalizeUrlInput('youtube rust programming tutorial'));
  assert.equal(url.pathname, '/results');
  assert.equal(url.searchParams.get('search_query'), 'rust programming tutorial');
  assert.equal(inferBrowseMode(url.href), 'proxy');
});

test('valid YouTube video links use official embed URLs, preserving the start time', () => {
  const id = 'abcdefghijk';
  for (const url of [
    `https://youtu.be/${id}?t=1m30s`,
    `https://www.youtube.com/watch?v=${id}&t=90`,
    `https://www.youtube.com/shorts/${id}?start=90`,
    `https://www.youtube.com/live/${id}?t=90s`,
  ]) {
    const normalized = new URL(normalizeUrlInput(url));
    assert.equal(normalized.pathname, `/embed/${id}`);
    assert.equal(normalized.searchParams.get('start'), '90');
    assert.equal(inferBrowseMode(normalized.href), 'direct');
  }
  assert.equal(normalizeUrlInput(`https://youtube.com.example.org/watch?v=${id}`), `https://youtube.com.example.org/watch?v=${id}`);
});

test('cross-provider result links decode before selecting the destination mode', () => {
  const target = 'https://www.youtube.com/watch?v=abcdefghijk';
  const encoded = Buffer.from(target).toString('base64url');
  const redirect = `https://www.bing.com/ck/a?u=a1${encoded}`;
  assert.equal(normalizeUrlInput(redirect), 'https://www.youtube.com/embed/abcdefghijk');
  assert.equal(inferBrowseMode(normalizeUrlInput(redirect)), 'direct');
  assert.equal(normalizeUrlInput('https://www.bing.com/ck/a?u=a1@@@'), 'https://www.bing.com/ck/a?u=a1@@@');
  assert.equal(normalizeUrlInput('youtub'), 'https://www.youtube.com/');
});

test('explicit alternate result route preserves the original search query', () => {
  const result = new URL(inPaneResultsUrl('https://www.google.com/search?q=C%2B%2B+%26+Rust&igu=1'));
  assert.equal(result.hostname, 'www.bing.com');
  assert.equal(result.searchParams.get('q'), 'C++ & Rust');
  assert.equal(inPaneResultsUrl('https://example.org/search?q=test'), '');
  assert.equal(inPaneResultsUrl('https://www.google.com/'), '');
});
