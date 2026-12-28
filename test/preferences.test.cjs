const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScript, openSettings, filtered, flush, feed } = require('../test-support/zhihu.cjs');

const key = 'zhiyue.settings.v1';

test('首次安装无需预写配置，开关和空白字段符合默认值', (t) => {
    const context = loadScript(t);
    const form = openSettings(context);
    const switches = [...form.querySelectorAll('[role=switch]')];
    assert.deepEqual(
        switches
            .filter((field) => field.checked)
            .map((field) => field.name)
            .sort(),
        [
            'badge',
            'comments',
            'fold',
            'highlight',
            'hot',
            'invitations',
            'jump',
            'links',
            'originals',
            'prompts',
            'questionInfo',
            'sides',
            'time',
            'toolbar',
            'top',
            'video',
        ],
    );
    for (const field of form.querySelectorAll('textarea, input[type=number]')) {
        assert.equal(field.value, '', field.name);
    }
    assert.equal(context.prefs.size, 0);
});

test('屏蔽选中文字立即过滤已有内容，对大小写不同的重复选择不重复写入', (t) => {
    const { document, window, initial, menus, prefs } = loadScript(t);
    const add = menus.get('屏蔽选中文字');
    const source = document.createElement('span');
    document.body.append(source);
    for (const text of ['  NorM  ', 'norm']) {
        source.textContent = text;
        window.getSelection().selectAllChildren(source);
        add();
        assert.ok(filtered(initial));
        assert.deepEqual([...prefs.get(key).keywords], ['NorM']);
    }
});

test('选词屏蔽拒绝空白、换行、分隔符和超过 100 字的输入，允许恰好 100 字', (t) => {
    const { window, menus, prefs } = loadScript(t);
    const alerts = [];
    window.alert = (message) => alerts.push(message);
    function select(text) {
        window.getSelection = () => ({ toString: () => text });
        menus.get('屏蔽选中文字')();
    }
    for (const text of ['   ', '第一行\n第二行', '甲|乙', '字'.repeat(101)]) {
        select(text);
        assert.equal(prefs.has(key), false);
    }
    assert.equal(alerts.length, 4);
    select('字'.repeat(100));
    assert.deepEqual([...prefs.get(key).keywords], ['字'.repeat(100)]);
});

test('用户卡片屏蔽与撤销同步到回答和评论，不影响相似昵称', async (t) => {
    const { list, initial, card, prefs } = loadScript(t);
    initial.querySelector('.AnswerItem').dataset.zop = JSON.stringify({ authorName: '甲' });
    const other = card(feed('另一条回答'));
    other.querySelector('.AnswerItem').dataset.zop = JSON.stringify({ authorName: '甲乙' });
    list.append(other);
    list.insertAdjacentHTML(
        'beforeend',
        '<div class="UserHoverCard"><a class="UserLink-link">甲</a></div>' +
            '<div class="CommentItemV2"><a class="UserLink-link">甲</a><div class="CommentContent">评论</div></div>',
    );
    await flush();
    const comment = list.querySelector('.CommentItemV2');
    const button = list.querySelector('[data-zy="mute"]');
    for (const blocked of [true, false]) {
        button.click();
        assert.deepEqual([...prefs.get(key).authors], blocked ? ['甲'] : []);
        assert.equal(button.textContent, blocked ? '取消本地屏蔽' : '本地屏蔽');
        assert.equal(filtered(initial), blocked);
        assert.equal(filtered(comment), blocked);
        assert.equal(filtered(other), false);
    }
});

test('关闭评论关键词过滤不影响标题过滤和评论作者屏蔽', async (t) => {
    const context = loadScript(t, '/', { authors: ['甲'], keywords: ['NORMAL'] });
    const { list, initial } = context;
    list.insertAdjacentHTML(
        'beforeend',
        '<div class="CommentItemV2"><div class="CommentContent">normal</div></div>' +
            '<div class="CommentItemV2"><a class="UserLink-link">甲</a><div class="CommentContent">其他</div></div>',
    );
    await flush();
    const [byText, byAuthor] = list.querySelectorAll('.CommentItemV2');
    assert.ok(filtered(byText));
    for (const enabled of [false, true]) {
        const form = openSettings(context);
        form.elements.comments.checked = enabled;
        form.requestSubmit();
        assert.ok(filtered(initial));
        assert.ok(filtered(byAuthor));
        assert.equal(filtered(byText), enabled);
    }
});

test('恢复默认并保存后清空两个名单、各页阈值和页面隐藏状态', (t) => {
    const context = loadScript(t, '/', {
        authors: ['甲'],
        keywords: ['normal'],
        homeVotes: '18',
        followComments: '0',
        questionVotes: '10',
        hideRightSidebar: true,
    });
    const { initial, document, prefs } = context;
    assert.ok(filtered(initial));
    const form = openSettings(context);
    form.querySelector('footer button').click();
    assert.ok(filtered(initial));
    form.requestSubmit();
    const saved = prefs.get(key);
    assert.equal(saved.authors.length, 0);
    assert.equal(saved.keywords.length, 0);
    for (const page of ['home', 'follow', 'question']) {
        assert.equal(saved[page + 'Votes'], '');
        assert.equal(saved[page + 'Comments'], '');
    }
    assert.equal(filtered(initial), false);
    assert.equal(document.documentElement.hasAttribute('data-zy-hide-right'), false);
});
