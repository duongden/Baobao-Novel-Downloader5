const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const read = file => fs.readFileSync(path.resolve(__dirname, '../..', file), 'utf8');

// Model the two separate .smallreadbody blocks used on onebook.php?novelid=8518924.
function autofill(api, htmlAvailable = true) {
    const requests = [];
    const window = {};
    const doc = {
        querySelector: selector => ({
            'h1[itemprop="name"] [itemprop="articleSection"]': { textContent: 'Book' },
            '[itemprop="author"]': { textContent: 'Author' },
            '#novelintro': { innerHTML: 'Web introduction' },
        })[selector],
        querySelectorAll: selector => selector === '.smallreadbody' ? [
            { innerHTML: 'Web introduction', querySelectorAll: () => [] },
            {
                innerHTML: '<span>内容标签：</span>系统 快穿<br><span>一句话简介：Short</span><br><span>立意：Idea</span>',
                querySelectorAll: () => [{ textContent: '系统' }, { textContent: '快穿' }],
            },
        ] : [],
    };
    const source = read('Wikidich_Autofill.user.js').replace('global.WDA_InitAutofill = initAutofill;',
        'global.rule = getSiteRule("jjwxc");');
    vm.runInNewContext(source, {
        URL, window, DOMParser: class { parseFromString() { return doc; } },
        GM_xmlhttpRequest({ url, onload }) {
            requests.push(url);
            if (url.includes('onebook.php')) onload({ status: htmlAvailable ? 200 : 503, responseText: 'fixture' });
            else onload({ status: 200, response: api });
        },
    });
    return { rule: window.rule, requests };
}

test('JJWXC metadata is present exactly once from the app, a partial response or the HTML fallback', async () => {
    const base = { novelName: 'Book', authorName: 'Author', novelIntro: 'App introduction' };
    const complete = { ...base, novelIntro: 'App introduction&lt;br/&gt;立意:Idea', tags: '系统,快穿', novelintroshort: 'Short' };
    for (const api of [complete, base, null]) {
        const { rule, requests } = autofill(api);
        const id = rule.extractId('https://www.jjwxc.net/onebook.php?novelid=8518924');
        const result = rule.normalize(await rule.fetch(id));
        assert.equal(requests.length, api === complete ? 1 : 2);
        assert.equal(result.descCn, (api ? 'App' : 'Web') + ' introduction\n内容标签：系统,快穿\n一句话简介：Short\n立意：Idea');
        assert.deepEqual(Array.from(result.tags), ['系统', '快穿']);
    }
});

test('JJWXC still returns available app fields if the web page fails', async () => {
    const { rule } = autofill({ novelName: 'Book', authorName: 'Author', novelIntro: 'Intro', novelTags: '系统' }, false);
    const result = rule.normalize(await rule.fetch('8518924', 'old'));
    assert.equal(result.descCn, 'Intro\n内容标签：系统');
});
