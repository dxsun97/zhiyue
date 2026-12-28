const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScript, controlFrames, flush, filtered, feed } = require('../test-support/zhihu.cjs');

for (const navigation of [true, false]) {
    const event = navigation ? 'currententrychange' : 'popstate';
    test(`${event}：路由切换不依赖 DOM 变化，同一张卡片按新页面的规则重新判断`, (t) => {
        const { window, initial } = loadScript(t, '/', { followVotes: '10' }, { navigation });
        const target = navigation ? window.navigation : window;
        assert.equal(filtered(initial), false);
        for (const [route, hidden] of [
            ['/follow', true],
            ['/hot', false],
            ['/follow', true],
            ['/', false],
        ]) {
            window.history.pushState({}, '', route);
            target.dispatchEvent(new window.Event(event));
            assert.equal(filtered(initial), hidden, route);
            assert.equal(initial.querySelectorAll('[data-zy="jump"]').length, 1);
        }
    });
}

test('正文更新已排队时跳转到热榜，取消旧帧且不残留收起按钮', async (t) => {
    const { window, document, initial } = loadScript(t, '/', { homeVotes: '5' }, { navigation: true });
    const render = controlFrames(window);
    assert.ok(document.querySelector('[data-zy="collapse"]'));
    initial.querySelector('[itemprop=upvoteCount]').content = '1';
    await flush();
    window.history.pushState({}, '', '/hot');
    window.navigation.dispatchEvent(new window.Event('currententrychange'));
    assert.equal(render(), 0);
    assert.equal(filtered(initial), false);
    assert.equal(document.querySelector('[data-zy="collapse"]'), null);
});

test('从往返缓存恢复后，新加载的内容仍按原配置筛选', async (t) => {
    const { window, list, card } = loadScript(t, '/', { keywords: ['广告'] });
    window.dispatchEvent(new window.PageTransitionEvent('pagehide', { persisted: true }));
    window.dispatchEvent(new window.PageTransitionEvent('pageshow', { persisted: true }));
    const ad = card(feed('广告'));
    const answer = card(feed('正常标题'));
    list.append(ad, answer);
    await flush();
    assert.ok(filtered(ad));
    assert.equal(filtered(answer), false);
    assert.equal(answer.querySelectorAll('[data-zy="jump"]').length, 1);
});

test('知乎专栏使用文章发布时间，不挂载首页工具栏', async (t) => {
    const { document, list, window } = loadScript(t, 'https://zhuanlan.zhihu.com/p/42');
    document.head.insertAdjacentHTML(
        'beforeend',
        '<meta property="article:published_time" content="2025-06-15T12:00:00Z">',
    );
    list.insertAdjacentHTML('beforeend', '<header class="Post-Header"><h1>专栏标题</h1></header>');
    await flush();
    const header = list.querySelector('.Post-Header');
    assert.match(header.querySelector('time').textContent, /2025/);
    header.append('作者');
    window.scrollY = 500;
    window.dispatchEvent(new window.Event('scroll'));
    await flush();
    assert.equal(header.querySelectorAll('time').length, 1);
    assert.equal(document.querySelector('[data-zy="collapse"]'), null);
});

test('问题页切换问题编号后不沿用上个作者，匿名问题只展示时间', async (t) => {
    const { document, list, window } = loadScript(t, '/question/123', {}, { navigation: true });
    const source = document.createElement('script');
    source.type = 'application/json';
    source.id = 'js-initialData';
    const questions = {
        123: { author: { name: '公开作者', urlToken: 'public' } },
        456: { author: { name: '私密姓名', urlToken: 'private', isAnonymous: true } },
    };
    source.textContent = JSON.stringify({ initialState: { entities: { questions } } });
    document.head.append(source);
    list.insertAdjacentHTML(
        'beforeend',
        '<div class="QuestionHeader"><meta itemprop="dateCreated" content="2025-06-15T12:00:00Z"></div>',
    );
    await flush();
    const info = () => list.querySelector('[data-zy="info"]').textContent;
    assert.match(info(), /公开作者/);
    window.history.pushState({}, '', '/question/456');
    window.navigation.dispatchEvent(new window.Event('currententrychange'));
    assert.doesNotMatch(info(), /公开作者|私密姓名|提问者/);
    assert.match(info(), /创建：2025/);
    assert.equal(list.querySelectorAll('[data-zy="info"]').length, 1);
});
