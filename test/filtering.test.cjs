const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScript, feed, flush, filtered } = require('../test-support/zhihu.cjs');

for (const [page, route] of [
    ['home', '/'],
    ['follow', '/follow'],
    ['question', '/question/42'],
]) {
    test(`${page}：回答和文章分别校验两项互动门槛，达标或缺失的计数不误判`, async (t) => {
        const { card, list } = loadScript(t, route, { [page + 'Votes']: '10', [page + 'Comments']: '2' });
        const cases = [
            [10, 2, false],
            [9, 2, true],
            [10, 1, true],
            [null, 2, false],
            [null, 0, true],
            [12, null, false],
            [null, null, false],
        ];
        const rows = [];
        for (const type of ['AnswerItem', 'ArticleItem']) {
            for (const [votes, comments, hidden] of cases) {
                const row = card(`<div class="ContentItem ${type}">
                    ${votes === null ? '' : `<meta itemprop="upvoteCount" content="${votes}">`}
                    ${comments === null ? '' : `<meta itemprop="commentCount" content="${comments}">`}
                </div>`);
                rows.push({ row, hidden, label: `${type} votes=${votes} comments=${comments}` });
                list.append(row);
            }
        }
        await flush();
        for (const { row, hidden, label } of rows) assert.equal(filtered(row), hidden, label);
    });
}

test('互动计数按字段回退：优先使用 meta，缺失字段从卡片数据读取，更新后重新判断', async (t) => {
    const { initial } = loadScript(t, '/', { homeVotes: '8', homeComments: '0' });
    const item = initial.querySelector('.AnswerItem');
    function stats(comments) {
        item.dataset.zaExtraModule = JSON.stringify({ card: { content: { upvote_num: 0, comment_num: comments } } });
    }
    stats(0);
    await flush();
    assert.ok(filtered(initial));
    stats(1);
    await flush();
    assert.ok(!filtered(initial));
    item.querySelector('[itemprop=upvoteCount]').remove();
    await flush();
    assert.ok(filtered(initial));
    item.removeAttribute('data-za-extra-module');
    await flush();
    assert.ok(!filtered(initial));
});

test('关注页聚合动态按行为过滤，不把昵称当作行为，也不改动原链接', async (t) => {
    const { list, card } = loadScript(t, '/follow', { watched: true, agree: true });
    const group = card(feed('普通回答') + feed('关注动态', '关注了问题') + feed('赞同动态', '赞同了回答'));
    const user = group.querySelector('.FeedSource a');
    user.href = '/people/test';
    user.textContent = '关注了又赞同了';
    list.append(group);
    await flush();
    assert.deepEqual([...group.querySelectorAll('.Feed')].map(filtered), [false, true, true]);
    assert.equal(group.querySelector('.FeedSource a'), user);
    assert.equal(user.textContent, '关注了又赞同了');
    assert.ok(!filtered(group));
});

test('卡片从想法复用为文章、付费回答和普通回答时只保留当前状态', async (t) => {
    const { initial } = loadScript(t, '/', { article: true, pin: true, paid: true });
    const item = initial.querySelector('.ContentItem');
    const link = item.querySelector('h2 a');
    for (const url of ['/pin/12', 'https://zhuanlan.zhihu.com/p/13']) {
        link.href = url;
        await flush();
        assert.ok(filtered(initial), url);
    }
    link.href = '/question/42/answer/99';
    item.insertAdjacentHTML('beforeend', '<div data-paid="true"></div>');
    await flush();
    assert.ok(filtered(initial));
    item.querySelector('[data-paid]').dataset.paid = 'false';
    await flush();
    assert.ok(!filtered(initial));
    const jumps = item.querySelectorAll('[data-zy="jump"]');
    assert.equal(jumps.length, 1);
    assert.equal(jumps[0].pathname, '/question/42');
});
