import { active, adorn, make } from './dom';
import { cards, comments, needsCards, rankHotList, updateCard, updateComment } from './feed';
import { type Page, type Options, type Settings, compile, readOptions, saveOptions } from './options';
import {
    cleanTitle,
    configureToolbar,
    foldAnswer,
    improveLink,
    installReading,
    invitation,
    original,
    post,
    questionHeader,
    syncToolbar,
    toolbarTargets,
} from './reading';
import { registerSettings } from './settings';
import css from './page.css';

let settings = readOptions();
const options = compile(settings);
document.head.append(make('style', { 'data-zy': 'css' }, css));

function pageType(): Page {
    const path = location.pathname;
    if (path.startsWith('/question/')) return /^\/question\/\d+\/?$/.test(path) ? 'question' : 'detail';
    if (path === '/') return 'home';
    const section = path.split('/')[1];
    return section === 'follow' || section === 'hot' || section === 'search' ? section : 'other';
}

function apply(next: Settings) {
    saveOptions(next);
    // 关闭功能后对应的处理器不再运行，需要移除已渲染的标记，包括缓存面板中的标记。
    for (const [key, setting] of [
        ['jump', 'jump'],
        ['time', 'time'],
        ['info', 'questionInfo'],
    ] as const) {
        if (settings[setting] && !next[setting]) {
            document.querySelectorAll('[data-zy="' + key + '"]').forEach((node) => node.remove());
        }
    }
    if (settings.badge && !next.badge) {
        document.querySelectorAll('[data-zy-type]').forEach((node) => node.removeAttribute('data-zy-type'));
    }
    settings = next;
    // 阅读事件只绑定一次，原地更新配置以保留监听器持有的对象引用。
    Object.assign(options, compile(next));
    refresh();
}

function profile(host: Element) {
    const name = host.querySelector('.ProfileHeader-name,.UserLink-link,.AuthorInfo-name')?.textContent?.trim();
    if (!name) {
        adorn(host, 'mute', false, 'button');
        return;
    }
    const muted = options.blocksAuthor(name);
    const button = adorn(host, 'mute', muted ? '取消本地屏蔽' : '本地屏蔽', 'button');
    if (!button) return;
    button.type = 'button';
    button.onclick = () =>
        apply({
            ...settings,
            authors: muted ? settings.authors.filter((value) => value !== name) : [...settings.authors, name],
        });
}

type Handler = (node: Element, options: Options, page: Page) => void;

const composerButtons =
    'button:not(.TopstoryItem *, .ContentItem *, .CommentItemV2 *), [role="button"][aria-label="发想法"]';

function hidePinComposer(button: Element) {
    const label = button.getAttribute('aria-label') || button.textContent?.trim();
    if (label !== '发想法' && label !== '发布设置') return;
    if (button.closest('dialog, [role="dialog"], .Modal-wrapper, .PinItem, .RichText')) return;

    // 编辑器和快捷入口可能分属两层。向上找到整张创作卡片，但不能越过信息流边界。
    const boundary =
        'body, main, [data-parallel-route-pane], .Topstory-mainColumn, .Topstory-recommend, .Topstory-follow';
    const editor =
        '[contenteditable="true"], textarea, [placeholder^="分享此刻的想法"], [data-placeholder^="分享此刻的想法"]';
    let composer: HTMLElement | undefined;
    for (let box = button.parentElement; box && !box.matches(boundary); box = box.parentElement) {
        if (box.hasAttribute('data-zy-composer')) return;
        if (box.querySelector('.TopstoryItem, .Feed, .ContentItem, main, [data-parallel-route-pane]')) break;
        const text = box.textContent || '';
        if (!composer && !box.querySelector(editor) && !text.includes('分享此刻的想法')) continue;
        if (text.includes('提问题') && text.includes('写回答')) {
            composer = box;
            break;
        }
        if (!composer || box.matches('.Card')) composer = box;
    }
    composer?.setAttribute('data-zy-composer', '');
}

function rulesFor(page: Page) {
    const containers = new Map<string, Handler>();
    if (needsCards(options, page)) containers.set(cards, updateCard);
    if (options.authors.length || (options.comments && options.keywords.length))
        containers.set(comments, updateComment);
    if (page === 'question' && options.fold) containers.set('.AnswerItem', foldAnswer);
    if (page === 'question' || page === 'detail') {
        if (options.questionInfo || options.expand) containers.set('.QuestionHeader', questionHeader);
        if (options.invitations) containers.set('.QuestionInvitation', invitation);
    }
    if (options.time) containers.set('.Post-Header', post);
    if (options.hidePinComposer && (page === 'home' || page === 'follow')) {
        containers.set(composerButtons, hidePinComposer);
    }
    const toolbar = options.toolbar && location.hostname === 'www.zhihu.com' && (page === 'home' || page === 'follow');
    containers.set('.ProfileHeader-content,.UserHoverCard,.UserCard', profile);
    if (options.prompts)
        containers.set('.signFlowModal', (modal) => {
            modal
                .closest('.Modal-wrapper,.Modal')
                ?.querySelector<HTMLButtonElement>('button.Modal-closeButton')
                ?.click();
        });
    if (options.unread) containers.set('title', () => cleanTitle(options));
    const rank = page === 'hot' && containers.has(cards);
    const owners = [...containers.keys()];
    if (toolbar) owners.push(toolbarTargets);
    if (rank) owners.push('.HotList-list');

    const targets = [...owners];
    if (options.links) targets.push('a[href*="link.zhihu.com"]');
    if (options.highlight)
        targets.push('.RichText a[href]:is(.RichText-Link,[data-za-detail-view-element_name="Entity"])');
    if (options.originals) targets.push('.RichText img[data-original],.ArticleItem img[data-original]');

    const attributes = ['aria-hidden', 'class'];
    if (toolbar || containers.has('.AnswerItem'))
        attributes.push('hidden', 'disabled', 'aria-label', 'data-zop-retract-question');
    else if (containers.has(composerButtons)) attributes.push('aria-label');
    if (options.originals) attributes.push('data-original');
    if (options.highlight) attributes.push('data-za-detail-view-element_name');
    if (options.links || options.highlight || containers.has(cards)) attributes.push('href');
    if (containers.has(cards) || options.time || containers.has('.QuestionHeader')) attributes.push('content');
    if (options.authors.length || options.keywords.length) attributes.push('data-zop');
    if (page === 'home' || page === 'follow' || page === 'question') {
        if (options[`${page}Votes`] || options[`${page}Comments`]) attributes.push('data-za-extra-module');
    }
    if (options.paid) attributes.push('data-paid');
    return { containers, rank, toolbar, owners: owners.join(','), selector: targets.join(','), attributes };
}

const pending = new Set<Element>();
let frame: number | undefined;
let page: Page;
let rules: ReturnType<typeof rulesFor>;
let route = location.href;

function collect(root: Element) {
    if (root.matches(rules.selector)) pending.add(root);
    if (!root.firstElementChild) return;
    for (const node of root.querySelectorAll(rules.selector)) pending.add(node);
}

function flush() {
    frame = undefined;
    const lists = new Set<Element>();
    for (const el of pending) {
        if (!el.isConnected || !active(el)) continue;
        if (rules.rank) {
            const list = el.closest('.HotList-list');
            if (list) lists.add(list);
        }
        if (el instanceof HTMLAnchorElement) improveLink(el, options);
        else if (el instanceof HTMLImageElement) original(el, options);
        else {
            for (const [match, run] of rules.containers) {
                if (!el.matches(match)) continue;
                run(el, options, page);
                if (run !== updateCard || page !== 'question') break;
            }
        }
    }
    if (rules.toolbar) syncToolbar(pending);
    pending.clear();
    // 等同一批热榜条目全部完成过滤，再按可见顺序编号。
    lists.forEach(rankHotList);
}

function refresh() {
    // 切页或更改设置时立即全量检查，丢弃上一套规则排队的节点。
    if (frame !== undefined) cancelAnimationFrame(frame);
    pending.clear();
    route = location.href;
    page = pageType();
    const previous = rules;
    rules = rulesFor(page);
    if (previous?.toolbar || rules.toolbar) configureToolbar(rules.toolbar);
    if (
        previous &&
        ((previous.containers.has(cards) && !rules.containers.has(cards)) ||
            (previous.containers.has(comments) && !rules.containers.has(comments)))
    ) {
        // 最后一条过滤规则停用后，旧标记无法再由对应处理器清除。
        document.querySelectorAll('[data-zy-hidden]').forEach((node) => node.removeAttribute('data-zy-hidden'));
        if (previous.rank && !rules.rank) document.querySelectorAll('.HotList-list').forEach(rankHotList);
    }
    document.documentElement.toggleAttribute('data-zy-search', options.search);
    document.documentElement.toggleAttribute('data-zy-hide-search-entry', options.hideSearchEntry);
    document.documentElement.toggleAttribute('data-zy-hide-left', options.hideLeftSidebar);
    document.documentElement.toggleAttribute('data-zy-hide-right', options.hideRightSidebar);
    if (previous?.containers.has('.QuestionInvitation') && !rules.containers.has('.QuestionInvitation')) {
        document.querySelectorAll('[data-zy="toggle"]').forEach((button) => button.remove());
        document.querySelectorAll('[data-zy-invitation]').forEach((body) => body.removeAttribute('data-zy-invitation'));
    }
    if (previous?.containers.has(composerButtons) && !rules.containers.has(composerButtons)) {
        document.querySelectorAll('[data-zy-composer]').forEach((node) => node.removeAttribute('data-zy-composer'));
    }
    observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        characterData: true,
        attributeOldValue: true,
        attributeFilter: rules.attributes,
    });
    collect(document.documentElement);
    flush();
}

function navigate(): boolean {
    if (route === location.href) return false;
    route = location.href;
    // 同类页面继续使用原规则；缓存面板激活和新增内容由观察器处理。
    if (page === pageType() && page !== 'question' && page !== 'detail') return false;
    refresh();
    return true;
}

function ownNode(node: Node) {
    return node instanceof Element && node.hasAttribute('data-zy');
}

function queueActions(el: Element) {
    if (rules.toolbar) {
        const item = el.closest('.ContentItem,.Comments-container');
        if (item) pending.add(item);
    } else if (rules.containers.has('.AnswerItem')) {
        const answer = el.closest('.AnswerItem');
        if (answer) pending.add(answer);
    }
}

// 按钮悬停、动画状态等样式变更不影响内容。保留能改变内容类型或匹配范围的类。
const structuralClass =
    /^(?:Card|TopstoryItem|Feed|ContentItem|AnswerItem|ArticleItem|PinItem|Z[Vv]ideoItem|VideoAnswerPlayer|KfeCollection|RichText|AuthorInfo|UserLink|Comment|Search|Hot|Question|Post-|Corner|Profile|UserCard|UserHoverCard|signFlowModal|RelevantQuery|List-item|AnswerCard|CollectionDetailPageItem|is-collapsed)/;
function structureChanged(el: Element, before: string | null) {
    const previous = (before || '').split(/\s+/);
    return (
        previous.some((name) => structuralClass.test(name) && !el.classList.contains(name)) ||
        [...el.classList].some((name) => structuralClass.test(name) && !previous.includes(name))
    );
}

// 复用卡片时可能只替换文本或元数据。向上收集受影响的容器，向下只扫描新增子树。
const observer = new MutationObserver((records) => {
    if (navigate()) return;
    let toolbarChanged = false;
    for (const r of records) {
        const el = r.target instanceof Element ? r.target : r.target.parentElement;
        if (!el || el.closest('[data-zy]')) continue;
        let textOnly = r.type === 'characterData';
        if (r.type === 'childList') {
            const changes = [...r.addedNodes, ...r.removedNodes];
            if (changes.every(ownNode)) {
                // 忽略脚本自己的插入，但知乎清空工具栏时需要重新挂载收起按钮。
                if (rules.toolbar && r.removedNodes.length && el.matches(toolbarTargets)) toolbarChanged = true;
                continue;
            }
            textOnly = changes.every((node) => node.nodeType === Node.TEXT_NODE);
        }
        // 互动数过滤依赖 meta 或 data-za-extra-module，不依赖操作栏按钮文案。
        if (textOnly && el.closest('.ContentItem-actions button')) {
            queueActions(el);
            continue;
        }
        if (
            rules.toolbar &&
            (r.removedNodes.length || r.attributeName === 'aria-hidden' || r.attributeName === 'hidden')
        ) {
            toolbarChanged = true;
        }
        if (r.attributeName === 'aria-hidden' && el.hasAttribute('data-parallel-route-pane')) {
            if (active(el)) collect(el);
            continue;
        }
        if (
            r.attributeName === 'class' &&
            !structureChanged(el, r.oldValue) &&
            !(rules.toolbar && el.parentElement?.classList.contains('CornerButtons'))
        )
            continue;
        if (
            r.attributeName === 'class' &&
            el.matches('.RichContent') &&
            r.oldValue?.split(/\s+/).includes('RichContent')
        ) {
            // 仅切换展开状态时，时间由 CSS 更新，工具栏仍需检查收起按钮。
            queueActions(el);
            continue;
        }
        if (r.type === 'attributes') {
            if (el.matches(rules.selector)) pending.add(el);
            // 正文外链改写和原图地址更新不影响标题、作者或过滤结果。
            if (
                r.attributeName === 'data-original' ||
                r.attributeName === 'data-za-detail-view-element_name' ||
                (r.attributeName === 'href' && el.closest('.RichContent .RichText'))
            )
                continue;
        }
        let owner = el.closest(rules.owners);
        while (owner) {
            pending.add(owner);
            owner = owner.parentElement?.closest(rules.owners) ?? null;
        }
        for (const node of r.addedNodes) {
            if (node instanceof Element && !ownNode(node)) collect(node);
        }
    }
    // 同一帧内分批插入的正文共用 pending，渲染前每张卡片只处理一次。
    if (frame !== undefined || (!pending.size && !toolbarChanged)) return;
    if (typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(flush);
    else flush();
});

registerSettings(() => settings, apply);
installReading(options);
refresh();
window.addEventListener('popstate', navigate);
window.addEventListener('pagehide', (event) => {
    if (!event.persisted) observer.disconnect();
});
window.navigation?.addEventListener('currententrychange', navigate);
