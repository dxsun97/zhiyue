export function make<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    attributes: Record<string, string> = {},
    text = '',
) {
    const element = document.createElement(tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    if (text) element.textContent = text;
    return element;
}

export function parse(raw?: string | null): Record<string, unknown> {
    if (!raw) return {};
    try {
        const value: unknown = JSON.parse(raw);
        return isRecord(value) ? value : {};
    } catch {
        return {};
    }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function lookup(value: unknown, ...keys: string[]): unknown {
    for (const key of keys) {
        if (!isRecord(value)) return;
        value = value[key];
    }
    return value;
}

export function active(node: Element) {
    return !node.closest('[data-parallel-route-pane][aria-hidden="true"]');
}

// 知乎会复用卡片。只更新当前容器的直属标记，避免重复插入或误改嵌套卡片。
export function adorn<K extends keyof HTMLElementTagNameMap>(
    parent: Element,
    key: string,
    text: string | false | undefined,
    tag: K,
    position: 'append' | 'prepend' = 'append',
) {
    let node: HTMLElementTagNameMap[K] | undefined;
    for (let child = parent.lastElementChild; child; child = child.previousElementSibling) {
        if (child.getAttribute('data-zy') === key && child.localName === tag) {
            node = child as HTMLElementTagNameMap[K];
            break;
        }
    }
    if (!text) {
        node?.remove();
        return;
    }
    if (!node) {
        node = make(tag, { 'data-zy': key });
        parent[position](node);
    }
    if (node.textContent !== text) node.textContent = text;
    return node;
}

export function setHidden(node: Element, value: boolean) {
    node.toggleAttribute('data-zy-hidden', Boolean(value));
}

const format = new Intl.DateTimeFormat('zh-CN', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    hour12: false,
});

export function dateText(raw?: string) {
    const date = new Date(raw || '');
    return Number.isNaN(date.valueOf()) ? '' : format.format(date);
}

export function meta(node: ParentNode, key: string) {
    return node.querySelector<HTMLMetaElement>('meta[itemprop="' + key + '"]')?.content;
}
