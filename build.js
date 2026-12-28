import { build, context } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const { version, license, description, homepage, bugs } = JSON.parse(readFileSync('package.json', 'utf8'));
const icon = readFileSync('assets/icon.png').toString('base64');
const { GITHUB_SERVER_URL, GITHUB_REPOSITORY } = process.env;
const repo = GITHUB_REPOSITORY && `${GITHUB_SERVER_URL || 'https://github.com'}/${GITHUB_REPOSITORY}`;

function link(name, value) {
    if (!value) return '';
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
        throw new Error(`Invalid @${name} URL`);
    }
    return `// @${name.padEnd(18)} ${url.href}\n`;
}

const project = repo || homepage;
const release = `${project}/releases/latest/download`;
const update = link('updateURL', `${release}/zhiyue.meta.js`);
const download = link('downloadURL', `${release}/zhiyue.user.js`);
const home = link('homepageURL', project);
const support = link('supportURL', (typeof bugs === 'string' ? bugs : bugs?.url) || (project && `${project}/issues`));
const header = `// ==UserScript==
// @name               知阅 · 知乎阅读助手
// @name:zh-TW         知閱 · 知乎閱讀助手
// @name:en            Zhiyue · Zhihu Reader
// @namespace          urn:zhiyue:reader
// @version            ${version}
// @description        ${description}
// @description:zh-TW  知乎閱讀增強，自訂內容過濾與頁面淨化。支援封鎖使用者和關鍵字、依互動數篩選內容、直達問題、一鍵收合、載入原圖及直接開啟外部連結。
// @description:en     Customize your Zhihu feed and hide page clutter. Mute users and keywords, filter by engagement, jump to questions, collapse answers in one click, load full-size images and open external links directly.
${home}${support}${update}${download}// @icon               data:image/png;base64,${icon}
// @license            ${license}
// @match              https://www.zhihu.com/*
// @match              https://zhuanlan.zhihu.com/*
// @exclude            https://www.zhihu.com/signin*
// @grant              GM_getValue
// @grant              GM_setValue
// @grant              GM_registerMenuCommand
// @run-at             document-end
// @noframes
// ==/UserScript==`;

const config = {
    entryPoints: ['src/index.ts'],
    outfile: 'dist/zhiyue.user.js',
    banner: { js: header },
    plugins: [
        {
            name: 'userscript-metadata',
            setup(builder) {
                builder.onEnd(({ errors }) => {
                    if (!errors.length) writeFileSync('dist/zhiyue.meta.js', header + '\n');
                });
            },
        },
    ],
    footer: { js: '/*\n' + readFileSync('node_modules/lucide/LICENSE', 'utf8') + '\n*/' },
    bundle: true,
    charset: 'utf8',
    target: 'es2022',
    format: 'iife',
    loader: { '.css': 'text' },
    logLevel: 'info',
};

if (process.argv.includes('--watch')) {
    const watcher = await context(config);
    await watcher.watch();
} else {
    await build(config);
}
