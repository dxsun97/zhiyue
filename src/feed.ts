import type { Options, Page } from './options';
import { adorn, dateText, lookup, meta, parse, setHidden } from './dom';

export const cards = '.Card.TopstoryItem,.SearchResult-Card,.List-item,.AnswerCard,.CollectionDetailPageItem,.HotItem';
export const comments = '.CommentItemV2,.CommentItem,[data-comment-id]';
const content = '.ContentItem,.AnswerItem,.ArticleItem,.PinItem,.ZVideoItem,.ZvideoItem';
const titles = '.ContentItem-title,.HotItem-title,.SearchTopicHeader-Title';
const authorSelector = '.AuthorInfo-name,.ContentItem-meta .UserLink-link,[itemprop="author"] [itemprop="name"]';

function tooLow(value: unknown, limit: string) {
    // 空值表示未提供计数或未设限，不能让 Number('') 将它们当成零。
    if ((typeof value !== 'string' && typeof value !== 'number') || value === '' || limit === '') return false;
    return Number(limit) === 0 ? Number(value) === 0 : Number(value) < Number(limit);
}

function kind(item: Element, link?: HTMLAnchorElement | null) {
    const path = link?.pathname || '';
    if (item.matches('.PinItem') || path.startsWith('/pin/')) return '想法';
    if (
        item.matches('.ZVideoItem,.ZvideoItem') ||
        item.querySelector('.VideoAnswerPlayer,.ZVideoItem-video') ||
        /^\/(zvideo|education\/video-course)\//.test(path) ||
        link?.hostname === 'video.zhihu.com'
    )
        return '视频';
    if (item.matches('.ArticleItem') || link?.hostname === 'zhuanlan.zhihu.com' || path.startsWith('/p/'))
        return '文章';
    if (path.startsWith('/topic/')) return '话题';
    if (item.matches('.AnswerItem') || path.startsWith('/question/')) return '问题';
    return '';
}

export function needsCards(options: Options, page: Page) {
    return (
        options.badge ||
        options.jump ||
        options.time ||
        options.video ||
        options.article ||
        options.pin ||
        options.paid ||
        options.authors.length > 0 ||
        options.keywords.length > 0 ||
        (page === 'follow' && (options.agree || options.watched)) ||
        (page === 'hot' && options.hot) ||
        (page === 'search' && (options.topic || options.related)) ||
        ((page === 'home' || page === 'question' || page === 'follow') &&
            (options[`${page}Votes`] !== '' || options[`${page}Comments`] !== ''))
    );
}

function details(unit: Element, options: Options, page: Page) {
    const item = unit.matches(content) ? unit : unit.querySelector(content) || unit;
    const needsType =
        options.badge || options.video || options.article || options.pin || (page === 'search' && options.topic);
    const needsLink =
        needsType ||
        options.jump ||
        options.keywords.length > 0 ||
        (page === 'hot' && options.hot) ||
        (page === 'search' && options.related);
    const title = needsLink || options.time ? item.querySelector<HTMLElement>(titles) : null;
    if (!needsLink) return { item, title, link: null, type: '' };
    const link =
        title?.querySelector<HTMLAnchorElement>('a[href]:not([data-zy])') ||
        title?.closest<HTMLAnchorElement>('a[href]') ||
        unit.querySelector<HTMLAnchorElement>('.HotItem-content a,.KfeCollection-PcCollegeCard-link');
    return { item, title, link, type: needsType ? kind(item, link) : '' };
}

function skip(unit: Element, record: ReturnType<typeof details>, options: Options, page: Page) {
    const { item, type, link, title } = record;
    if (options.authors.length || options.keywords.length) {
        const titleText = link?.textContent;
        const data = options.authors.length || !titleText ? parse(item.getAttribute('data-zop')) : undefined;
        if (options.authors.length) {
            const author = typeof data?.authorName === 'string' ? null : item.querySelector(authorSelector);
            const name =
                typeof data?.authorName === 'string'
                    ? data.authorName
                    : author?.getAttribute('content') || author?.textContent?.trim();
            if (options.blocksAuthor(name)) return true;
        }
        if (options.keywords.length) {
            const text =
                titleText ||
                (typeof data?.title === 'string' && data.title) ||
                meta(item, 'headline') ||
                title?.textContent ||
                '';
            if (options.blocksText(text)) return true;
        }
    }
    if ((options.video && type === '视频') || (options.article && type === '文章') || (options.pin && type === '想法'))
        return true;
    if (
        options.paid &&
        item.querySelector('.KfeCollection-AnswerTopCard-Container,.KfeCollection-PurchaseBtn,[data-paid="true"]')
    )
        return true;
    if (page === 'search') {
        if (options.topic && type === '话题') return true;
        if (
            options.related &&
            (unit.querySelector('.RelevantQuery,.KfeCollection-PcCollegeCard-link') ||
                link?.pathname.startsWith('/market/'))
        )
            return true;
    }
    if (page === 'hot' && options.hot && link && !/^\/question\/\d+/.test(link.pathname)) return true;
    if (page === 'follow' && (options.agree || options.watched)) {
        // 在副本中剔除用户名，避免把昵称里的“赞同了”等字样当成动态类型。
        const source = unit.querySelector('.FeedSource');
        if (source) {
            const users = 'a[href*="/people/"],a[href*="/org/"]';
            let verb = source.textContent || '';
            if (source.querySelector(users)) {
                const copy = source.cloneNode(true) as Element;
                copy.querySelectorAll(users).forEach((node) => node.remove());
                verb = copy.textContent || '';
            }
            if ((options.agree && verb.includes('赞同了')) || (options.watched && verb.includes('关注了'))) return true;
        }
    }
    if (page !== 'home' && page !== 'follow' && page !== 'question') return false;
    const votes = options[`${page}Votes`],
        comments = options[`${page}Comments`];
    if ((!votes && !comments) || !item.matches('.AnswerItem,.ArticleItem')) return false;
    const upvotes = votes && meta(item, 'upvoteCount');
    const replies = comments && meta(item, 'commentCount');
    const stats =
        upvotes == null || replies == null
            ? lookup(parse(item.getAttribute('data-za-extra-module')), 'card', 'content')
            : null;
    return (
        tooLow(upvotes ?? lookup(stats, 'upvote_num'), votes) ||
        tooLow(replies ?? lookup(stats, 'comment_num'), comments)
    );
}

function decorate({ item, link, title, type }: ReturnType<typeof details>, options: Options, page: Page) {
    if (title) {
        const id =
            link?.origin === 'https://www.zhihu.com' && /^\/question\/(\d+)\/answer\/\d+\/?$/.exec(link.pathname)?.[1];
        const badge = page === 'hot' && type === '问题' ? undefined : type || undefined;
        if (options.badge && title.dataset.zyType !== badge) {
            if (badge) title.dataset.zyType = badge;
            else delete title.dataset.zyType;
        }
        const jump = options.jump && adorn(title, 'jump', id && !title.closest('a') && '直达问题', 'a');
        if (jump && link) {
            // 重新开启入口时，时间节点可能已存在。将入口放在原始标题链接所在节点之后。
            let subject: Element = link;
            while (subject.parentElement && subject.parentElement !== title) subject = subject.parentElement;
            if (subject.parentElement === title && subject.nextSibling !== jump) subject.after(jump);
            const href = 'https://www.zhihu.com/question/' + id;
            if (jump.href !== href) jump.href = href;
            if (jump.target !== '_blank') jump.target = '_blank';
            if (jump.rel !== 'noopener') jump.rel = 'noopener';
        }
    }
    if (!options.time) return;
    const author = item.querySelector('.ContentItem-meta,.SearchItem-meta');
    const answer = item.matches('.AnswerItem') || link?.pathname.includes('/answer/');
    // 作者栏可能随展开出现、收起消失。优先固定在回答标题下，由 CSS 控制显隐。
    const anchor = answer && title ? title : author || title;
    if (title && title !== anchor) adorn(title, 'time', false, 'time');
    if (author && author !== anchor) adorn(author, 'time', false, 'time');
    if (!anchor) return;
    const raw =
        meta(item, 'dateCreated') ||
        meta(item, 'datePublished') ||
        item.querySelector<HTMLElement>('.ContentItem-time [data-tooltip]')?.dataset.tooltip;
    const created = dateText(raw);
    const time = adorn(anchor, 'time', created && '发布于 ' + created, 'time');
    if (time && raw) {
        time.toggleAttribute('data-zy-answer-time', Boolean(answer));
        const edited = dateText(meta(item, 'dateModified'));
        const tooltip = edited && edited !== created ? '编辑于 ' + edited : '';
        if (time.dateTime !== raw) time.dateTime = raw;
        if (time.title !== tooltip) time.title = tooltip;
    }
}

export function updateCard(card: Element, options: Options, page: Page) {
    // 聚合卡片还包含展开入口。仅隐藏命中的动态，嵌套卡片由各自的更新逻辑处理。
    const feeds = [...card.querySelectorAll('.Feed')].filter((node) => node.closest(cards) === card);
    const grouped = feeds.length > 1 || card.matches('.TopstoryItem-feedList');
    if (grouped) setHidden(card, false);
    if (grouped && !feeds.length) return;
    for (const unit of feeds.length ? feeds : [card]) {
        const record = details(unit, options, page);
        const hidden = skip(unit, record, options, page);
        if (!grouped && unit !== card) setHidden(unit, false);
        setHidden(grouped ? unit : card, hidden);
        if (!hidden) decorate(record, options, page);
    }
}

export function updateComment(comment: Element, options: Options) {
    const body = comment.querySelector('.CommentContent,.RichText');
    // 父评论正文尚未加载时，找到的第一个正文可能属于子回复。
    if (!body || body.closest(comments) !== comment) {
        setHidden(comment, false);
        return;
    }
    const author = options.authors.length ? comment.querySelector('.UserLink-link,.AuthorInfo-name,img.Avatar') : null;
    const name =
        author?.closest(comments) === comment ? author.getAttribute('alt') || author.textContent?.trim() : undefined;
    setHidden(comment, options.blocksAuthor(name) || (options.comments && options.blocksText(body.textContent || '')));
}

export function rankHotList(list: Element) {
    let index = 0;
    for (const row of list.querySelectorAll('.HotItem:not([hidden],[data-zy-hidden])')) {
        const rank = row.querySelector('.HotItem-rank');
        if (rank) {
            const next = String(++index);
            if (rank.textContent !== next) rank.textContent = next;
        }
    }
}
