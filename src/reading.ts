import { ChevronsDownUp, createElement } from 'lucide';
import type { Options, Page } from './options';
import { active, adorn, dateText, isRecord, lookup, make, meta, parse } from './dom';

// 记录已处理或用户手动展开的节点。后续 DOM 更新不应再次触发自动折叠或展开。
const expanded = new WeakSet<Element>();
const answerButtons =
    ".ContentItem-actions button,button[data-zop-retract-question],.Comments-container button,button.ContentItem-rightButton,.RichContent button[aria-label^='收起']";
const columns =
    '.Topstory-mainColumn,.Question-mainColumn,.SearchMain,.Profile-mainColumn,.Post-RichText,.Post-RichTextContainer,.CollectionDetailPage-mainColumn';
const protectedArea =
    'a,button,input,textarea,select,label,[contenteditable],[role=button],[role=link],[role=dialog],dialog,nav,aside,header,footer,.Modal-wrapper,.Popover-content,.Card,.ContentItem,.RichText,.Comments-container,.GlobalSideBar,[data-zy],' +
    // 新版评论遮罩与弹窗同级，按共同容器排除，避免依赖遮罩的动态类名。
    'div:has(> .CommentListModal)';
const legacyBlank =
    'html,body,main,.App-main,.Topstory,.Topstory-container,.QuestionPage,.Question-main,.Search-container,.Profile-main,.Post-content,[data-parallel-route-pane]';

// 新版栏间的留白可能是独立的占位元素，并不一定是 main 的子节点。
function sideColumn(event: MouseEvent): Element | null {
    const target = event.target;
    if (
        !(target instanceof Element) ||
        !target.matches('html,body,main,div,section,article') ||
        target.closest(protectedArea) ||
        !active(target) ||
        window.getSelection()?.toString()
    )
        return null;

    const legacy = target.matches(legacyBlank);
    if (!legacy && [...target.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()))
        return null;

    for (const selector of [columns, '.ContentItem,.Post-RichText']) {
        for (const column of document.querySelectorAll(selector)) {
            if (!active(column) || column.closest('[hidden],[data-zy-hidden]')) continue;
            const rect = column.getBoundingClientRect();
            if (!rect.width || rect.bottom <= 0 || rect.top >= innerHeight) continue;
            if (event.clientX < rect.left || event.clientX > rect.right) return column;
            // 新版关注页的两侧留白是主栏的 padding，包含在 getBoundingClientRect() 中。
            // 仅计算布局栏的内边距，不把回答卡片自身的留白当成快捷操作区域。
            if (selector !== columns) return null;
            const style = getComputedStyle(column);
            const left = rect.left + (parseFloat(style.paddingLeft) || 0);
            const right = rect.right - (parseFloat(style.paddingRight) || 0);
            return event.clientX < left || event.clientX > right ? column : null;
        }
    }
    return legacy ? target : null;
}

function backToTop(column: Element) {
    for (let el: Element | null = column; el && el !== document.body; el = el.parentElement) {
        if (el !== document.scrollingElement && el.scrollTop > 0) {
            el.scrollTop = 0;
            return;
        }
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
}
const clean = (button: Element) =>
    (button.getAttribute('aria-label') || button.textContent || '').replace(/[\s\u200b]/g, '');

function usable(button: HTMLButtonElement) {
    return !button.disabled && !button.closest('[hidden],[aria-hidden="true"]');
}

function actions(item: Element) {
    const buttons = [...item.querySelectorAll<HTMLButtonElement>(answerButtons)];
    return {
        comment: buttons.find((button) => clean(button) === '收起评论' && usable(button)),
        answer: buttons.find(
            (button) =>
                (button.hasAttribute('data-zop-retract-question') || /^收起(回答|全文)?$/.test(clean(button))) &&
                usable(button) &&
                !button.closest('.is-collapsed') &&
                !item.querySelector('.RichContent.is-collapsed'),
        ),
    };
}

function collapse(y?: number) {
    let nearest: ReturnType<typeof actions> | undefined;
    let distance = Infinity;
    for (const item of document.querySelectorAll('.ContentItem,.Comments-container')) {
        if (!active(item) || item.closest('[hidden],[data-zy-hidden]')) continue;
        if (item.matches('.Comments-container') && item.closest('.ContentItem')) continue;
        if (y === undefined) {
            const { comment, answer } = actions(item);
            comment?.click();
            answer?.click();
        } else {
            const rect = item.getBoundingClientRect();
            if (rect.bottom <= 0 || rect.top >= innerHeight || rect.bottom <= rect.top) continue;
            // 点击位置落在卡片的纵向范围内时距离为零，否则取到最近边缘的距离。
            const delta = Math.max(0, rect.top - y, y - rect.bottom);
            if (delta < distance) {
                const { comment, answer } = actions(item);
                if (!answer && !comment) continue;
                nearest = { comment, answer };
                distance = delta;
                if (!distance) break;
            }
        }
    }
    nearest?.comment?.click();
    nearest?.answer?.click();
}

export function installReading(options: Options) {
    document.addEventListener(
        'click',
        (event) => {
            const target = event.target;
            if (!(target instanceof Element)) return;
            if (target.closest('.ContentItem-more')) {
                const owner = target.closest('.AnswerItem');
                if (owner) expanded.add(owner);
            }
            if (options.sides && event.button === 0 && sideColumn(event)) collapse(event.clientY);
        },
        true,
    );
    document.addEventListener(
        'contextmenu',
        (event) => {
            if (!options.top || event.shiftKey) return;
            const column = sideColumn(event);
            if (!column) return;
            event.preventDefault();
            backToTop(column);
        },
        true,
    );
}

const toolbarHosts = ':is(.CornerButtons,.CornerButtonsGroup,.CornerAnimayedFlex):not([data-zy])';
const sections = '.ContentItem,.Comments-container';
export const toolbarTargets = toolbarHosts + ',' + sections;
const hosts = new Set<Element>();
const collapsible = new Set<Element>();
let collapseButton: HTMLButtonElement | undefined;
let collapseWrapper: HTMLDivElement | undefined;
let toolbarHost: Element | undefined;
let toolbarSize: ResizeObserver | undefined;
let cornerGap: number | undefined;
const themeObserver = new MutationObserver(schedulePosition);
let positionFrame = 0;
let scrolled = false;

function sharedCornerClass(name: string) {
    return name !== 'kanshanEntry' && !name.endsWith('--kanshanEntry') && name !== 'CornerAnimayedFlex--hidden';
}

// 只复用原生按钮的样式和提示配置，保留收起按钮自己的名称、图标和点击行为。
function syncCornerStyle(button: HTMLButtonElement, source: Element) {
    // 原生 SVG 可能单独设置 fill 或 stroke，与按钮的文字颜色不同。
    const svg = source.querySelector('svg');
    const shape = svg?.querySelector('path, use') ?? svg;
    const paint = getComputedStyle(shape ?? source);
    const color =
        shape && paint.stroke && paint.stroke !== 'none'
            ? paint.stroke
            : shape && paint.fill && paint.fill !== 'none'
              ? paint.fill
              : paint.color;
    const icon = svg?.getBoundingClientRect();
    button.style.setProperty('--zy-icon-color', color);
    button.style.setProperty('--zy-icon-width', icon?.width ? icon.width + 'px' : '');
    button.style.setProperty('--zy-icon-height', icon?.height ? icon.height + 'px' : '');
    const classes = [...source.classList]
        .filter((name) => sharedCornerClass(name) && !name.startsWith('is-'))
        .join(' ');
    if (button.className !== classes) button.className = classes;
    const tooltip = source.closest('[data-tooltip]') ?? source;
    const placement = tooltip.getAttribute('data-tooltip-position') || 'left';
    const hide = tooltip.getAttribute('data-tooltip-will-hide-on-click') ?? 'false';
    if (button.dataset.tooltipPosition !== placement) button.dataset.tooltipPosition = placement;
    if (button.dataset.tooltipWillHideOnClick !== hide) button.dataset.tooltipWillHideOnClick = hide;
}

// 回顶按钮可能与常驻按钮分组。用同列最上方的常驻按钮预留空间，并以原生按钮实际边界兜底。
function positionCollapse() {
    positionFrame = 0;
    if (!toolbarHost || !collapseButton) return;
    // 新版常驻容器负责排列按钮。回顶入口未挂载时，仍可从其他按钮继承样式。
    if (toolbarHost.matches('.CornerButtons')) {
        // 同步同级 div 的样式，排除看山入口专用的类名。
        const peers = [...toolbarHost.querySelectorAll(':scope > div:not([data-zy])')];
        const peer =
            peers.find((el) => el.querySelector('[aria-label="看山"], [data-tooltip="看山"]')) ??
            peers.find((el) => el.querySelector('button')) ??
            peers[0];
        const classes = peer ? [...peer.classList].filter(sharedCornerClass).join(' ') : '';
        if (collapseWrapper && collapseWrapper.className !== classes) collapseWrapper.className = classes;
        const source =
            toolbarHost.querySelector('button:not([data-zy]):is([aria-label="回到顶部"], [data-tooltip="回到顶部"])') ??
            toolbarHost.querySelector(
                'button:not([data-zy]):is(.CornerButton, [aria-label="看山"], [data-tooltip="看山"])',
            ) ??
            toolbarHost.querySelector('button:not([data-zy])');
        if (source) syncCornerStyle(collapseButton, source);
        return;
    }
    const roots = new Set<Element>();
    for (const host of hosts) {
        if (host.isConnected && !host.closest('[hidden],[aria-hidden="true"]')) {
            roots.add(host.closest('.CornerButtons') || host.closest('.CornerButtonsGroup') || host);
        }
    }
    const viewport = document.documentElement.clientWidth || innerWidth;
    // 收起按钮也在按钮组内，不能将它自身作为定位或样式参照。
    const controls = [...roots].flatMap((root) => [
        ...root.querySelectorAll(':is(button, [role="button"]):not([data-zy])'),
    ]);
    const buttons = controls.flatMap((button) => {
        const rect = button.getBoundingClientRect();
        const right = viewport - rect.left - rect.width;
        if (!rect.width || !rect.height || right < 0 || rect.left < viewport / 2 || rect.top >= innerHeight) return [];
        const label =
            clean(button) + (button.getAttribute('data-tooltip') || '') + (button.getAttribute('title') || '');
        return [{ button, rect, right, back: /回到顶部|返回顶部/.test(label), kanShan: label.includes('看山') }];
    });
    const back = buttons.find((control) => control.back);
    const kanShan = buttons.find((control) => control.kanShan);
    const anchor = back ?? kanShan ?? buttons.at(-1);
    const source =
        back?.button ??
        kanShan?.button ??
        controls.find((button) =>
            button.matches(".CornerButton, [data-tooltip='回到顶部'], [aria-label='回到顶部'], [aria-label='看山']"),
        );
    const animating = [...roots].some((root) =>
        root
            .getAnimations?.({ subtree: true })
            .some(
                (animation) =>
                    animation.playState === 'running' && animation.effect?.getComputedTiming().iterations !== Infinity,
            ),
    );
    const column = buttons
        .filter(
            ({ right, rect }) =>
                anchor && right < anchor.right + anchor.rect.width && anchor.right < right + rect.width,
        )
        .sort((a, b) => a.rect.top - b.rect.top);
    const next = column.find((item) => !item.back && (!back || item.rect.top > back.rect.top));
    // 量两按钮边缘间的距离，兼容 margin、gap 和额外包装层；动画中的位置不作为间距。
    if (back && next && !animating) {
        const distance = next.rect.top - back.rect.top - back.rect.height;
        if (distance >= 0 && distance < back.rect.height) cornerGap = distance;
    }
    const fixed = column.find((item) => !item.back && !item.button.closest('.CornerAnimayedFlex'));
    const gap = cornerGap ?? (parseFloat(getComputedStyle(fixed?.button.parentElement || toolbarHost).rowGap) || 8);
    let top = column[0]?.rect.top;
    if (fixed && (!back || animating || back.rect.top + back.rect.height > fixed.rect.top)) {
        const slot = back?.rect.height ?? fixed.rect.height;
        top = Math.min(top ?? Infinity, fixed.rect.top - slot - gap);
    }
    // 带 transform 的祖先会成为 fixed 按钮的定位容器，需从视口坐标换算到容器内边缘。
    const parent = collapseButton.offsetParent;
    const bounds = parent?.getBoundingClientRect();
    const right = parent && bounds ? bounds.left + parent.clientLeft + parent.clientWidth : viewport;
    const bottom = parent && bounds ? bounds.top + parent.clientTop + parent.clientHeight : innerHeight;
    if (source) syncCornerStyle(collapseButton, source);
    collapseButton.style.right = anchor ? right - anchor.rect.left - anchor.rect.width + 'px' : '';
    collapseButton.style.bottom = top === undefined ? '' : bottom - top + gap + 'px';
    collapseButton.style.setProperty('--zy-corner-width', anchor ? anchor.rect.width + 'px' : '');
    collapseButton.style.setProperty('--zy-corner-height', anchor ? anchor.rect.height + 'px' : '');
    // transform 不触发 ResizeObserver。仅在工具栏的有限时长动画期间逐帧校验。
    if (animating) schedulePosition();
}

function onToolbarMotion(event: Event) {
    if (event.target instanceof Element && !event.target.closest('[data-zy]') && event.target.closest(toolbarHosts))
        schedulePosition();
}

function schedulePosition() {
    if (!toolbarHost || positionFrame) return;
    if (typeof requestAnimationFrame !== 'function') return positionCollapse();
    positionFrame = requestAnimationFrame(positionCollapse);
}

function setToolbarHost(host?: Element) {
    if (host === toolbarHost) return;
    toolbarSize?.disconnect();
    themeObserver.disconnect();
    cornerGap = undefined;
    window.removeEventListener('resize', schedulePosition);
    document.removeEventListener('transitionrun', onToolbarMotion);
    document.removeEventListener('animationstart', onToolbarMotion);
    if (positionFrame) cancelAnimationFrame(positionFrame);
    positionFrame = 0;
    toolbarHost = host;
    if (!host) {
        collapseWrapper?.remove();
        collapseButton?.remove();
        return;
    }
    if (host.matches('.CornerButtons')) {
        collapseButton?.removeAttribute('style');
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
        positionCollapse();
        return;
    }
    if (typeof ResizeObserver !== 'undefined') {
        toolbarSize ??= new ResizeObserver(schedulePosition);
        toolbarSize.observe(host);
    }
    window.addEventListener('resize', schedulePosition);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    document.addEventListener('transitionrun', onToolbarMotion);
    document.addEventListener('animationstart', onToolbarMotion);
    positionCollapse();
}

function pageScrolled() {
    if (window.scrollY > 0) return true;
    // 保存设置或恢复页面时，独立滚动容器可能已经离开顶部。
    for (const column of document.querySelectorAll(columns + ',main,[data-parallel-route-pane]')) {
        if (!active(column)) continue;
        for (let el: Element | null = column; el; el = el.parentElement) {
            if (el.scrollTop > 0) return true;
        }
    }
    return false;
}

// 兼容窗口和新版独立主栏滚动。只在离开或返回顶部时更新按钮。
function onToolbarScroll(event: Event) {
    const target = event.target;
    let top = window.scrollY;
    if (target instanceof Element) {
        if (!target.matches(legacyBlank + ',' + columns) && !target.querySelector(columns)) return;
        if (!active(target)) return;
        top = target.scrollTop;
    }
    if (scrolled === top > 0) return;
    scrolled = top > 0;
    renderToolbar();
}

export function configureToolbar(enabled: boolean) {
    if (!enabled) {
        window.removeEventListener('scroll', onToolbarScroll, true);
        hosts.clear();
        collapsible.clear();
        setToolbarHost();
        return;
    }
    scrolled = pageScrolled();
    window.addEventListener('scroll', onToolbarScroll, { capture: true, passive: true });
}

// 只重新检查本批变更的内容；被过滤的回答可能随设置变化重新显示。
export function syncToolbar(changed: Set<Element>) {
    for (const el of changed) {
        if (el.matches(toolbarHosts)) {
            // 页面可能连同注入的按钮一起复制工具栏，副本不带原有的点击监听。
            for (const copy of el.querySelectorAll(
                ':scope > :is([data-zy="collapse"], [data-zy="collapse-wrapper"])',
            )) {
                if (copy !== collapseButton && copy !== collapseWrapper) copy.remove();
            }
            hosts.add(el);
            schedulePosition();
        }
        if (!el.matches(sections)) continue;
        const { comment, answer } = actions(el);
        if (comment || answer) collapsible.add(el);
        else collapsible.delete(el);
    }

    renderToolbar();
}

function renderToolbar() {
    let host: Element | undefined;
    for (const el of hosts) {
        if (!el.isConnected || !el.matches(toolbarHosts)) hosts.delete(el);
        else if (!el.closest('[hidden],[aria-hidden="true"]')) {
            if (
                !host ||
                el.matches('.CornerButtons') ||
                (el.matches('.CornerButtonsGroup') && host.matches('.CornerAnimayedFlex'))
            )
                host = el;
        }
    }
    let available = scrolled;
    for (const el of collapsible) {
        if (!el.isConnected || !el.matches(sections)) collapsible.delete(el);
        else if (!available && !el.closest('[hidden],[aria-hidden="true"],[data-zy-hidden]')) available = true;
    }
    if (!host || !available) {
        setToolbarHost();
        return;
    }
    // 使用按钮组的后代样式和原生提示，重建时移动同一个按钮。
    if (!collapseButton) {
        collapseButton = make('button', {
            type: 'button',
            'data-zy': 'collapse',
            'aria-label': '收起全部',
            'data-tooltip': '收起全部',
            'data-tooltip-position': 'left',
            'data-tooltip-will-hide-on-click': 'false',
        });
        collapseButton.append(createElement(ChevronsDownUp, { 'aria-hidden': 'true' }));
        collapseButton.onclick = () => collapse();
    }
    // 新版以外层 div 为排列单元，旧版按钮仍直接挂在定位容器中。
    if (host.matches('.CornerButtons')) {
        collapseWrapper ??= make('div', { 'data-zy': 'collapse-wrapper' });
        if (collapseButton.parentElement !== collapseWrapper) collapseWrapper.append(collapseButton);
        if (host.firstElementChild !== collapseWrapper) host.prepend(collapseWrapper);
    } else {
        collapseWrapper?.remove();
        if (host.firstElementChild !== collapseButton) host.prepend(collapseButton);
    }
    setToolbarHost(host);
}

export function foldAnswer(item: Element, options: Options, page: Page) {
    if (page !== 'question' || !options.fold || expanded.has(item) || item.closest('[data-zy-hidden]')) return;
    if (item.querySelector('.is-collapsed,.ContentItem-more')) {
        expanded.add(item);
        return;
    }
    const { answer } = actions(item);
    if (answer) {
        expanded.add(item);
        answer.click();
    }
}

// 初始数据还包含回答全文，只缓存当前问题的公开作者名，不保留解析后的整棵对象。
const questionAuthors = new WeakMap<Element, { id: string; raw: string; name: string }>();
function questionAuthor(id: string) {
    const source = document.getElementById('js-initialData');
    const raw = source?.textContent;
    if (!source || !raw) return '';
    const cached = questionAuthors.get(source);
    if (cached?.id === id && cached.raw === raw) return cached.name;
    const user = lookup(parse(raw), 'initialState', 'entities', 'questions', id, 'author');
    const name = isRecord(user) && user.urlToken && !user.isAnonymous && typeof user.name === 'string' ? user.name : '';
    questionAuthors.set(source, { id, raw, name });
    return name;
}

export function questionHeader(header: Element, options: Options) {
    const root = header.closest('.QuestionPage') || header;
    const id = location.pathname.match(/^\/question\/(\d+)/)?.[1];
    const slot = header.querySelector('.QuestionHeader-side') || header;
    let author = '';
    if (
        id &&
        options.questionInfo &&
        !header.querySelector('.QuestionAuthor,.BrandQuestionSymbol,.SpecialQuestionAuthor')
    ) {
        author = questionAuthor(id);
    }
    const parts = author ? ['提问者：' + author] : [];
    for (const [key, label] of [
        ['dateCreated', '创建'],
        ['dateModified', '更新'],
    ] as const) {
        const date = dateText(
            root.querySelector<HTMLMetaElement>(':scope > meta[itemprop="' + key + '"]')?.content || meta(header, key),
        );
        if (date) parts.push(label + '：' + date);
    }
    adorn(slot, 'info', options.questionInfo && parts.join(' · '), 'span');
    const more = header.querySelector<HTMLButtonElement>('button.QuestionRichText-more');
    if (options.expand && more && !expanded.has(more) && !clean(more).includes('收起')) {
        expanded.add(more);
        more.click();
    }
}

export function invitation(panel: Element, options: Options) {
    const title = panel.querySelector('.QuestionInvitation-title');
    const body = panel.querySelector<HTMLElement>('.QuestionInvitation-content');
    if (!title || !options.invitations) return;
    const open = body?.dataset.zyInvitation === 'open';
    const button = adorn(title, 'toggle', body ? (open ? '收起' : '展开') : false, 'button');
    if (!body || !button) return;
    button.type = 'button';
    if (!body.dataset.zyInvitation) body.dataset.zyInvitation = 'collapsed';
    button.setAttribute('aria-expanded', String(open));
    button.onclick = () => {
        const show = body.dataset.zyInvitation !== 'open';
        body.dataset.zyInvitation = show ? 'open' : 'collapsed';
        button.textContent = show ? '收起' : '展开';
        button.setAttribute('aria-expanded', String(show));
    };
}

export function post(header: Element, options: Options) {
    const raw =
        document.querySelector<HTMLMetaElement>('meta[property="article:published_time"]')?.content ||
        meta(document, 'datePublished') ||
        document.querySelector<HTMLElement>('.ContentItem-time [data-tooltip]')?.dataset.tooltip;
    adorn(header, 'time', options.time && dateText(raw), 'time');
}

export function improveLink(link: HTMLAnchorElement, options: Options) {
    if (link.closest('[contenteditable="true"]')) return;
    if (
        options.highlight &&
        link.matches('.RichText a.RichText-Link,.RichText a[data-za-detail-view-element_name="Entity"]') &&
        link.hostname.endsWith('.zhihu.com') &&
        /^\/(search|topic)(\/|$)/.test(link.pathname)
    ) {
        link.replaceWith(document.createTextNode(link.textContent || ''));
        return;
    }
    if (!options.links || link.hostname !== 'link.zhihu.com') return;
    // searchParams 已解码一层，再次解码会破坏目标 URL 自身的转义参数。
    const raw = new URL(link.href).searchParams.get('target');
    if (!raw) return;
    let url;
    try {
        url = new URL(raw);
    } catch {
        return;
    }
    if (!['https:', 'http:'].includes(url.protocol) || url.hostname === link.hostname) return;
    link.href = url.href;
    link.relList.add('noopener', 'noreferrer');
}

export function original(image: HTMLImageElement, options: Options) {
    if (!options.originals || !image.dataset.original || image.matches('.Avatar,.comment_sticker')) return;
    let url;
    try {
        url = new URL(image.dataset.original, location.href);
    } catch {
        return;
    }
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.zhimg.com') || image.src === url.href) return;
    image.removeAttribute('srcset');
    image.src = url.href;
}

export function cleanTitle(options: Options) {
    if (!options.unread) return;
    const title = document.title.replace(/^[（(]\s*\d+\s*(?:封|条|个)?(?:私信|消息|通知|未读消息)[^）)]*[）)]\s*/, '');
    if (title !== document.title) document.title = title;
}
