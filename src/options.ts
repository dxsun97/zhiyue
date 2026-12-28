import { isRecord } from './dom';

// 配置键同时用于本地存储和表单字段。元组第二项为默认开关状态，省略时为关闭。
export const groups = {
    内容过滤: {
        video: ['视频和视频回答', true],
        article: ['文章'],
        pin: ['想法'],
        paid: ['盐选内容'],
        agree: ['关注页的赞同动态'],
        watched: ['关注页的关注动态'],
        hot: ['热榜非问题内容', true],
        topic: ['搜索结果中的话题'],
        related: ['相关搜索和推广'],
        comments: ['评论区也过滤关键词', true],
    },
    阅读: {
        badge: ['内容类型标签', true],
        jump: ['直达问题', true],
        time: ['显示完整发布时间', true],
        questionInfo: ['提问者和编辑时间', true],
        expand: ['展开问题描述'],
        fold: ['默认收起问题页回答', true],
        invitations: ['折叠回答邀请', true],
        toolbar: ['收起全部按钮', true],
        sides: ['点击空白处收起当前内容', true],
        top: ['右键空白处回到顶部', true],
    },
    页面净化: {
        hideLeftSidebar: ['隐藏左侧导航栏'],
        hideRightSidebar: ['隐藏右侧信息栏'],
        hidePinComposer: ['隐藏分享想法输入框'],
        prompts: ['关闭自动登录提示', true],
        hideSearchEntry: ['隐藏搜索入口'],
        search: ['隐藏热门搜索和默认词'],
        unread: ['去除标题中的未读数'],
        links: ['站外链接直达', true],
        highlight: ['去除正文关键词链接', true],
        originals: ['加载正文原图', true],
    },
} satisfies Record<string, Record<string, [string, boolean?]>>;

export const pages = { home: '推荐', follow: '关注', question: '问题' };
export const lists = { authors: '屏蔽用户', keywords: '屏蔽关键词' };
const storageKey = 'zhiyue.settings.v1';

type Group = typeof groups;
type Toggle = { [K in keyof Group]: keyof Group[K] }[keyof Group];
type Threshold = `${keyof typeof pages}${'Votes' | 'Comments'}`;
type List = keyof typeof lists;

export type Page = keyof typeof pages | 'hot' | 'search' | 'detail' | 'other';
export type Settings = Record<Toggle, boolean> & Record<Threshold, string> & Record<List, string[]>;
export type Options = ReturnType<typeof compile>;

export function defaults(): Settings {
    const flags = Object.values(groups).flatMap((group) =>
        Object.entries(group).map(([key, [, enabled = false]]) => [key, enabled] as const),
    );
    return {
        ...(Object.fromEntries(flags) as Record<Toggle, boolean>),
        homeVotes: '',
        homeComments: '',
        followVotes: '',
        followComments: '',
        questionVotes: '',
        questionComments: '',
        authors: [],
        keywords: [],
    };
}

export function readOptions(): Settings {
    const settings = defaults();
    const saved = GM_getValue<unknown>(storageKey, {});
    if (!isRecord(saved)) return settings;
    // 只读取当前版本认识的字段；旧配置中的异常值不应影响其他选项。
    for (const key of Object.keys(settings) as (keyof Settings)[]) {
        const value = saved[key];
        if (key === 'authors' || key === 'keywords') {
            if (!Array.isArray(value)) continue;
            const terms = value.filter((item): item is string => typeof item === 'string');
            settings[key] = [...new Set(terms.map((item) => item.trim()).filter(Boolean))];
        } else if (typeof value === typeof settings[key]) {
            if (typeof value === 'string' && !/^\d*$/.test(value)) continue;
            Object.assign(settings, { [key]: value });
        }
    }
    return settings;
}

export function saveOptions(next: Settings) {
    GM_setValue(storageKey, next);
}

export function compile(options: Settings) {
    const authors = new Set(options.authors);
    const words = options.keywords.map((word) => word.toLowerCase()).filter(Boolean);
    return {
        ...options,
        blocksAuthor: (name?: string) => !!name && authors.has(name),
        blocksText: (text: string) => {
            const value = text.toLowerCase();
            return words.some((word) => value.includes(word));
        },
    };
}
