const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScript, feed, flush, filtered, openSettings, controlFrames } = require('../test-support/zhihu.cjs');

// 信息流用例预设了常用过滤规则；首次安装场景直接使用 loadScript。
function setup(t, route = '/follow', extra = {}) {
    return loadScript(t, route, {
        agree: true,
        keywords: ['noise'],
        followVotes: '0',
        authors: ['Blocked'],
        search: true,
        ...extra,
    });
}

test('直达问题跟随复用的卡片更新，不给纯问题链接重复加按钮', async (t) => {
    const { initial } = setup(t);
    const shortcut = () => initial.querySelector('[data-zy="jump"]');
    assert.equal(shortcut().pathname, '/question/123');
    initial.querySelector('h2 a').href = '/question/789/answer/88';
    await flush();
    assert.equal(initial.querySelectorAll('[data-zy="jump"]').length, 1);
    assert.equal(shortcut().pathname, '/question/789');
    initial.querySelector('h2 a').href = '/question/789';
    await flush();
    assert.equal(shortcut(), null);
});

test('标题两侧的标签与直达入口可独立关闭，发布时间另起一行', async (t) => {
    for (const badge of [true, false]) {
        for (const jump of [true, false]) {
            const { initial, window } = setup(t, '/follow', { badge, jump });
            const title = initial.querySelector('h2');
            const link = title.querySelector('a');
            link.textContent = '这是一条用于检查换行的长标题'.repeat(6);
            title.after(
                Object.assign(window.document.createElement('meta'), {
                    content: '2026-12-24T04:00:00.000Z',
                }),
            );
            title.nextElementSibling.setAttribute('itemprop', 'dateCreated');
            await flush();
            assert.equal(window.getComputedStyle(title).display, 'block');
            if (badge || jump) {
                assert.equal(window.getComputedStyle(link).display, 'inline');
                assert.equal(window.getComputedStyle(link).whiteSpace, 'normal');
            }
            assert.equal(title.dataset.zyType, badge ? '问题' : undefined);
            assert.equal(title.firstElementChild, link);
            const shortcut = title.querySelector('[data-zy="jump"]');
            assert.equal(Boolean(shortcut), jump);
            if (shortcut) {
                assert.equal(link.nextSibling, shortcut);
                assert.equal(window.getComputedStyle(title).textWrap, 'pretty');
                const tag = window.getComputedStyle(shortcut);
                assert.equal(tag.display, 'inline');
                assert.equal(tag.verticalAlign, 'middle');
                assert.equal(tag.fontWeight, '400');
                assert.equal(tag.backgroundColor, 'rgba(23, 114, 246, 0.1)');
                assert.equal(tag.whiteSpace, 'nowrap');
            }
            const time = title.querySelector('time');
            assert.equal(title.lastElementChild, time);
            assert.equal(window.getComputedStyle(time).display, 'block');
        }
    }
});

test('带容器的标题保留链接和高亮，直达问题紧贴容器末尾', async (t) => {
    const { list, card, window } = setup(t);
    const item = card(feed('标题含有<em>高亮</em>文字'));
    const link = item.querySelector('h2 a');
    const wrapper = window.document.createElement('div');
    link.replaceWith(wrapper);
    wrapper.append(link);
    list.append(item);
    await flush();
    assert.equal(window.getComputedStyle(wrapper).display, 'inline');
    assert.equal(wrapper.nextSibling.dataset.zy, 'jump');
    assert.equal(link.innerHTML, '标题含有<em>高亮</em>文字');
});

test('重新启用直达问题后，标签紧跟标题且位于发布时间之前', async (t) => {
    const context = setup(t, '/follow', { jump: false });
    const title = context.initial.querySelector('h2');
    title.after(Object.assign(context.document.createElement('meta'), { content: '2026-12-24' }));
    title.nextElementSibling.setAttribute('itemprop', 'dateCreated');
    await flush();
    const time = title.querySelector('time');
    assert.ok(time);
    const form = openSettings(context);
    form.elements.jump.checked = true;
    form.requestSubmit();
    await flush();
    const shortcut = title.querySelector('[data-zy="jump"]');
    assert.equal(shortcut.previousElementSibling, title.querySelector('a'));
    assert.equal(shortcut.nextElementSibling, time);
});

test('批量加载时按动态过滤，保留聚合卡片里的其他回答', async (t) => {
    const { document, list, card } = setup(t);
    const bundle = document.createElement('section');
    const group = card(feed('a', '赞同了回答') + feed('b'));
    group.classList.add('TopstoryItem-feedList');
    const author = card(feed('c'));
    author.querySelector('.ContentItem').dataset.zop = '{"authorName":"Blocked"}';
    const keyword = card(feed('NOISE'));
    bundle.append(group, author, keyword);
    list.append(bundle);
    await flush();
    assert.equal(filtered(group), false);
    assert.deepEqual([...group.querySelectorAll('.Feed')].map(filtered), [true, false]);
    assert.ok(filtered(author));
    assert.ok(filtered(keyword));
});

test('关注页零赞过滤随计数更新', async (t) => {
    const { list, card } = setup(t);
    const zero = card(feed('a', '回答了问题', 0));
    list.append(zero);
    await flush();
    assert.ok(filtered(zero));
    zero.querySelector('meta[itemprop=upvoteCount]').content = '1';
    await flush();
    assert.equal(filtered(zero), false);
});

test('推荐页不套用关注页的阈值', async (t) => {
    const { list, card } = setup(t, '/');
    const zero = card(feed('a', '回答了问题', 0));
    list.append(zero);
    await flush();
    assert.equal(filtered(zero), false);
    assert.ok(zero.querySelector('[data-zy="jump"]'));
});

test('缓存面板重新显示时应用过滤规则', async (t) => {
    const { document, list, card } = setup(t);
    const pane = document.querySelector('main');
    pane.setAttribute('aria-hidden', 'true');
    const stashed = card(feed('Noise'));
    list.append(stashed);
    await flush();
    assert.equal(filtered(stashed), false);
    pane.setAttribute('aria-hidden', 'false');
    await flush();
    assert.ok(filtered(stashed));
});

test('回答反复展开时仅保留知乎底部时间，收起后顶部只恢复一条', async (t) => {
    const { initial, document, window } = setup(t, '/', { toolbar: false });
    const item = initial.querySelector('.AnswerItem');
    item.insertAdjacentHTML(
        'beforeend',
        `
        <meta itemprop="dateCreated" content="2026-12-24T04:00:00Z">
        <meta itemprop="dateModified" content="2026-12-25T04:00:00Z">
        <div class="RichContent is-collapsed"></div>`,
    );
    const body = item.querySelector('.RichContent');
    const topTimes = () => item.querySelectorAll('[data-zy="time"]');
    await flush();
    assert.equal(topTimes().length, 1);
    const original = topTimes()[0];
    const check = (display) => {
        assert.equal(topTimes().length, 1);
        assert.equal(topTimes()[0], original);
        assert.equal(window.getComputedStyle(original).display, display);
    };
    for (let i = 0; i < 2; i++) {
        const author = document.createElement('div');
        author.className = 'ContentItem-meta';
        body.before(author);
        await flush();
        check('block');
        const scans = countScans(initial);
        body.classList.remove('is-collapsed');
        await flush();
        check('none');
        assert.equal(scans(), 0);
        const native = document.createElement('div');
        native.className = 'ContentItem-time';
        native.textContent = '编辑于 2026-12-25';
        body.append(native);
        await flush();
        check('none');
        assert.equal(body.querySelector('.ContentItem-time'), native);
        assert.equal(native.textContent, '编辑于 2026-12-25');
        author.remove();
        native.remove();
        body.classList.add('is-collapsed');
        await flush();
        check('block');
        assert.match(item.querySelector('h2 time').title, /^编辑于 /);
    }
});

test('时间元数据变化后更新或移除时间栏', async (t) => {
    const { initial, document } = setup(t);
    const created = document.createElement('meta');
    created.setAttribute('itemprop', 'dateCreated');
    created.content = '2026-12-24T04:00:00.000Z';
    initial.querySelector('.ContentItem').append(created);
    await flush();
    assert.equal(initial.querySelector('time').dateTime, created.content);
    created.content = '';
    await flush();
    assert.equal(initial.querySelector('time'), null);
});

test('新版工具栏可收起回答', (t) => {
    const { initial, document } = setup(t);
    let count = 0;
    initial.querySelector('button').onclick = () => count++;
    document.querySelector('[data-zy="collapse"]').click();
    assert.equal(count, 1);
});

test('页面顶部有可收起的回答或评论时展示收起全部，移除内容后清理', async (t) => {
    const { initial, document, list } = setup(t, '/');
    const count = () => document.querySelectorAll('[data-zy="collapse"]').length;
    const toggle = initial.querySelector('.ContentItem-actions button');
    toggle.textContent = '阅读全文';
    await flush();
    assert.equal(count(), 0);
    toggle.textContent = '收起回答';
    await flush();
    assert.equal(count(), 1);
    toggle.onclick = () => {
        toggle.textContent = '阅读全文';
    };
    document.querySelector('[data-zy="collapse"]').click();
    await flush();
    assert.equal(count(), 0);
    list.insertAdjacentHTML('beforeend', '<div class="Comments-container"><button>收起评论</button></div>');
    await flush();
    assert.equal(count(), 1);
    list.querySelector('.Comments-container').remove();
    await flush();
    assert.equal(count(), 0);
});

test('已折叠但保留收起节点的回答不触发工具栏，评论仍可独立收起', async (t) => {
    const { document, initial } = setup(t, '/');
    const button = () => document.querySelector('[data-zy="collapse"]');
    const bar = initial.querySelector('.ContentItem-actions');
    bar.insertAdjacentHTML('beforebegin', '<div class="RichContent is-collapsed"></div>');
    await flush();
    assert.equal(button(), null);
    bar.insertAdjacentHTML('beforeend', '<button aria-label="收起评论"></button>');
    await flush();
    assert.ok(button());
    bar.lastElementChild.hidden = true;
    await flush();
    assert.equal(button(), null);
    initial.querySelector('.RichContent').classList.remove('is-collapsed');
    await flush();
    assert.ok(button());
});

test('未展开内容时下滚也显示收起全部，回顶隐藏，热榜不响应滚动', async (t) => {
    const { window, document, initial } = setup(t, '/');
    initial.querySelector('button').textContent = '阅读全文';
    await flush();
    const scroll = (y) => {
        window.scrollY = y;
        window.dispatchEvent(new window.Event('scroll'));
        return document.querySelectorAll('[data-zy="collapse"]').length;
    };
    assert.equal(scroll(0), 0);
    assert.equal(scroll(350), 1);
    assert.equal(scroll(600), 1);
    assert.equal(scroll(0), 0);
    window.history.pushState({}, '', '/hot');
    document.title = '热榜';
    await flush();
    assert.equal(scroll(350), 0);
});

test('主栏独立滚动时跟随回顶工具栏，忽略评论区内部滚动', async (t) => {
    const context = setup(t, '/');
    const { window, document, initial } = context;
    initial.querySelector('button').textContent = '阅读全文';
    const group = document.querySelector('.CornerButtonsGroup');
    group.innerHTML = '<div class="CornerAnimayedFlex"><button>回到顶部</button></div>';
    await flush();
    const scroll = (target, y) => {
        target.scrollTop = y;
        target.dispatchEvent(new window.Event('scroll'));
        return document.querySelector('[data-zy="collapse"]');
    };
    assert.equal(scroll(initial, 250), null);
    const pane = document.querySelector('main');
    assert.equal(scroll(pane, 250)?.parentElement, group);
    assert.equal(group.querySelectorAll('button:not([data-zy])').length, 1);
    for (const enabled of [false, true]) {
        const form = openSettings(context);
        form.elements.toolbar.checked = enabled;
        form.requestSubmit();
        await flush();
        assert.equal(Boolean(document.querySelector('[data-zy="collapse"]')), enabled);
    }
    assert.equal(scroll(pane, 0), null);
});

test('收起全部复用原生按钮样式和 tooltip 配置，不继承原生操作', async (t) => {
    const { document, window, initial } = setup(t, '/');
    const group = document.querySelector('.CornerButtonsGroup');
    group.innerHTML =
        '<button class="Button CornerButton css-native is-active" id="back" ' +
        'data-tooltip="回到顶部" data-tooltip-position="left" data-tooltip-will-hide-on-click="true" ' +
        'data-za-detail-view-element_name="back">回到顶部</button>';
    const native = group.firstElementChild;
    native.getBoundingClientRect = () => ({ left: 920, top: 650, width: 40, height: 40 });
    const style = document.createElement('style');
    style.textContent =
        '.CornerButtonsGroup > .css-native { border-radius: 13px; background-color: rgb(232, 234, 236); }';
    document.head.append(style);
    await flush();
    const button = document.querySelector('[data-zy="collapse"]');
    assert.equal(button.className, 'Button CornerButton css-native');
    assert.equal(button.parentElement, group);
    assert.equal(window.getComputedStyle(button).backgroundColor, 'rgb(232, 234, 236)');
    assert.equal(window.getComputedStyle(button).borderRadius, '13px');
    assert.equal(button.dataset.tooltip, '收起全部');
    assert.equal(button.dataset.tooltipPosition, 'left');
    assert.equal(button.dataset.tooltipWillHideOnClick, 'true');
    assert.equal(button.title, '');
    assert.equal(button.id, '');
    assert.ok(!button.hasAttribute('data-za-detail-view-element_name'));
    let clicks = 0;
    initial.querySelector('button').onclick = () => clicks++;
    native.onclick = () => assert.fail('不应触发回顶');
    button.click();
    assert.equal(clicks, 1);
    group.innerHTML =
        '<div data-tooltip="看山" data-tooltip-position="top">' +
        '<button class="CornerButton css-replaced" aria-label="看山"></button></div>';
    group.querySelector('button').getBoundingClientRect = () => ({ left: 920, top: 698, width: 40, height: 40 });
    await flush();
    assert.equal(button.className, 'CornerButton css-replaced');
    assert.equal(button.parentElement, group);
    assert.equal(button.dataset.tooltipPosition, 'top');
    assert.equal(button.dataset.tooltip, '收起全部');
});

test('通栏工具栏只按回顶按钮横向定位，按钮未加载时回退到右下角', async (t) => {
    const { window, document } = setup(t, '/');
    const group = document.querySelector('.CornerButtonsGroup');
    group.getBoundingClientRect = () => ({ left: 0, width: window.innerWidth });
    group.innerHTML = '<div class="CornerAnimayedFlex"><button data-tooltip="回到顶部"></button></div>';
    const native = group.querySelector('button');
    native.getBoundingClientRect = () => ({ left: 900, top: 650, width: 40, height: 40 });
    await flush();
    const button = document.querySelector('[data-zy="collapse"]');
    assert.equal(button.style.left, '');
    assert.equal(button.style.right, window.innerWidth - 940 + 'px');
    assert.equal(button.getAttribute('aria-label'), '收起全部');
    assert.ok(button.querySelector('svg[aria-hidden="true"]'));
    native.remove();
    await flush();
    assert.equal(button.style.right, '');
    assert.equal(window.getComputedStyle(button).right, '20px');
});

test('按钮组成为定位容器时，按组内坐标对齐回顶按钮', async (t) => {
    const { window, document } = setup(t, '/');
    const group = document.querySelector('.CornerButtonsGroup');
    const button = group.querySelector('[data-zy="collapse"]');
    Object.defineProperty(button, 'offsetParent', { value: group });
    Object.defineProperties(group, { clientWidth: { value: 48 }, clientHeight: { value: 88 } });
    group.getBoundingClientRect = () => ({ left: 920, top: 650 });
    group.querySelector('button:not([data-zy])').getBoundingClientRect = () => ({
        left: 924,
        top: 650,
        width: 40,
        height: 40,
    });
    window.dispatchEvent(new window.Event('resize'));
    assert.equal(button.style.right, '4px');
    assert.equal(button.style.bottom, '96px');
});

test('回顶按钮展开、隐藏和移除时，收起全部保持固定位置', async (t) => {
    const { window, document } = setup(t, '/');
    const group = document.querySelector('.CornerButtonsGroup');
    group.innerHTML =
        '<div class="CornerAnimayedFlex"><button aria-label="回到顶部"></button></div><button>反馈</button>';
    const native = group.querySelector('button');
    const anchor = group.lastElementChild;
    anchor.getClientRects = () => [anchor.getBoundingClientRect()];
    anchor.getBoundingClientRect = () => ({ left: 920, top: 698, width: 40, height: 40 });
    native.getClientRects = () => [native.getBoundingClientRect()];
    native.getBoundingClientRect = () => ({ left: 920, top: 690, width: 40, height: 40 });
    await flush();
    const button = document.querySelector('[data-zy="collapse"]');
    assert.equal(button.parentElement, group);
    assert.equal(group.querySelectorAll('button:not([data-zy])').length, 2);
    assert.equal(window.getComputedStyle(button).position, 'fixed');
    assert.equal(button.style.right, window.innerWidth - 960 + 'px');
    const bottom = window.innerHeight - 650 + 8 + 'px';
    assert.equal(button.style.bottom, bottom);
    button.getBoundingClientRect = () => ({ left: 920, top: 602, width: 40, height: 40 });
    window.dispatchEvent(new window.Event('resize'));
    assert.equal(button.style.bottom, bottom);
    native.getBoundingClientRect = () => ({ left: 920, top: 650, width: 40, height: 40 });
    native.hidden = true;
    await flush();
    assert.equal(button.style.bottom, bottom);
    native.hidden = false;
    await flush();
    assert.equal(button.style.bottom, bottom);
    native.remove();
    await flush();
    assert.equal(button.style.bottom, bottom);
    anchor.getBoundingClientRect = () => ({ left: 610, top: 568, width: 40, height: 40 });
    window.dispatchEvent(new window.Event('resize'));
    assert.equal(button.style.right, window.innerWidth - 650 + 'px');
    assert.equal(button.style.bottom, window.innerHeight - 520 + 8 + 'px');
});

test('收起全部同步原生按钮宽高、图标颜色和尺寸，并保持两段间距相等', async (t) => {
    const { window, document } = setup(t, '/');
    const group = document.querySelector('.CornerButtonsGroup');
    group.innerHTML = '<button aria-label="回到顶部"><svg><path/></svg></button><button>看山</button>';
    const [back, other] = group.querySelectorAll('button');
    const style = document.createElement('style');
    style.textContent =
        '.CornerButtonsGroup path { fill: rgb(137, 147, 164) }' +
        'html[data-theme="dark"] .CornerButtonsGroup path { fill: rgb(218, 221, 225) }';
    document.head.append(style);
    back.getBoundingClientRect = () => ({ left: 920, width: 52, top: 598, height: 44 });
    other.getBoundingClientRect = () => ({ left: 920, width: 52, top: 656, height: 44 });
    back.querySelector('svg').getBoundingClientRect = () => ({ width: 20, height: 20 });
    await flush();
    const button = document.querySelector('[data-zy="collapse"]');
    const css = (name) => button.style.getPropertyValue('--zy-' + name);
    assert.equal(css('corner-width'), '52px');
    assert.equal(css('corner-height'), '44px');
    assert.equal(css('icon-width'), '20px');
    assert.equal(css('icon-height'), '20px');
    assert.equal(css('icon-color'), 'rgb(137, 147, 164)');
    assert.equal(button.style.bottom, window.innerHeight - 598 + 14 + 'px');
    document.documentElement.dataset.theme = 'dark';
    await flush();
    assert.equal(css('icon-color'), 'rgb(218, 221, 225)');
    back.remove();
    await flush();
    assert.equal(button.style.bottom, window.innerHeight - 598 + 14 + 'px');
});

test('多个常驻按钮且回顶按钮更高时，收起全部仍在回顶上方', async (t) => {
    const { window, document } = setup(t, '/');
    const group = document.querySelector('.CornerButtonsGroup');
    group.innerHTML =
        '<div class="CornerAnimayedFlex"><button aria-label="回到顶部"></button></div>' +
        '<button>反馈</button><button>看山</button>';
    const [back, feedback, last] = group.querySelectorAll('button');
    back.getBoundingClientRect = () => ({ left: 920, width: 48, top: 550, height: 48 });
    feedback.getBoundingClientRect = () => ({ left: 924, width: 40, top: 610, height: 40 });
    last.getBoundingClientRect = () => ({ left: 924, width: 40, top: 660, height: 40 });
    await flush();
    const button = document.querySelector('[data-zy="collapse"]');
    assert.equal(button.style.right, window.innerWidth - 968 + 'px');
    assert.equal(button.style.getPropertyValue('--zy-corner-width'), '48px');
    assert.equal(button.style.bottom, window.innerHeight - 550 + 12 + 'px');
});

test('只有推荐和关注页启用收起全部，站内跳转和滚动不会残留按钮', async (t) => {
    const { window, document } = setup(t, '/question/123');
    const count = () => document.querySelectorAll('[data-zy="collapse"]').length;
    assert.equal(count(), 0);
    for (const route of ['/', '/question/123/answer/456', '/follow', '/search?q=test', '/hot', '/people/test', '/']) {
        window.history.pushState({}, '', route);
        document.title = route;
        await flush();
        window.scrollY = 500;
        window.dispatchEvent(new window.Event('scroll'));
        assert.equal(count(), route === '/' || route === '/follow' ? 1 : 0, route);
    }
});

test('优先插入 CornerButtons，回顶按钮延迟出现或移除时仍复用同一个按钮', async (t) => {
    const { document, window } = setup(t, '/', { hideRightSidebar: true });
    const group = document.querySelector('.CornerButtonsGroup');
    const collapse = document.querySelector('[data-zy="collapse"]');
    const root = document.createElement('div');
    root.className = 'CornerButtons';
    group.replaceWith(root);
    root.insertAdjacentHTML('beforebegin', '<div aria-label="侧栏锚点"></div>');
    root.innerHTML = '<div class="css-slot"><button class="CornerButton css-native" aria-label="看山"></button></div>';
    await flush();
    const wrapper = collapse.parentElement;
    const check = () => {
        assert.equal(document.querySelectorAll('[data-zy="collapse"]').length, 1);
        assert.equal(root.firstElementChild, wrapper);
        assert.ok(wrapper.matches('div.css-slot'));
        assert.equal(wrapper.firstElementChild, collapse);
        assert.equal(window.getComputedStyle(root).visibility, 'visible');
        assert.equal(window.getComputedStyle(collapse).visibility, 'visible');
        assert.notEqual(window.getComputedStyle(collapse).position, 'fixed');
        assert.equal(collapse.style.bottom, '');
        assert.equal(collapse.style.right, '');
    };
    check();
    assert.ok(collapse.classList.contains('css-native'));
    root.prepend(group);
    await flush();
    check();
    group.remove();
    await flush();
    check();
    root.replaceWith(group);
    await flush();
    assert.equal(wrapper.parentElement, null);
    assert.equal(collapse.parentElement, group);
    assert.equal(window.getComputedStyle(collapse).position, 'fixed');
});

test('收起全部同步同级样式时排除 kanshanEntry，不触发旧版固定定位', async (t) => {
    const { document, window } = setup(t, '/');
    const root = document.createElement('div');
    root.className = 'CornerButtons';
    root.innerHTML =
        '<div class="CornerButtonsGroup kanshanEntry css-slot is-visible"><span><button class="CornerButton kanshanEntry" aria-label="看山"></button></span></div>';
    const peer = root.firstElementChild;
    document.querySelector('.CornerButtonsGroup').replaceWith(root);
    await flush();
    const button = root.querySelector('[data-zy="collapse"]');
    const check = (expected) => {
        assert.equal(button.parentElement, root.firstElementChild);
        assert.equal(button.parentElement.className, expected);
        assert.ok(peer.classList.contains('kanshanEntry'));
        assert.ok(!button.classList.contains('kanshanEntry'));
        assert.notEqual(window.getComputedStyle(button).position, 'fixed');
    };
    check('CornerButtonsGroup css-slot is-visible');
    root.insertAdjacentHTML(
        'afterbegin',
        '<div class="CornerAnimayedFlex"><button aria-label="回到顶部"></button></div>',
    );
    await flush();
    check('CornerButtonsGroup css-slot is-visible');
    peer.className = 'CornerButtonsGroup css-changed kanshanEntry';
    await flush();
    check('CornerButtonsGroup css-changed');
    peer.remove();
    await flush();
    assert.equal(button.parentElement.className, 'CornerAnimayedFlex');
    assert.notEqual(window.getComputedStyle(button).position, 'fixed');
});

test('收起全部保留 CornerAnimayedFlex--kanshan，不继承看山专用高度和回顶隐藏状态', async (t) => {
    const { document, window } = setup(t, '/');
    const style = document.createElement('style');
    style.textContent = '.CornerAnimayedFlex--kanshan {height:76px} .CornerAnimayedFlex--kanshanEntry {height:88px}';
    document.head.append(style);
    const group = document.querySelector('.CornerButtonsGroup');
    group.innerHTML = `<div class="CornerButtons CornerButtons--kanshan">
        <div class="CornerAnimayedFlex CornerAnimayedFlex--kanshan CornerAnimayedFlex--hidden" style="height:0">
            <button class="Button CornerButton Button--plain" aria-label="回到顶部"></button>
        </div>
        <div class="CornerAnimayedFlex CornerAnimayedFlex--kanshan CornerAnimayedFlex--kanshanEntry">
            <button aria-label="看山"></button>
        </div>
    </div>`;
    await flush();
    const wrapper = group.querySelector('[data-zy="collapse-wrapper"]');
    const entry = group.querySelector('[aria-label="看山"]').parentElement;
    const check = () => {
        assert.equal(wrapper.className, 'CornerAnimayedFlex CornerAnimayedFlex--kanshan');
        assert.equal(window.getComputedStyle(wrapper).height, '76px');
    };
    assert.equal(window.getComputedStyle(entry).height, '88px');
    check();
    entry.remove();
    await flush();
    check();
});

test('重建 CornerButtons 时复用按钮和外层 div，切换到热榜时不留占位', async (t) => {
    const { document, window } = setup(t, '/follow');
    const root = document.createElement('div');
    root.className = 'CornerButtons';
    root.innerHTML = '<div><button aria-label="看山"></button></div>';
    document.querySelector('.CornerButtonsGroup').replaceWith(root);
    await flush();
    const wrapper = root.firstElementChild;
    const button = wrapper.querySelector('button[data-zy="collapse"]');
    assert.ok(button);
    const copy = root.cloneNode(true);
    root.replaceWith(copy);
    await flush();
    assert.equal(copy.children.length, 2);
    assert.equal(copy.firstElementChild, wrapper);
    assert.equal(wrapper.firstElementChild, button);
    window.history.pushState({}, '', '/hot');
    document.title = '热榜';
    await flush();
    assert.equal(copy.children.length, 1);
    assert.equal(copy.querySelector('button').getAttribute('aria-label'), '看山');
});

test('滚动时工具栏嵌套或重建只保留一个收起全部按钮', async (t) => {
    const { document, initial } = setup(t);
    const group = document.querySelector('.CornerButtonsGroup');
    const buttons = () => document.querySelectorAll('[data-zy="collapse"]');
    const original = buttons()[0];
    group.insertAdjacentHTML('beforeend', '<div class="CornerAnimayedFlex"><button>回到顶部</button></div>');
    await flush();
    assert.equal(buttons().length, 1);
    group.insertAdjacentHTML(
        'afterend',
        '<div class="CornerButtonsGroup"><div class="CornerAnimayedFlex"></div></div>',
    );
    await flush();
    assert.equal(buttons().length, 1);
    group.remove();
    await flush();
    assert.equal(buttons().length, 1);
    assert.equal(buttons()[0], original);
    const newGroup = document.querySelector('.CornerButtonsGroup');
    assert.equal(original.parentElement, newGroup);
    newGroup.replaceWith(newGroup.cloneNode(true));
    await flush();
    assert.equal(buttons().length, 1);
    assert.equal(buttons()[0], original);
    assert.equal(original.parentElement, document.querySelector('.CornerButtonsGroup'));
    let clicks = 0;
    initial.querySelector('button').onclick = () => clicks++;
    buttons()[0].click();
    assert.equal(clicks, 1);
});

test('热榜、隐藏面板和已过滤的回答不显示收起全部', async (t) => {
    const { document, window, initial } = setup(t, '/hot');
    const button = () => document.querySelector('[data-zy="collapse"]');
    assert.equal(button(), null);
    window.history.pushState({}, '', '/');
    document.title = '推荐';
    await flush();
    assert.ok(button());
    const pane = document.querySelector('main');
    pane.setAttribute('aria-hidden', 'true');
    await flush();
    assert.equal(button(), null);
    pane.setAttribute('aria-hidden', 'false');
    await flush();
    assert.ok(button());
    initial.querySelector('h2 a').textContent = 'noise';
    await flush();
    assert.equal(button(), null);
    initial.querySelector('h2 a').textContent = '普通回答';
    await flush();
    assert.ok(button());
    window.history.pushState({}, '', '/hot');
    document.title = '热榜';
    await flush();
    assert.equal(button(), null);
});

function sideLayout(t, settings) {
    const context = setup(t, '/follow', settings);
    const { window, document, list, initial } = context;
    const layout = document.createElement('div');
    layout.className = 'css-lyu0oi';
    const gap = document.createElement('div');
    gap.className = 'css-12c3wuv';
    const pane = document.querySelector('main');
    pane.before(layout);
    layout.append(gap, pane);
    list.classList.add('Topstory-mainColumn');
    const rect = (top, bottom) => ({ left: 250, right: 850, width: 600, top, bottom });
    list.getBoundingClientRect = () => rect(-200, 1500);
    initial.querySelector('.ContentItem').getBoundingClientRect = () => rect(50, 400);
    const clicks = [];
    initial.querySelector('button').onclick = () => clicks.push('answer');
    window.scrollTo = (options) => clicks.push(options.top);
    function fire(target, type, x, y = 200) {
        const event = new window.MouseEvent(type, {
            bubbles: true,
            cancelable: true,
            button: type === 'click' ? 0 : 2,
            clientX: x,
            clientY: y,
        });
        target.dispatchEvent(event);
        return event.defaultPrevented;
    }
    return { ...context, layout, gap, pane, rect, clicks, fire };
}

test('新版三栏间隙：左键收起最近的回答及评论，右键回到顶部', (t) => {
    const { list, card, initial, layout, gap, rect, clicks, fire } = sideLayout(t);
    const second = card(feed('second'));
    list.append(second);
    second.querySelector('.ContentItem').getBoundingClientRect = () => rect(420, 750);
    second.querySelector('button').onclick = () => clicks.push('second');
    initial.querySelector('.ContentItem-actions').insertAdjacentHTML('beforeend', '<button>收起评论</button>');
    initial.querySelector('button:last-child').onclick = () => clicks.push('comment');
    fire(gap, 'click', 200);
    fire(layout, 'click', 900, 600);
    assert.equal(fire(gap, 'contextmenu', 200), true);
    assert.deepEqual(clicks, ['comment', 'answer', 'second', 0]);
});

for (const [side, x] of [
    ['左', 275],
    ['右', 835],
]) {
    test(`主栏${side}侧内边距：点击主栏自身时支持收起和回顶，正文范围不触发`, (t) => {
        const { list, initial, clicks, fire } = sideLayout(t);
        list.style.padding = '0 48px';
        initial.querySelector('.ContentItem').className = 'ContentItem PinItem';
        const button = initial.querySelector('button');
        button.className = 'Button ContentItem-rightButton';
        button.innerHTML = '<span class="RichContent-collapsedText">收起</span>';
        fire(list, 'click', x);
        assert.deepEqual(clicks, ['answer']);
        assert.equal(fire(list, 'contextmenu', x), true);
        assert.deepEqual(clicks, ['answer', 0]);
        list.style.padding = '0 8px';
        fire(list, 'click', x);
        assert.equal(fire(list, 'contextmenu', x), false);
        assert.deepEqual(clicks, ['answer', 0]);
    });
}

test('嵌套滚动区域使用自身滚动位置，不受冒泡阶段拦截影响', (t) => {
    const { pane, gap, fire, clicks } = sideLayout(t);
    pane.scrollTop = 600;
    gap.addEventListener('contextmenu', (event) => event.stopPropagation());
    assert.equal(fire(gap, 'contextmenu', 200), true);
    assert.equal(pane.scrollTop, 0);
    assert.deepEqual(clicks, []);
});

test('点击评论弹窗遮罩只关闭弹窗，不收起回答或触发回顶', (t) => {
    const { document, gap, clicks, fire } = sideLayout(t);
    const overlay = document.createElement('div');
    overlay.innerHTML = '<div></div><div class="CommentListModal"><div class="Modal-content"></div></div>';
    document.body.append(overlay);
    const mask = overlay.firstElementChild;
    mask.onclick = () => overlay.remove();
    fire(overlay.querySelector('.Modal-content'), 'click', 900);
    assert.equal(fire(mask, 'contextmenu', 200), false);
    assert.equal(fire(mask, 'click', 200), false);
    assert.equal(overlay.isConnected, false);
    assert.deepEqual(clicks, []);
    fire(gap, 'click', 200);
    assert.deepEqual(clicks, ['answer']);
});

test('正文、交互区域、选区和停用快捷操作时保留原生点击与右键菜单', (t) => {
    const { window, initial, layout, gap, fire, clicks } = sideLayout(t);
    layout.insertAdjacentHTML(
        'beforeend',
        '<aside><div></div></aside><a href="#"><span></span></a><div role="dialog"><div></div></div>',
    );
    for (const target of [initial, ...layout.querySelectorAll('aside div, a span, [role=dialog] div')]) {
        assert.equal(fire(target, 'contextmenu', 200), false);
    }
    fire(layout, 'click', 400);
    assert.equal(fire(layout, 'contextmenu', 400), false);
    window.getSelection().selectAllChildren(initial.querySelector('h2'));
    fire(gap, 'click', 200);
    assert.equal(fire(gap, 'contextmenu', 200), false);
    assert.deepEqual(clicks, []);
    const off = sideLayout(t, { sides: false, top: false });
    off.fire(off.gap, 'click', 200);
    assert.equal(off.fire(off.gap, 'contextmenu', 200), false);
    assert.deepEqual(off.clicks, []);
});

test('页面切换后重新判断关注规则，不添加重复按钮', async (t) => {
    const { window, initial, document } = setup(t);
    initial.querySelector('.FeedSource').textContent = '赞同了回答';
    await flush();
    assert.ok(filtered(initial));
    window.history.pushState({}, '', '/');
    document.title = '推荐';
    await flush();
    assert.equal(filtered(initial), false);
    assert.equal(document.querySelectorAll('[data-zy="collapse"]').length, 1);
});

function isVisible(el) {
    return el.ownerDocument.defaultView.getComputedStyle(el).visibility === 'visible';
}

test('左右侧栏独立开关，保存后即时生效，保留顶部导航和正文操作栏', async (t) => {
    const context = setup(t, '/');
    const { document, window, list, prefs } = context;
    document.body.insertAdjacentHTML(
        'afterbegin',
        '<header class="Sticky">顶部导航</header>' +
            '<div id="left"><a href="/column-square">专栏</a><a href="/ring-feeds">圈子</a></div>' +
            '<div id="right"><div aria-label="侧栏锚点"></div><div>推荐关注</div></div>',
    );
    list.insertAdjacentHTML('beforeend', '<div class="ContentItem-actions Sticky">赞同</div>');
    const layout = document.createElement('div');
    document.body.append(layout);
    const gap = document.createElement('div');
    layout.append(
        document.querySelector('#left'),
        gap,
        document.querySelector('main'),
        document.querySelector('#right'),
    );
    const visible = (selector) => isVisible(document.querySelector(selector));
    const check = (left, right) => {
        assert.equal(visible('#left'), !left);
        assert.equal(visible('#right'), !right);
        assert.ok(isVisible(gap));
        for (const el of [layout, gap, document.querySelector('#left'), document.querySelector('#right')]) {
            assert.equal(window.getComputedStyle(el).display, 'block');
        }
        assert.ok(visible('main'));
        assert.ok(visible('header'));
        assert.ok(visible('.ContentItem-actions.Sticky'));
    };
    check(false, false);
    for (const [left, right] of [
        [true, false],
        [false, true],
        [true, true],
        [false, false],
    ]) {
        const form = openSettings(context);
        form.elements.hideLeftSidebar.checked = left;
        form.elements.hideRightSidebar.checked = right;
        form.requestSubmit();
        await flush();
        check(left, right);
        assert.equal(prefs.get('zhiyue.settings.v1').hideLeftSidebar, left);
        assert.equal(prefs.get('zhiyue.settings.v1').hideRightSidebar, right);
    }
});

test('隐藏侧栏不修改主栏布局和正文宽度', (t) => {
    const { window, document, list } = setup(t, '/', { hideLeftSidebar: true, hideRightSidebar: true });
    const style = document.createElement('style');
    style.textContent =
        'main { flex-grow: 0; } .Topstory-mainColumn { max-width: 704px; box-sizing: content-box; padding: 0 60px; }';
    document.head.prepend(style);
    list.classList.add('Topstory-mainColumn');
    const layout = document.createElement('div');
    document.body.append(layout);
    layout.append(document.querySelector('main'));
    layout.insertAdjacentHTML('beforeend', '<aside class="GlobalSideBar"></aside>');
    const column = window.getComputedStyle(list);
    assert.equal(window.getComputedStyle(layout.querySelector('main')).flexGrow, '0');
    assert.equal(column.maxWidth, '704px');
    assert.equal(column.boxSizing, 'content-box');
    assert.equal(column.paddingLeft, '60px');
});

test('已保存的隐藏选项适用于后加载的固定侧栏', (t) => {
    const { document, window } = setup(t, '/question/123', { hideLeftSidebar: true, hideRightSidebar: true });
    document.body.insertAdjacentHTML(
        'beforeend',
        '<nav class="Sticky"><a href="/column-square">专栏</a><a href="/ring-feeds">圈子</a></nav>' +
            '<div class="Question-sideColumn"></div><aside class="Sticky"><div aria-label="创作中心卡片"></div></aside>',
    );
    for (const el of document.querySelectorAll('nav, .Question-sideColumn, aside')) {
        assert.equal(isVisible(el), false);
    }
});

test('右栏与锚点并列时隐藏整栏，保留正文和右下角工具，关闭选项后恢复', async (t) => {
    const context = setup(t, '/', { hideRightSidebar: true });
    const { document, window } = context;
    const layout = document.createElement('div');
    document.body.append(layout);
    layout.append(document.querySelector('main'));
    layout.insertAdjacentHTML(
        'beforeend',
        '<div aria-label="侧栏锚点"></div>' +
            '<div id="sidebar"><div style="position: sticky; visibility: visible">' +
            '<div aria-label="创作中心卡片">创作中心</div><section>推荐关注</section></div></div>',
    );
    layout.append(document.querySelector('.CornerButtonsGroup'));
    const visible = (selector) => isVisible(layout.querySelector(selector));
    assert.equal(visible('[aria-label="侧栏锚点"]'), false);
    assert.equal(visible('#sidebar'), false);
    assert.equal(visible('section'), false);
    assert.ok(visible('main'));
    assert.ok(visible('.CornerButtonsGroup'));
    const form = openSettings(context);
    form.elements.hideRightSidebar.checked = false;
    form.requestSubmit();
    await flush();
    assert.ok(visible('#sidebar'));
    assert.ok(visible('section'));
});

test('右侧各栏目分开加载且没有创作中心时，整列隐藏并可恢复', async (t) => {
    const context = setup(t, '/', { hideRightSidebar: true });
    const { document, window } = context;
    const layout = document.createElement('div');
    document.body.append(layout);
    layout.append(document.querySelector('main'));
    layout.insertAdjacentHTML(
        'beforeend',
        '<div aria-label="侧栏锚点"></div>' +
            '<div class="column">推广</div><section class="column">大家都在搜</section>' +
            '<aside class="column"><div class="column" style="position: sticky">推荐关注</div></aside>',
    );
    layout.append(document.querySelector('.CornerButtonsGroup'));
    await flush();
    layout.querySelector('aside').insertAdjacentHTML('afterend', '<footer class="column">网站信息</footer>');
    const check = (expected) => {
        for (const el of layout.querySelectorAll('.column')) {
            assert.equal(isVisible(el), expected, el.textContent);
        }
        for (const el of layout.querySelectorAll('main, .CornerButtonsGroup')) {
            assert.ok(isVisible(el));
        }
    };
    check(false);
    const form = openSettings(context);
    form.elements.hideRightSidebar.checked = false;
    form.requestSubmit();
    await flush();
    check(true);
});

test('锚点位于右栏内层时，隐藏同一列的其他栏目', (t) => {
    const { document, window } = setup(t, '/', { hideRightSidebar: true });
    document
        .querySelector('main')
        .insertAdjacentHTML(
            'afterend',
            '<div id="right"><div><div aria-label="侧栏锚点"></div></div><section>活动</section><footer>网站信息</footer></div>',
        );
    assert.equal(isVisible(document.querySelector('#right')), false);
    assert.ok(isVisible(document.querySelector('main')));
});

test('分享想法卡片默认显示，开启后整卡隐藏，恢复时保留草稿', async (t) => {
    const context = setup(t, '/');
    const { list, window, prefs } = context;
    list.insertAdjacentHTML(
        'afterbegin',
        '<div class="Card" id="composer">' +
            '<div id="editor"><textarea placeholder="分享此刻的想法..."></textarea></div>' +
            '<div id="publish"><button aria-label="发布设置"></button><button>发想法</button></div>' +
            '<div id="shortcuts">提问题 写回答 写文章 发视频</div></div>',
    );
    const draft = list.querySelector('textarea');
    draft.value = '未发布的草稿';
    for (const enabled of [true, false]) {
        const form = openSettings(context);
        assert.equal(form.elements.hidePinComposer.checked, !enabled);
        form.elements.hidePinComposer.checked = enabled;
        form.requestSubmit();
        await flush();
        assert.equal(prefs.get('zhiyue.settings.v1').hidePinComposer, enabled);
        const composer = list.querySelector('#composer');
        assert.equal(window.getComputedStyle(composer).display, enabled ? 'none' : 'block');
        assert.equal(composer.querySelector('[data-zy-composer]'), null);
        assert.equal(list.querySelector('textarea').value, '未发布的草稿');
    }
});

test('输入区单独嵌套时隐藏包含头像和快捷入口的外层卡片，保留相邻动态', async (t) => {
    const { list, window, initial } = setup(t, '/', { hidePinComposer: true });
    list.insertAdjacentHTML(
        'afterbegin',
        '<div id="composer"><a href="/people/me">头像</a>' +
            '<div><div>分享此刻的想法...</div><button>发想法</button></div>' +
            '<hr><div><span>提问题</span><span>写回答</span><span>写文章</span><span>发视频</span></div></div>',
    );
    await flush();
    const composer = list.querySelector('#composer');
    assert.equal(window.getComputedStyle(composer).display, 'none');
    assert.equal(composer.querySelector('[data-zy-composer]'), null);
    assert.equal(initial.closest('[data-zy-composer]'), null);
});

test('后加载的想法发布区可隐藏，不影响动态、弹窗和其他页面', async (t) => {
    const { list, window, document, card } = setup(t, '/follow', { hidePinComposer: true });
    list.insertAdjacentHTML(
        'afterbegin',
        '<section><div>分享此刻的想法...</div><div><button>发想法</button></div></section>' +
            '<div role="dialog"><div><textarea></textarea><button>发想法</button></div></div>',
    );
    const pin = card('<div class="ContentItem PinItem">想法正文</div>');
    list.append(pin);
    await flush();
    assert.equal(window.getComputedStyle(list.querySelector('section')).display, 'none');
    assert.equal(list.querySelectorAll('[data-zy-composer]').length, 1);
    assert.equal(filtered(pin), false);
    window.history.pushState({}, '', '/question/123');
    document.title = '问题';
    await flush();
    assert.equal(list.querySelector('[data-zy-composer]'), null);
});

test('隐藏搜索入口可独立切换，保留提问、通知和正文中的搜索控件', (t) => {
    const context = setup(t, '/', { search: false });
    const { document, window, prefs } = context;
    document.body.insertAdjacentHTML(
        'afterbegin',
        `
        <header>
            <div class="SearchBar" role="search">
                <form class="SearchBar-tool"><div class="SearchBar-input">
                    <input placeholder="搜索默认词"><button class="SearchBar-searchButton">搜索</button>
                </div></form>
                <div class="SearchBar-askContainer"><button>提问</button></div>
            </div>
            <button aria-label="搜索"></button><button aria-label="通知"></button>
        </header>
        <div role="dialog"><button aria-label="搜索"></button></div>`,
    );
    const visible = (selector) => window.getComputedStyle(document.querySelector(selector)).display !== 'none';
    assert.ok(visible('.SearchBar-tool'));
    for (const enabled of [true, false]) {
        const form = openSettings(context);
        assert.equal(form.elements.hideSearchEntry.checked, !enabled);
        form.elements.hideSearchEntry.checked = enabled;
        form.requestSubmit();
        assert.equal(prefs.get('zhiyue.settings.v1').hideSearchEntry, enabled);
        assert.equal(visible('.SearchBar-tool'), !enabled);
        assert.equal(visible('header [aria-label="搜索"]'), !enabled);
        assert.ok(visible('.SearchBar'));
        assert.ok(visible('.SearchBar-askContainer'));
        assert.ok(visible('[aria-label="通知"]'));
        assert.ok(visible('[role="dialog"] [aria-label="搜索"]'));
        assert.equal(document.querySelector('.SearchBar-input input').placeholder, '搜索默认词');
    }
});

test('知阅设置：遮罩关闭不收起回答、不保存草稿，从表单拖到遮罩不关闭', (t) => {
    const context = sideLayout(t);
    const { document, window, clicks, menus, prefs } = context;
    const form = openSettings(context);
    const dialog = form.closest('dialog');
    menus.get('知阅设置')();
    assert.equal(document.querySelectorAll('[data-zy="settings"]').length, 1);
    form.elements.keywords.value = '未保存';
    const send = (target, type) =>
        target.dispatchEvent(
            new window.MouseEvent(type, {
                bubbles: true,
                composed: true,
                clientX: 100,
                clientY: 200,
            }),
        );
    send(form.elements.keywords, 'pointerdown');
    send(dialog, 'click');
    assert.ok(dialog.isConnected);
    send(dialog, 'pointerdown');
    send(dialog, 'click');
    assert.ok(!dialog.isConnected);
    assert.deepEqual(clicks, []);
    assert.deepEqual(prefs.get('zhiyue.settings.v1').keywords, ['noise']);
});

test('设置退场时保留模态层，重复关闭和提交不打断动画', async (t) => {
    const context = setup(t);
    const { window, prefs } = context;
    const form = openSettings(context);
    const dialog = form.closest('dialog');
    let finish;
    const finished = new Promise((resolve) => {
        finish = resolve;
    });
    dialog.getAnimations = () => [{ finished }];
    const cancel = new window.Event('cancel', { cancelable: true });
    dialog.dispatchEvent(cancel);
    assert.ok(cancel.defaultPrevented);
    assert.ok(dialog.classList.contains('closing'));
    form.elements.keywords.value = '未保存';
    form.requestSubmit();
    dialog.querySelector('.close').click();
    assert.deepEqual(prefs.get('zhiyue.settings.v1').keywords, ['noise']);
    assert.ok(dialog.isConnected);
    finish();
    await flush();
    assert.ok(!dialog.isConnected);
});

test('知阅设置：切换分类保留草稿，关闭按钮取消修改，保存时提交所有分类', (t) => {
    const context = setup(t);
    const { window, prefs } = context;
    const first = openSettings(context);
    first.elements.keywords.value = '未保存';
    first.closest('dialog').querySelector('[aria-label="关闭"]').click();
    const form = openSettings(context);
    assert.equal(form.elements.keywords.value, 'noise');
    form.elements.homeVotes.value = '5';
    const tabs = form.querySelectorAll('[role=tab]');
    tabs[0].dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    assert.equal(form.querySelector('[aria-selected=true]').textContent, '页面净化');
    assert.equal(form.querySelectorAll('[role=tabpanel]:not([hidden])').length, 1);
    form.elements.hideLeftSidebar.click();
    tabs[0].click();
    assert.equal(form.elements.homeVotes.value, '5');
    form.requestSubmit();
    const saved = prefs.get('zhiyue.settings.v1');
    assert.equal(saved.homeVotes, '5');
    assert.equal(saved.hideLeftSidebar, true);
});

test('编辑屏蔽列表时立即刷新，关闭后保留配置', async (t) => {
    const context = setup(t);
    const { document, initial, prefs } = context;
    const form = openSettings(context);
    form.elements.keywords.value = 'normal\nnormal\n';
    form.elements.jump.checked = false;
    form.requestSubmit();
    await flush();
    assert.ok(filtered(initial));
    assert.equal(prefs.get('zhiyue.settings.v1').keywords.length, 1);
    assert.equal(prefs.get('zhiyue.settings.v1').jump, false);
    assert.equal(document.querySelector('[data-zy="settings"]'), null);
});

// 统计每张卡片查找动态的次数，避免用执行时间作为 CI 断言。
function countScans(card) {
    let scans = 0;
    const query = card.querySelectorAll;
    card.querySelectorAll = function (selector) {
        if (selector === '.Feed') scans++;
        return query.call(this, selector);
    };
    return () => scans;
}

test('同一帧分批插入正文只检查一次卡片，新增外链和图片仍处理', async (t) => {
    const { window, initial } = setup(t, '/', { toolbar: false });
    const render = controlFrames(window);
    const scans = countScans(initial);
    const item = initial.querySelector('.AnswerItem');
    item.insertAdjacentHTML('beforeend', '<div class="RichContent"><div class="RichText"></div></div>');
    const text = item.querySelector('.RichText');
    await flush();
    text.insertAdjacentHTML('beforeend', '<a href="https://link.zhihu.com/?target=https%3A%2F%2Fexample.org">链接</a>');
    await flush();
    text.insertAdjacentHTML('beforeend', '<img data-original="https://pic1.zhimg.com/example.jpg">');
    await flush();
    assert.equal(scans(), 0);
    assert.equal(render(), 1);
    assert.equal(scans(), 1);
    assert.equal(text.querySelector('a').href, 'https://example.org/');
    assert.equal(text.querySelector('img').src, 'https://pic1.zhimg.com/example.jpg');
    await flush();
    assert.equal(render(), 0);
    assert.equal(scans(), 1);
});

test('知乎单独移除工具栏包装时，下一帧恢复原按钮', async (t) => {
    const { window, document } = setup(t, '/');
    const group = document.querySelector('.CornerButtonsGroup');
    group.className = 'CornerButtons';
    await flush();
    const render = controlFrames(window);
    const wrapper = group.querySelector('[data-zy="collapse-wrapper"]');
    wrapper.remove();
    await flush();
    render();
    assert.equal(group.firstElementChild, wrapper);
});

test('保存设置立即按新规则刷新，取消旧帧的重复处理', async (t) => {
    const context = setup(t, '/', { toolbar: false });
    const { window, initial } = context;
    const render = controlFrames(window);
    const scans = countScans(initial);
    initial.querySelector('h2 a').textContent = 'noise';
    await flush();
    const form = openSettings(context);
    form.elements.keywords.value = '';
    form.requestSubmit();
    assert.equal(scans(), 1);
    assert.equal(render(), 0);
    assert.equal(filtered(initial), false);
});

test('按钮文案更新不重扫卡片，互动元数据变化仍触发筛选', async (t) => {
    const { initial, document } = setup(t, '/', { homeVotes: '5' });
    const scans = countScans(initial);
    const button = initial.querySelector('button');
    button.textContent = '赞同 12';
    await flush();
    assert.equal(scans(), 0);
    assert.equal(document.querySelector('[data-zy="collapse"]'), null);
    button.firstChild.data = '收起';
    await flush();
    assert.ok(document.querySelector('[data-zy="collapse"]'));
    assert.equal(scans(), 0);
    initial.querySelector('[itemprop="upvoteCount"]').content = '3';
    await flush();
    assert.ok(filtered(initial));
    assert.equal(scans(), 1);
});

test('新增卡片只处理一次，脚本标记和按钮样式不会触发二次扫描', async (t) => {
    const { list, card, initial, window } = setup(t);
    const item = card(feed('新增'));
    const time = window.document.createElement('meta');
    time.setAttribute('itemprop', 'dateCreated');
    time.content = '2026-12-01T00:00:00Z';
    item.querySelector('.AnswerItem').append(time);
    const current = countScans(item);
    const other = countScans(initial);
    list.append(item);
    await flush();
    assert.ok(item.querySelector('[data-zy="jump"]'));
    assert.ok(item.querySelector('time'));
    assert.equal(current(), 1);
    item.querySelector('button').classList.add('is-hovered');
    window.dispatchEvent(new window.PopStateEvent('popstate'));
    await flush();
    assert.equal(current(), 1);
    assert.equal(other(), 0);
    item.querySelector('.AnswerItem').classList.add('ZVideoItem');
    await flush();
    assert.equal(current(), 2);
    assert.ok(filtered(item));
});

test('停用所有规则后清理旧标记，恢复时重新处理已加载内容', async (t) => {
    const context = setup(t);
    const { initial, list, card, document } = context;
    const blocked = card(feed('noise'));
    list.append(blocked);
    await flush();
    assert.ok(filtered(blocked));
    const form = openSettings(context);
    for (const field of form.querySelectorAll('input,textarea')) {
        if (field.type === 'checkbox') field.checked = false;
        else field.value = '';
    }
    form.requestSubmit();
    await flush();
    assert.equal(filtered(blocked), false);
    assert.equal(document.querySelector('[data-zy="jump"],[data-zy-type],[data-zy="collapse"]'), null);
    const item = card(feed('追加'));
    const scans = countScans(item);
    list.append(item);
    await flush();
    assert.equal(scans(), 0);
    const restore = openSettings(context);
    restore.elements.jump.checked = true;
    restore.requestSubmit();
    await flush();
    assert.ok(initial.querySelector('[data-zy="jump"]'));
    assert.ok(item.querySelector('[data-zy="jump"]'));
    assert.equal(scans(), 1);
});

test('只保留关注页规则时，切换到推荐后不残留隐藏状态', async (t) => {
    const { list, card, window, document } = setup(t, '/follow', {
        jump: false,
        time: false,
        badge: false,
        video: false,
        keywords: [],
        authors: [],
    });
    const item = card(feed('关注动态', '赞同了回答'));
    list.append(item);
    await flush();
    assert.ok(filtered(item));
    window.history.pushState({}, '', '/');
    document.title = '推荐';
    await flush();
    assert.equal(filtered(item), false);
});

test('只解包 HTTP(S) 外链并保留查询参数，原图限定为知乎图片域', async (t) => {
    const { list } = setup(t);
    list.insertAdjacentHTML(
        'beforeend',
        '<div class="RichText">' +
            '<a href="https://link.zhihu.com/?target=https%3A%2F%2Fexample.org%2Fa%3Fb%3D1%26c%3D2">链接</a>' +
            '<a href="https://link.zhihu.com/?target=javascript%3Avoid(0)">无效目标</a>' +
            '<img data-original="https://pic.zhimg.com/a.jpg"><img data-original="https://example.org/b.jpg"></div>',
    );
    await flush();
    const [valid, invalid] = list.querySelectorAll('.RichText a');
    assert.equal(valid.href, 'https://example.org/a?b=1&c=2');
    assert.equal(invalid.hostname, 'link.zhihu.com');
    const [image, other] = list.querySelectorAll('img');
    assert.equal(image.src, 'https://pic.zhimg.com/a.jpg');
    assert.equal(other.src, '');
});

test('评论区按作者和正文过滤，关键词清除后恢复', async (t) => {
    const { list } = setup(t);
    list.insertAdjacentHTML(
        'beforeend',
        '<div class="CommentItemV2"><div class="CommentContent">Noise</div></div>' +
            '<div class="CommentItemV2"><a class="UserLink-link">Blocked</a><div class="CommentContent">ok</div></div>',
    );
    await flush();
    const [keyword, author] = list.querySelectorAll('.CommentItemV2');
    assert.ok(filtered(keyword));
    assert.ok(filtered(author));
    keyword.firstChild.textContent = 'ok';
    await flush();
    assert.equal(filtered(keyword), false);
});

test('默认收起只执行一次，不干扰用户展开或单回答页', async (t) => {
    for (const route of ['/question/123', '/question/123/answer/456']) {
        const { list, card } = setup(t, route);
        const answer = card(feed('普通内容'));
        let clicks = 0;
        answer.querySelector('button').onclick = () => clicks++;
        list.append(answer);
        await flush();
        answer.classList.add('loaded');
        await flush();
        assert.equal(clicks, route.endsWith('123') ? 1 : 0);
    }
});

test('热榜仅省略问题标签，切换页面时同步更新复用的标题', async (t) => {
    const { window, document, list, initial } = setup(t, '/', { hot: false, article: false });
    const title = initial.querySelector('h2');
    assert.equal(title.dataset.zyType, '问题');
    window.history.pushState({}, '', '/hot');
    document.title = '热榜';
    list.insertAdjacentHTML(
        'beforeend',
        '<div class="HotItem"><a href="/question/123"><h2 class="HotItem-title">热门问题</h2></a></div>' +
            '<div class="HotItem"><a href="/p/456"><h2 class="HotItem-title">热门文章</h2></a></div>',
    );
    await flush();
    const [question, article] = list.querySelectorAll('.HotItem-title');
    assert.equal(question.dataset.zyType, undefined);
    assert.equal(article.dataset.zyType, '文章');
    assert.equal(title.dataset.zyType, undefined);
    window.history.pushState({}, '', '/');
    document.title = '推荐';
    await flush();
    assert.equal(title.dataset.zyType, '问题');
});

test('热榜过滤非问题并重排序号', async (t) => {
    const { list } = setup(t, '/hot');
    list.insertAdjacentHTML(
        'beforeend',
        '<div class="HotList-list">' +
            '<div class="HotItem"><div class="HotItem-content"><a href="/zvideo/42">视频</a></div></div>' +
            '<div class="HotItem"><span class="HotItem-rank">2</span><div class="HotItem-content"><a href="/question/123">标题</a></div></div></div>',
    );
    await flush();
    assert.ok(filtered(list.querySelector('.HotItem')));
    assert.equal(list.querySelector('.HotItem-rank').textContent, '1');
});

test('关闭隐藏搜索默认词后无需刷新，知乎更新的占位词不被改写', async (t) => {
    const context = setup(t, '/', { search: true });
    const { document } = context;
    document.body.insertAdjacentHTML(
        'afterbegin',
        '<div class="SearchBar-input"><input placeholder="原始搜索词"></div>',
    );
    const input = document.querySelector('.SearchBar-input input');
    await flush();
    assert.equal(input.placeholder, '原始搜索词');
    input.placeholder = '新搜索词';
    await flush();
    const form = openSettings(context);
    form.elements.search.checked = false;
    form.requestSubmit();
    assert.ok(!document.documentElement.hasAttribute('data-zy-search'));
    assert.equal(input.placeholder, '新搜索词');
});

test('回答邀请替换正文不重复插入按钮，停用恢复原布局，再开启仍可操作', async (t) => {
    const context = setup(t, '/question/123');
    const { window, list } = context;
    list.insertAdjacentHTML(
        'beforeend',
        '<div class="QuestionInvitation"><div class="QuestionInvitation-title">邀请</div><div class="QuestionInvitation-content">内容</div></div>',
    );
    await flush();
    const panel = list.querySelector('.QuestionInvitation');
    const button = () => panel.querySelector('[data-zy="toggle"]');
    const body = () => panel.querySelector('.QuestionInvitation-content');
    const visible = () => !body().hidden && window.getComputedStyle(body()).display !== 'none';
    assert.equal(visible(), false);
    body().replaceWith(body().cloneNode(true));
    await flush();
    assert.equal(panel.querySelectorAll('[data-zy="toggle"]').length, 1);
    button().click();
    assert.equal(visible(), true);
    button().click();
    for (const enabled of [false, true]) {
        const form = openSettings(context);
        form.elements.invitations.checked = enabled;
        form.requestSubmit();
        assert.equal(Boolean(button()), enabled);
        assert.equal(visible(), !enabled);
    }
});

test('父评论不使用子回复的作者，复用为加载占位时清理旧的过滤标记', async (t) => {
    const { list } = setup(t);
    list.insertAdjacentHTML(
        'beforeend',
        '<div class="CommentItemV2"><div class="CommentContent">正常</div>' +
            '<div class="CommentItemV2"><a class="UserLink-link">Blocked</a><div class="CommentContent">回复</div></div></div>',
    );
    await flush();
    const [parent, child] = list.querySelectorAll('.CommentItemV2');
    assert.equal(filtered(parent), false);
    assert.ok(filtered(child));
    child.replaceChildren();
    await flush();
    assert.equal(filtered(child), false);
});

test('昵称暂时缺失时不保留上一个用户的屏蔽按钮', async (t) => {
    const { list } = setup(t);
    list.insertAdjacentHTML('beforeend', '<div class="UserHoverCard"><a class="UserLink-link">用户甲</a></div>');
    const profile = list.querySelector('.UserHoverCard');
    await flush();
    assert.ok(profile.querySelector('[data-zy="mute"]'));
    profile.querySelector('a').remove();
    await flush();
    assert.equal(profile.querySelector('[data-zy="mute"]'), null);
});

test('恢复空白和无效设置时，不会因空关键词屏蔽全部内容或阻止表单提交', (t) => {
    const context = setup(t, '/', { keywords: ['  ', ''], authors: [''], homeVotes: '-1', homeComments: '1.5' });
    assert.equal(filtered(context.initial), false);
    const form = openSettings(context);
    assert.equal(form.elements.homeVotes.value, '');
    assert.equal(form.elements.homeComments.value, '');
    assert.ok(form.checkValidity());
});

test('问题头部重复局部更新不反复解析初始数据，替换数据后重新读取', async (t) => {
    const { document, window, list } = setup(t, '/question/123', { expand: true });
    const json = document.createElement('script');
    json.id = 'js-initialData';
    json.type = 'application/json';
    const data = (name) =>
        JSON.stringify({
            initialState: {
                entities: {
                    questions: {
                        123: { author: { name, urlToken: 'test' } },
                    },
                },
            },
        });
    json.textContent = data('甲');
    document.head.append(json);
    const parse = window.JSON.parse;
    let parses = 0;
    window.JSON.parse = (value) => {
        if (value === json.textContent) parses++;
        return parse(value);
    };
    list.insertAdjacentHTML(
        'beforeend',
        '<div class="QuestionHeader"><button class="QuestionRichText-more">展开</button></div>',
    );
    const header = list.querySelector('.QuestionHeader');
    let clicks = 0;
    header.querySelector('button').onclick = () => clicks++;
    await flush();
    header.append('更新');
    await flush();
    assert.equal(clicks, 1);
    assert.equal(parses, 1);
    assert.match(header.textContent, /提问者：甲/);
    json.textContent = data('乙');
    header.append('再次更新');
    await flush();
    assert.match(header.textContent, /提问者：乙/);
});

test('热榜关闭最后的过滤规则后恢复所有条目及原顺序', async (t) => {
    const context = setup(t, '/hot', {
        badge: false,
        jump: false,
        time: false,
        video: false,
        authors: [],
        keywords: [],
    });
    const { list } = context;
    list.insertAdjacentHTML(
        'beforeend',
        '<div class="HotList-list">' +
            '<div class="HotItem"><span class="HotItem-rank">1</span><a href="/p/12"><h2 class="HotItem-title">文章</h2></a></div>' +
            '<div class="HotItem"><span class="HotItem-rank">2</span><a href="/question/12"><h2 class="HotItem-title">问题</h2></a></div></div>',
    );
    await flush();
    const [article, question] = list.querySelectorAll('.HotItem');
    assert.ok(filtered(article));
    assert.equal(question.firstChild.textContent, '1');
    const form = openSettings(context);
    form.elements.hot.checked = false;
    form.requestSubmit();
    await flush();
    assert.ok(!filtered(article));
    assert.equal(question.firstChild.textContent, '2');
});

test('搜索页过滤话题、推广、盐选和视频，复用为普通内容后恢复', async (t) => {
    const { list } = setup(t, '/search?q=test', { topic: true, related: true, paid: true });
    const entries = [
        '<h2 class="ContentItem-title"><a href="/topic/42">话题</a></h2>',
        '<div class="RelevantQuery"></div>',
        '<h2 class="ContentItem-title"><a href="/market/42">推广</a></h2>',
        '<div data-paid="true"></div>',
        '<div class="VideoAnswerPlayer"></div>',
    ];
    list.insertAdjacentHTML(
        'beforeend',
        entries.map((text) => '<div class="SearchResult-Card">' + text + '</div>').join(''),
    );
    await flush();
    const rows = [...list.querySelectorAll('.SearchResult-Card')];
    assert.ok(rows.every(filtered));
    for (const row of rows) row.innerHTML = '<h2 class="ContentItem-title"><a href="/question/42">问题</a></h2>';
    await flush();
    assert.ok(rows.every((row) => !filtered(row)));
});

test('启用未读数和登录提示净化时不影响普通标题、普通弹窗或编辑器中的链接', async (t) => {
    const { document, list } = setup(t, '/', { unread: true });
    document.title = '（3 条消息） 首页';
    list.insertAdjacentHTML(
        'beforeend',
        '<div class="Modal-wrapper"><div class="signFlowModal"></div><button class="Modal-closeButton"></button></div>' +
            '<div class="Modal-wrapper"><button class="Modal-closeButton"></button></div>' +
            '<div class="RichText"><a class="RichText-Link" href="/topic/123">正文关键词</a>' +
            '<div contenteditable="true"><a class="RichText-Link" href="/topic/123">编辑中</a></div></div>',
    );
    const clicked = [];
    list.querySelectorAll('.Modal-closeButton').forEach((button, index) => {
        button.onclick = () => clicked.push(index);
    });
    await flush();
    assert.deepEqual(clicked, [0]);
    assert.equal(document.title, '首页');
    assert.equal(list.querySelectorAll('.RichText a').length, 1);
    assert.ok(list.querySelector('[contenteditable] a'));
    assert.ok(list.querySelector('.RichText').textContent.includes('正文关键词'));
    document.title = '(2026) 文章';
    await flush();
    assert.equal(document.title, '(2026) 文章');
});

test('全部开关和互动阈值保存后可重新读取，恢复默认后取消不会覆盖', (t) => {
    const context = setup(t);
    const form = openSettings(context);
    const expected = {};
    for (const field of form.querySelectorAll('input')) {
        if (field.type === 'checkbox') expected[field.name] = field.checked = !field.checked;
        else expected[field.name] = field.value = '42';
    }
    form.requestSubmit();
    const second = openSettings(context);
    second.querySelector('footer button').click();
    second.closest('dialog').querySelector('.close').click();
    const saved = context.prefs.get('zhiyue.settings.v1');
    const reloaded = openSettings(setup(t, '/', saved));
    for (const [key, value] of Object.entries(expected)) {
        const field = reloaded.elements[key];
        assert.equal(field.type === 'checkbox' ? field.checked : field.value, value, key);
    }
});

test('设置类型不匹配时按字段回退，保留有效规则', async (t) => {
    const { initial, list, card } = setup(t, '/follow', {
        keywords: [null, '保留词', 123],
        authors: {},
        jump: 'false',
        followVotes: 42,
    });
    const blocked = card(feed('保留词'));
    list.append(blocked);
    await flush();
    assert.equal(filtered(initial), false);
    assert.ok(initial.querySelector('[data-zy="jump"]'));
    assert.ok(filtered(blocked));
});

test('错误元数据不会阻断同批卡片，也不把缺失计数当成零', async (t) => {
    const { list, card } = setup(t);
    const broken = card(feed('正常标题'));
    const item = broken.querySelector('.ContentItem');
    item.dataset.zop = '{invalid';
    item.dataset.zaExtraModule = JSON.stringify({ card: { content: { upvote_num: [] } } });
    item.querySelector('meta[itemprop=upvoteCount]').remove();
    const blocked = card(feed('noise'));
    list.append(broken, blocked);
    await flush();
    assert.equal(filtered(broken), false);
    assert.ok(broken.querySelector('[data-zy="jump"]'));
    assert.ok(filtered(blocked));
});
