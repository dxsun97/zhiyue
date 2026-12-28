import test from 'node:test';
import assert from 'node:assert/strict';
import { releaseNotes } from '../scripts/release-notes.js';

const lock = (version) => ({ version, packages: { '': { version } } });

test('正式版只提取对应的变更记录，保留子标题和列表', () => {
    const changelog = [
        '# 变更记录',
        '## 未发布',
        '- 下一版',
        '## 1.0.0 - 2026-01-01',
        '',
        '### 修复',
        '- 修复问题',
        '',
        '## 0.9.0',
        '- 上一版',
    ].join('\r\n');
    assert.equal(releaseNotes('v1.0.0', '1.0.0', lock('1.0.0'), changelog), '### 修复\n- 修复问题');
});

test('预发布版本按完整版本号匹配，不使用正式版说明', () => {
    const version = '1.0.0-rc.1';
    const changelog = '## 1.0.0\n正式版\n## 1.0.0-rc.1\n候选版';
    assert.equal(releaseNotes('v' + version, version, lock(version), changelog), '候选版');
});

test('标签或锁文件版本不一致时停止发布', () => {
    const changelog = '## 1.0.0\n说明';
    for (const tag of ['1.0.0', 'v1.0.1', 'v1.0.0-rc.1']) {
        assert.throws(() => releaseNotes(tag, '1.0.0', lock('1.0.0'), changelog), /标签/);
    }
    const stale = lock('0.9.0');
    stale.version = '1.0.0';
    assert.throws(() => releaseNotes('v1.0.0', '1.0.0', stale, changelog), /package-lock/);
});

test('不发布未分版、空白或重复的变更记录', () => {
    for (const changelog of ['## 未发布\n说明', '## 1.0.0\n\n## 0.9.0\n旧版', '## 1.0.0\n说明\n## 1.0.0\n重复']) {
        assert.throws(() => releaseNotes('v1.0.0', '1.0.0', lock('1.0.0'), changelog), /CHANGELOG/);
    }
});
