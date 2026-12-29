import assert from 'node:assert/strict';
import { test } from 'node:test';
import { apiBase, isOwnedProxyFrame, proxyFrameUrl } from '../src/data/hosting';
test('only owned Firebase origins use remote API; local and Render remain same-origin', () => {
 for (const origin of ['https://pad-67122.web.app','https://pad-67122.firebaseapp.com','https://pg.grvua.me']) assert.equal(apiBase(origin),'https://panegrid.onrender.com');
 assert.equal(apiBase('http://localhost:3000'),''); assert.equal(apiBase('https://pad-67122.web.app.evil.com'),'');
});
test('sandbox bridge verifies exact API origin and path', () => {
 const origin='https://pad-67122.web.app', src=proxyFrameUrl(origin,'https://example.com/?a=1','pane-1',2);
 assert.equal(new URL(src).searchParams.get('url'),'https://example.com/?a=1');
 assert.equal(isOwnedProxyFrame(origin,src),true);
 assert.equal(isOwnedProxyFrame(origin,'https://panegrid.onrender.com.evil.com/api/proxy?x=1'),false);
 assert.equal(isOwnedProxyFrame(origin,'https://panegrid.onrender.com/api/other'),false);
 assert.equal(isOwnedProxyFrame('http://localhost:3000','/api/proxy?x=1'),true);
});
