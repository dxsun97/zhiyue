const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { version, homepage } = require('../package.json');

test('更新文件只包含安装脚本的元数据，两个地址指向同一仓库的最新正式版', () => {
    const dist = join(__dirname, '..', 'dist');
    const script = readFileSync(join(dist, 'zhiyue.user.js'), 'utf8');
    const meta = readFileSync(join(dist, 'zhiyue.meta.js'), 'utf8');
    assert.equal(meta, script.slice(0, script.indexOf('// ==/UserScript==')) + '// ==/UserScript==\n');
    const fields = Object.fromEntries(
        [...meta.matchAll(/^\/\/ @(\w+) +(.+)$/gm)].map(([, key, value]) => [key, value]),
    );
    const { GITHUB_SERVER_URL, GITHUB_REPOSITORY } = process.env;
    const project = GITHUB_REPOSITORY ? `${GITHUB_SERVER_URL || 'https://github.com'}/${GITHUB_REPOSITORY}` : homepage;
    assert.equal(fields.version, version);
    assert.equal(fields.updateURL, `${project}/releases/latest/download/zhiyue.meta.js`);
    assert.equal(fields.downloadURL, `${project}/releases/latest/download/zhiyue.user.js`);
});
