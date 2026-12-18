import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hotspotLinkProps, safeLink } from './safeLink.ts';

test('links that can run code are refused, however they are written', () => {
  for (const link of ['javascript:alert(1)', ' JAVASCRIPT:alert(1)', 'java\tscript:alert(1)', 'java\nscript:alert(1)', '\u0001javascript:alert(1)', 'data:text/html,<script>1</script>', 'vbscript:x', 'blob:https://a.b/c', 'file:///etc/passwd']) {
    assert.equal(safeLink(link), undefined, JSON.stringify(link));
  }
});

test('normal links work', () => {
  for (const link of ['https://shop.com/a?b=1#c', 'http://shop.com', 'mailto:a@b.com', 'tel:+911234', '/about', '//cdn.com/x']) {
    assert.equal(safeLink(link), link);
  }
  assert.equal(safeLink('shop.com/chair'), 'https://shop.com/chair');
  assert.equal(safeLink('www.shop.com:8080'), 'https://www.shop.com:8080');
  for (const empty of ['', '  ', '#', undefined, null]) assert.equal(safeLink(empty), undefined);
});

test('websites open in a new tab, everything else in place', () => {
  assert.deepEqual(hotspotLinkProps('shop.com'), { href: 'https://shop.com', target: '_blank', rel: 'noopener noreferrer' });
  assert.equal(hotspotLinkProps('tel:+91').target, '_self');
  assert.equal(hotspotLinkProps('javascript:alert(1)').href, '#');
});
