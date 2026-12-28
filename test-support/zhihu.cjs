const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const script = fs.readFileSync(path.join(__dirname, '..', 'dist', 'zhiyue.user.js'), 'utf8');
const flush = () => new Promise((resolve) => setImmediate(resolve));
const filtered = (node) => node.hasAttribute('data-zy-hidden');

function feed(title, action = '回答了问题', votes = 8) {
    return `<div class="Feed">
        <div class="FeedSource"><a>示例用户</a>${action}</div>
        <div class="ContentItem AnswerItem">
            <h2 class="ContentItem-title"><a href="/question/123/answer/456">${title}</a></h2>
            <meta itemprop="url" content="https://www.zhihu.com/question/123/answer/456">
            <meta itemprop="upvoteCount" content="${votes}">
            <div class="ContentItem-actions"><button>收起</button></div>
        </div>
    </div>`;
}

function loadScript(t, route = '/', saved, { navigation = false } = {}) {
    const follow = route === '/follow';
    const { window } = new JSDOM(
        `<!doctype html><title>测试</title>
        <div class="AppHeader-profile"><div class="AppHeader-menu"></div></div>
        <main data-parallel-route-pane="stashed" aria-hidden="false">
            <div class="${follow ? 'Topstory-follow' : 'Topstory-recommend'}"></div>
        </main>
        <div class="CornerButtonsGroup"><button>回到顶部</button></div>`,
        { url: new URL(route, 'https://www.zhihu.com').href, runScripts: 'outside-only' },
    );
    const errors = [];
    window.addEventListener('error', (e) => errors.push(e.message));
    t.after(() => {
        window.dispatchEvent(new window.PageTransitionEvent('pagehide'));
        window.close();
        assert.deepEqual(errors, []);
    });
    const document = window.document;
    const list = document.querySelector('main > div');
    const prefs = new Map();
    if (saved !== undefined) prefs.set('zhiyue.settings.v1', saved);
    if (navigation) Object.defineProperty(window, 'navigation', { value: new window.EventTarget() });
    const menus = new Map();
    Object.assign(window, {
        GM_getValue: (key, fallback) => (prefs.has(key) ? prefs.get(key) : fallback),
        GM_setValue: (key, value) => prefs.set(key, value),
        GM_registerMenuCommand: (name, handler) => menus.set(name, handler),
    });
    function card(html) {
        const node = document.createElement('div');
        node.className = 'TopstoryItem extra Card TopstoryItem-is' + (follow ? 'Follow' : 'Recommend');
        node.innerHTML = html;
        return node;
    }
    const initial = card(feed('normal'));
    list.append(initial);
    window.eval(script);
    return { window, document, list, initial, card, prefs, menus };
}

function openSettings({ window, document, menus }) {
    window.HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
    };
    window.HTMLDialogElement.prototype.close = function () {
        this.dispatchEvent(new window.Event('close'));
    };
    menus.get('知阅设置')();
    return document.querySelector('[data-zy="settings"]').shadowRoot.querySelector('form');
}

function controlFrames(window) {
    const frames = new Map();
    let id = 0;
    window.requestAnimationFrame = (callback) => {
        frames.set(++id, callback);
        return id;
    };
    window.cancelAnimationFrame = (key) => frames.delete(key);
    return () => {
        const callbacks = [...frames.values()];
        frames.clear();
        for (const callback of callbacks) callback();
        return callbacks.length;
    };
}

module.exports = { loadScript, feed, flush, filtered, openSettings, controlFrames };
