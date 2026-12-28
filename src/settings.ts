import { createElement, X } from 'lucide';
import { make } from './dom';
import { type Settings, defaults, groups, lists, pages } from './options';
import style from './settings.css';

type Apply = (options: Settings) => void;

function open(options: Settings, apply: Apply) {
    if (document.querySelector('[data-zy="settings"]')) return;
    const host = make('div', { 'data-zy': 'settings' });
    const shadow = host.attachShadow({ mode: 'open' });
    const dialog = make('dialog', { 'aria-labelledby': 'title' });
    const close = make('button', { type: 'button', class: 'close', 'aria-label': '关闭', title: '关闭' });
    close.append(createElement(X, { 'aria-hidden': 'true' }));
    const form = make('form');
    const header = make('header');
    const tabs = make('div', { role: 'tablist', 'aria-label': '设置分类' });
    header.append(make('h1', { id: 'title', tabindex: '-1', autofocus: '' }, '知阅设置'), tabs);
    const main = make('main');
    const footer = make('footer');
    const fields = new Map<string, HTMLInputElement | HTMLTextAreaElement>();
    const restore = make('button', { type: 'button' }, '恢复默认');
    const cancel = make('button', { type: 'button' }, '取消');
    footer.append(restore, cancel, make('button', { type: 'submit' }, '保存设置'));
    form.append(header, main, footer);
    dialog.append(form, close);
    shadow.append(make('style', {}, style), dialog);
    document.body.append(host);

    const panels: { tab: HTMLButtonElement; panel: HTMLElement }[] = [];
    function addPanel(name: string) {
        const index = panels.length;
        const tab = make(
            'button',
            {
                type: 'button',
                role: 'tab',
                id: 'tab-' + index,
                'aria-controls': 'panel-' + index,
            },
            name,
        );
        const panel = make('section', { role: 'tabpanel', id: 'panel-' + index, 'aria-labelledby': tab.id });
        tab.onclick = () => select(index);
        tab.onkeydown = (event) => {
            const last = panels.length - 1;
            const next = {
                ArrowLeft: index ? index - 1 : last,
                ArrowRight: index === last ? 0 : index + 1,
                Home: 0,
                End: last,
            }[event.key];
            if (next === undefined) return;
            event.preventDefault();
            select(next);
            panels[next]?.tab.focus();
        };
        tabs.append(tab);
        main.append(panel);
        panels.push({ tab, panel });
        return panel;
    }

    function select(index: number) {
        panels.forEach(({ tab, panel }, i) => {
            tab.tabIndex = i === index ? 0 : -1;
            tab.setAttribute('aria-selected', String(i === index));
            panel.hidden = i !== index;
        });
        main.scrollTop = 0;
    }

    const rules = make('div', { class: 'lists' });
    for (const [key, label] of Object.entries(lists)) {
        const field = make('textarea', { name: key, rows: '3', placeholder: '每行一项' });
        const row = make('label', {}, label);
        row.append(field);
        rules.append(row);
        fields.set(key, field);
    }

    const counts = make('div', { class: 'counts' });
    addPanel('屏蔽规则').append(rules, make('h2', {}, '最低互动数'), counts);
    counts.append(make('span', {}, '页面'), make('span', {}, '赞同'), make('span', {}, '评论'));
    // 数字输入框可能在非当前页签，先切回再让浏览器定位无效字段。
    counts.addEventListener('invalid', () => select(0), true);
    for (const [key, page] of Object.entries(pages)) {
        counts.append(make('span', {}, page));
        for (const suffix of ['Votes', 'Comments']) {
            const name = key + suffix;
            const field = make('input', {
                name,
                type: 'number',
                min: '0',
                placeholder: '不限',
                'aria-label': page + (suffix === 'Votes' ? '最低赞同数' : '最低评论数'),
            });
            counts.append(field);
            fields.set(name, field);
        }
    }

    for (const [name, group] of Object.entries(groups)) {
        const box = addPanel(name);
        for (const [key, [label]] of Object.entries(group)) {
            const row = make('label');
            const field = make('input', { type: 'checkbox', role: 'switch', name: key });
            fields.set(key, field);
            row.append(label, field);
            box.append(row);
        }
    }

    function fill(values: Settings) {
        for (const [key, value] of Object.entries(values)) {
            const field = fields.get(key);
            if (!field) continue;
            if (typeof value === 'boolean' && field instanceof HTMLInputElement) field.checked = value;
            else field.value = Array.isArray(value) ? value.join('\n') : String(value);
        }
    }
    select(0);
    fill(options);
    // 恢复默认只修改表单，用户仍可取消；提交时才覆盖已保存的屏蔽列表。
    restore.onclick = () => fill(defaults());
    // 保留原生模态层直到退场结束；减少动态效果时没有过渡，直接关闭。
    async function dismiss() {
        if (dialog.classList.contains('closing')) return;
        dialog.classList.add('closing');
        dialog.inert = true;
        const animations = dialog.getAnimations?.() ?? [];
        if (animations.length) await Promise.allSettled(animations.map((animation) => animation.finished));
        dialog.close();
    }
    close.onclick = cancel.onclick = dismiss;
    dialog.oncancel = (event) => {
        event.preventDefault();
        void dismiss();
    };
    // 原生 dialog 将遮罩事件派发给自身；从表单内拖到遮罩上松手不应丢失修改。
    let fromBackdrop = false;
    dialog.addEventListener('pointerdown', (event) => {
        fromBackdrop = event.target === dialog && event.button === 0;
    });
    dialog.onclick = (event) => {
        if (fromBackdrop && event.target === dialog) void dismiss();
        fromBackdrop = false;
    };
    dialog.onclose = () => host.remove();
    form.onsubmit = (event) => {
        event.preventDefault();
        if (dialog.classList.contains('closing')) return;
        const next = defaults();
        for (const [key, field] of fields) {
            if (field instanceof HTMLTextAreaElement && (key === 'authors' || key === 'keywords')) {
                next[key] = [
                    ...new Set(
                        field.value
                            .split(/[\n|]/)
                            .map((s) => s.trim())
                            .filter(Boolean),
                    ),
                ];
            } else if (field instanceof HTMLInputElement) {
                Object.assign(next, { [key]: field.type === 'checkbox' ? field.checked : field.value });
            }
        }
        apply(next);
        void dismiss();
    };
    dialog.showModal();
}

export function registerSettings(current: () => Settings, apply: Apply) {
    GM_registerMenuCommand('知阅设置', () => open(current(), apply));
    GM_registerMenuCommand('屏蔽选中文字', () => {
        const word = window.getSelection()?.toString().trim();
        if (!word || word.length > 100 || /[\n|]/.test(word)) {
            window.alert('请在正文中选中 1 至 100 个字的单行关键词。');
            return;
        }
        const options = current();
        if (options.keywords.some((value) => value.toLowerCase() === word.toLowerCase())) return;
        apply({ ...options, keywords: [...options.keywords, word] });
    });
}
