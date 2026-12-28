import { readFileSync, writeFileSync } from 'node:fs';

export function releaseNotes(tag, version, lock, changelog) {
    if (!/^v\d+\.\d+\.\d+(?:-[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?$/.test(tag) || tag !== `v${version}`) {
        throw new Error(`标签 ${tag} 与 package.json 版本 v${version} 不匹配或格式无效`);
    }
    if (lock.version !== version || lock.packages?.['']?.version !== version) {
        throw new Error('package-lock.json 与 package.json 版本不一致');
    }

    // 按二级标题划分版本，保留发布说明里的三级标题和列表。
    const sections = changelog.split(/^##[ \t]+/m).slice(1);
    const matches = sections.filter((section) => {
        const heading = section.split(/\r?\n/, 1)[0].trim();
        return heading.replace(/\s+-\s+\d{4}-\d{2}-\d{2}$/, '') === version;
    });
    const notes = matches[0]?.split(/\r?\n/).slice(1).join('\n').trim();
    if (matches.length !== 1 || !notes) {
        throw new Error(`CHANGELOG.md 必须包含唯一且非空的「## ${version}」章节`);
    }
    return notes;
}

if (import.meta.main) {
    const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
    const notes = releaseNotes(process.argv[2], version, lock, readFileSync('CHANGELOG.md', 'utf8'));
    writeFileSync('release-notes.md', notes + '\n');
}
